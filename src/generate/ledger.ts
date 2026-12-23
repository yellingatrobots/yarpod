/**
 * The episode's credit ledger. Every submission to Comfy is reserved here
 * first, at its guard estimate; a reservation that would take the total past
 * the ceiling is refused before anything is sent. A reservation stays counted
 * unless the submission is known to have cost nothing, in which case it is
 * released.
 *
 * An episode's ledger file may have more than one holder: two servers, or
 * two ledgers opened in one. Each reads the file again, under the file's
 * lock, before it reserves or releases, so the ceiling is held against what
 * every holder has written and not against one holder's memory. Reserving is
 * synchronous, so nothing else in the process runs between the read and the
 * write.
 */
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { assert } from "../core/assert.ts";

export const CREDITS_PER_USD = 211;
export const CEILING_USD_DEFAULT = 30;

/** The ceiling would be passed. Nothing was sent. */
export class CeilingError extends Error {}

export type LedgerEntry =
  | { readonly op: "reserve"; readonly id: string; readonly credits: number; readonly at?: string }
  | { readonly op: "release"; readonly id: string; readonly reason: string; readonly at?: string };

/**
 * Where a ledger with more than one holder is kept. `change` is given the
 * entries as they stand and runs with nobody else able to add to them.
 */
export interface LedgerShared {
  locked<T>(change: (entries: readonly LedgerEntry[]) => T): T;
}

/**
 * What generation needs of a ledger. One that is written elsewhere answers
 * when the entry is written, and nothing is sent before that.
 */
export interface CreditLedger {
  readonly ceilingCredits: number;
  readonly totalCredits: number;
  reserve(label: string, credits: number): string | Promise<string>;
  release(id: string, reason: string): void | Promise<void>;
}

/** Credits are counted in whole hundredths, so sums are exact. */
function hundredthsOf(credits: number): number {
  return Math.ceil(credits * 100 - 1e-6);
}

export class Ledger {
  readonly #ceilingHundredths: number;
  readonly #active = new Map<string, number>();
  readonly #record: (entry: LedgerEntry) => void;
  readonly #shared: LedgerShared | null;
  #totalHundredths = 0;
  #reservations = 0;

  /**
   * `entries` is what was recorded before, in order. `record` is called for
   * every new entry before the ledger changes, so a reservation that cannot
   * be written down is not made. With `shared`, the entries are read from it
   * again before every reservation and release, and `record` runs while it is
   * locked.
   */
  constructor(
    ceilingCredits: number,
    entries: readonly LedgerEntry[] = [],
    record: (entry: LedgerEntry) => void = () => {},
    shared: LedgerShared | null = null,
  ) {
    assert(Number.isFinite(ceilingCredits) && ceilingCredits > 0, "the ceiling is positive");
    this.#ceilingHundredths = Math.floor(ceilingCredits * 100 + 1e-6);
    this.#record = record;
    this.#shared = shared;
    this.#replay(entries);
  }

  get ceilingCredits(): number {
    return this.#ceilingHundredths / 100;
  }

  /**
   * The sum of the reservations that stand, as of this holder's last
   * reservation or release: another holder's since then are not in it.
   */
  get totalCredits(): number {
    return this.#totalHundredths / 100;
  }

  get remainingCredits(): number {
    return Math.max(0, this.#ceilingHundredths - this.#totalHundredths) / 100;
  }

  /**
   * Reserve credits for one submission and return the reservation's id, or
   * throw a CeilingError and change nothing.
   */
  reserve(label: string, credits: number): string {
    assert(Number.isFinite(credits) && credits > 0, "a reservation is a positive amount");
    return this.#current(() => this.#reserve(label, hundredthsOf(credits)));
  }

  /** Give back a reservation whose submission is known to have cost nothing. */
  release(id: string, reason: string): void {
    this.#current(() => {
      assert(this.#active.has(id), `reservation ${id} stands`);
      const entry: LedgerEntry = { op: "release", id, reason };
      this.#record(entry);
      this.#apply(entry);
    });
  }

  /** Run a change on the ledger as every holder has left it. */
  #current<T>(change: () => T): T {
    if (this.#shared === null) return change();
    return this.#shared.locked((entries) => {
      this.#replay(entries);
      return change();
    });
  }

  #replay(entries: readonly LedgerEntry[]): void {
    this.#active.clear();
    this.#totalHundredths = 0;
    this.#reservations = 0;
    for (const entry of entries) this.#apply(entry);
  }

  #reserve(label: string, hundredths: number): string {
    if (this.#totalHundredths + hundredths > this.#ceilingHundredths) {
      throw new CeilingError(
        `refused: ${label} needs ${(hundredths / 100).toFixed(2)} credits, and ` +
          `${this.totalCredits.toFixed(2)} of the ceiling of ${this.ceilingCredits.toFixed(2)} ` +
          `are already reserved. Nothing was sent.`,
      );
    }
    const entry: LedgerEntry = {
      op: "reserve",
      id: `${this.#reservations + 1}:${label}`,
      credits: hundredths / 100,
    };
    this.#record(entry);
    this.#apply(entry);
    assert(this.#totalHundredths <= this.#ceilingHundredths, "the total stays within the ceiling");
    return entry.id;
  }

  #apply(entry: LedgerEntry): void {
    if (entry.op === "reserve") {
      if (this.#active.has(entry.id)) throw new Error(`ledger: ${entry.id} is reserved twice`);
      const hundredths = hundredthsOf(entry.credits);
      this.#active.set(entry.id, hundredths);
      this.#totalHundredths += hundredths;
      // Above every number there was: one that was taken back leaves a gap that must stay.
      const number = Number.parseInt(entry.id, 10);
      this.#reservations = Math.max(this.#reservations + 1, Number.isNaN(number) ? 0 : number);
    } else {
      const hundredths = this.#active.get(entry.id);
      if (hundredths === undefined)
        throw new Error(`ledger: ${entry.id} is released, not reserved`);
      this.#active.delete(entry.id);
      this.#totalHundredths -= hundredths;
    }
  }
}

function parseEntry(line: string, where: string): LedgerEntry {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw new Error(`${where} is not JSON; refusing to guess the total`);
  }
  if (typeof value !== "object" || value === null) throw new Error(`${where} is not an entry`);
  const entry = value as Readonly<Record<string, unknown>>;
  if (typeof entry.id !== "string") throw new Error(`${where} has no id`);
  if (entry.op === "reserve") {
    const credits = entry.credits;
    if (typeof credits !== "number" || !Number.isFinite(credits) || credits <= 0) {
      throw new Error(`${where} reserves an amount that is not positive`);
    }
    return { op: "reserve", id: entry.id, credits };
  }
  if (entry.op === "release") {
    return { op: "release", id: entry.id, reason: String(entry.reason) };
  }
  throw new Error(`${where} has an unknown op`);
}

export function readEntries(path: string): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  if (!existsSync(path)) return entries;
  const lines = readFileSync(path, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.trim() !== "") entries.push(parseEntry(line, `ledger ${path} line ${index + 1}`));
  }
  return entries;
}

/** A holder keeps the lock for one read and one line written: milliseconds. */
const LOCK_WAIT_MS_DEFAULT = 5000;
const LOCK_RETRY_MS = 5;

/**
 * Run `change` as the only holder of `lockPath`, a file that exists while
 * the lock is held. A lock that stays held past the wait is an error and is
 * never taken over: its holder may be alive, and two holders is what the
 * lock is there to prevent.
 */
function withFileLock<T>(lockPath: string, waitMs: number, change: () => T): T {
  const deadline = Date.now() + waitMs;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let lock: number;
  for (;;) {
    try {
      lock = openSync(lockPath, "wx");
      break;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `the ledger's lock ${lockPath} stayed held for ${waitMs / 1000} s. Nothing was reserved ` +
          "or released. If no yarpod is running on this episode, delete that file.",
      );
    }
    Atomics.wait(pause, 0, 0, LOCK_RETRY_MS);
  }
  try {
    writeSync(lock, `${process.pid}\n`);
    return change();
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}

/**
 * The ledger kept in a file of one JSON entry per line, such as
 * `<episode folder>/yarpod/credits.jsonl`, shared by everything that opens
 * it: the lock is `<path>.lock`. A file that cannot be read back exactly is
 * an error: the total is never guessed.
 */
export function openLedger(
  path: string,
  options: {
    readonly ceilingUsd?: number;
    readonly now?: () => Date;
    /** How long to wait for another holder to let go of the lock. */
    readonly lockWaitMs?: number;
  } = {},
): Ledger {
  const ceilingUsd = options.ceilingUsd ?? CEILING_USD_DEFAULT;
  const now = options.now ?? (() => new Date());
  const lockWaitMs = options.lockWaitMs ?? LOCK_WAIT_MS_DEFAULT;
  mkdirSync(dirname(path), { recursive: true });
  const shared: LedgerShared = {
    locked: (change) => withFileLock(`${path}.lock`, lockWaitMs, () => change(readEntries(path))),
  };
  const record = (entry: LedgerEntry): void => {
    appendFileSync(path, `${JSON.stringify({ ...entry, at: now().toISOString() })}\n`);
  };
  return new Ledger(
    ceilingUsd * CREDITS_PER_USD,
    shared.locked((entries) => entries),
    record,
    shared,
  );
}
