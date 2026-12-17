/**
 * The proposer's runs as kept on disk, `<state>/proposals/<n>.json`, and what
 * applying one does to the slots the owner has already filled.
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assert } from "../core/assert.ts";
import type { Decision, Slot } from "../core/types.ts";

/** A proposal as read back. `decisions` is untrusted until `parseDecisions` has seen it. */
export interface StoredProposal {
  readonly n: number;
  readonly note: string;
  readonly runner: string;
  readonly createdAt: string;
  readonly decisions: unknown;
}

export interface NewProposal {
  readonly note: string;
  readonly runner: string;
  readonly createdAt: string;
  readonly decisions: readonly Decision[];
  /** What the run sent and got back, for Learn. */
  readonly log: unknown;
}

export interface Proposals {
  /** The numbers there are, rising. */
  numbers(): Promise<number[]>;
  /** The proposal with this number, or null when there is none. */
  read(n: number): Promise<StoredProposal | null>;
  /** Keep a run under the next number, which is returned. Never replaces one. */
  add(proposal: NewProposal): Promise<number>;
}

const FILE = /^([1-9]\d{0,8})\.json$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function openProposals(dir: string): Proposals {
  async function numbers(): Promise<number[]> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    return names
      .flatMap((name) => {
        const match = FILE.exec(name);
        return match === null ? [] : [Number(match[1])];
      })
      .sort((a, b) => a - b);
  }

  return {
    numbers,

    async read(n) {
      assert(Number.isInteger(n) && n >= 1, "a proposal's number is a whole number from 1");
      const path = join(dir, `${n}.json`);
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch (error) {
        throw new Error(`${path} is not JSON: ${String(error)}`, { cause: error });
      }
      if (!isRecord(value) || !("decisions" in value)) {
        throw new Error(`${path} holds no decisions`);
      }
      // A run saved by `src/assist/main.ts` has only its decisions and its log.
      const log = isRecord(value.log) ? value.log : {};
      const runner = typeof value.runner === "string" ? value.runner : log.runner;
      return {
        n,
        note: typeof value.note === "string" ? value.note : "",
        runner: typeof runner === "string" ? runner : "unknown",
        createdAt:
          typeof value.createdAt === "string"
            ? value.createdAt
            : (await stat(path)).mtime.toISOString(),
        decisions: value.decisions,
      };
    },

    async add(proposal) {
      // The log holds the whole conversation: the owner's eyes only.
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // Another run may take a number between the listing and the write.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const n = ((await numbers()).at(-1) ?? 0) + 1;
        const text = `${JSON.stringify({ n, ...proposal }, null, 2)}\n`;
        try {
          await writeFile(join(dir, `${n}.json`), text, { mode: 0o600, flag: "wx" });
          return n;
        } catch (error) {
          if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") {
            throw error;
          }
        }
      }
      throw new Error(`could not keep the proposal in ${dir}: its numbers kept being taken`);
    },
  };
}

type Slotted = Extract<Decision, { kind: "segment" | "closing" }>;
type Segment = Extract<Decision, { kind: "segment" }>;

/** Whether a slot holds something that was made, as opposed to written. */
export function isFilled(slot: Slot): boolean {
  return slot.video !== null || slot.voiceOver !== null;
}

function freeId(id: string, taken: ReadonlySet<string>): string {
  if (!taken.has(id)) return id;
  // Ends within taken.size + 1 tries: that many names cannot all be taken.
  for (let index = 2; index <= taken.size + 2; index += 1) {
    if (!taken.has(`${id}-kept-${index}`)) return `${id}-kept-${index}`;
  }
  throw new Error(`assertion failed: no free id for ${id}`);
}

/**
 * The proposal's decisions, with every filled slot of the current ones
 * carried over: a segment's to the proposal's segment nearest in time that
 * no nearer filled slot has taken, the closing's to the closing. A filled
 * slot the proposal has no place for stays as the decision it was in, so
 * nothing that was made is dropped by applying a proposal. The art decision
 * is kept as it is: its prompts are the owner's, and no proposer writes one.
 */
export function carrySlots(
  current: readonly Decision[],
  proposed: readonly Decision[],
): Decision[] {
  const offered = proposed.filter((decision) => decision.kind !== "art");
  const result: Decision[] = [...offered];
  const ids = new Set(result.map((decision) => decision.id));
  const keep = (decision: Slotted): void => {
    const id = freeId(decision.id, ids);
    ids.add(id);
    result.push({ ...decision, id });
  };

  const closing = current.find((decision) => decision.kind === "closing");
  if (closing !== undefined && isFilled(closing.slot)) {
    const index = result.findIndex((decision) => decision.kind === "closing");
    const target = result[index];
    if (target?.kind === "closing") result[index] = { ...target, slot: closing.slot };
    else keep(closing);
  }

  const filled = current.filter(
    (decision): decision is Segment => decision.kind === "segment" && isFilled(decision.slot),
  );
  const pairs: { from: Segment; index: number; distance: number }[] = [];
  for (const from of filled) {
    for (const [index, target] of offered.entries()) {
      if (target.kind !== "segment") continue;
      pairs.push({ from, index, distance: Math.abs(target.at - from.at) });
    }
  }
  // Nearest pairs first; a tie goes to the earlier slot, then the earlier segment.
  pairs.sort((a, b) => a.distance - b.distance || a.from.at - b.from.at || a.index - b.index);
  const placed = new Set<Segment>();
  const takenTargets = new Set<number>();
  for (const { from, index } of pairs) {
    if (placed.has(from) || takenTargets.has(index)) continue;
    const target = result[index];
    assert(target?.kind === "segment", "a pair's target is a segment");
    result[index] = { ...target, slot: from.slot };
    placed.add(from);
    takenTargets.add(index);
  }
  for (const from of filled) if (!placed.has(from)) keep(from);
  const art = current.find((decision) => decision.kind === "art");
  if (art !== undefined) result.push(art);
  return result;
}

/**
 * Whether two sets of decisions differ in the art decision at most: every
 * other decision is the same, in the same place. The art decision places
 * nothing in the show, so a proposal made from one set fits the other.
 */
export function sameButArt(one: readonly Decision[], other: readonly Decision[]): boolean {
  const rest = (decisions: readonly Decision[]) =>
    decisions.filter((decision) => decision.kind !== "art");
  return isDeepStrictEqual(rest(one), rest(other));
}
