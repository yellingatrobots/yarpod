/**
 * The episode's state on disk: `decisions.json`, written whole to a temporary
 * file and renamed, and `events.jsonl`, to which a line is added for every
 * accepted change. Writes happen one after another, in the order they were
 * asked for, so each line of the log is whole. A change's log line is written
 * before its decisions, so a failure leaves the decisions as the browser was
 * last told. The price: when the decisions then
 * cannot be written, the log holds a line for a change that was refused, and
 * the next accepted change repeats its revision. Of two lines with one
 * revision the later is the one that happened.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access, appendFile, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import type { Decision } from "../core/types.ts";
import { redactorOf, redactValue } from "../generate/redact.ts";
import type { Op } from "./api.ts";
import type { LogLine } from "./lineage.ts";

/** What `decisions.json` held when the store was opened. Untrusted: `parseDecisions` checks it. */
export interface Saved {
  readonly revision: number;
  readonly decisions: unknown;
}

export interface Change {
  /** The revision this change makes: one more than the last. */
  readonly revision: number;
  readonly decisions: readonly Decision[];
  readonly ops: readonly Op[];
}

export interface Store {
  /** The folder the state is kept in. */
  readonly dir: string;
  /** Null when the episode has no saved decisions yet. */
  readonly saved: Saved | null;
  /** Save an accepted change and add it to the event log. */
  commit(change: Change): Promise<void>;
  /** Add a line to the event log for something that is not a change: a proposer run, say. */
  record(event: LogLine): Promise<void>;
}

const DECISIONS_FILE = "decisions.json";
const EVENTS_FILE = "events.jsonl";

function errorCode(error: unknown): string | null {
  if (!(error instanceof Error) || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

const NOT_WRITABLE: readonly string[] = ["EACCES", "EPERM", "EROFS"];

/** Whether a write failed because the place may not be written to. */
export function isNotWritable(error: unknown): boolean {
  const code = errorCode(error);
  return code !== null && NOT_WRITABLE.includes(code);
}

async function isWritableDir(dir: string): Promise<boolean> {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK | constants.X_OK);
    return true;
  } catch (error) {
    if (isNotWritable(error)) return false;
    throw error;
  }
}

/** How much of the hash of an episode folder's path names its fallback folder. */
const PATH_HASH_CHARS = 16;

/**
 * Where an episode's state is kept: `<episode folder>/yarpod/`, or
 * `$XDG_STATE_HOME/yarpod/<folder name>-<hash>/` when the episode folder
 * cannot be written to. The hash is of the folder's absolute path, so
 * `ep29/pt1` and `ep30/pt1` do not share state. The folder exists when this
 * returns.
 */
export async function stateDirOf(
  episodeDir: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  const absolute = resolve(episodeDir);
  const inEpisode = join(absolute, "yarpod");
  if (await isWritableDir(inEpisode)) return inEpisode;
  const stateHome =
    env.XDG_STATE_HOME !== undefined && env.XDG_STATE_HOME !== ""
      ? env.XDG_STATE_HOME
      : join(env.HOME ?? homedir(), ".local", "state");
  const hash = createHash("sha256").update(absolute).digest("hex").slice(0, PATH_HASH_CHARS);
  const elsewhere = join(stateHome, "yarpod", `${basename(absolute)}-${hash}`);
  await mkdir(elsewhere, { recursive: true });
  return elsewhere;
}

async function readSaved(path: string): Promise<Saved | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON: ${String(error)}`, { cause: error });
  }
  if (typeof value !== "object" || value === null) throw new Error(`${path} is not an object`);
  if (!("revision" in value) || !("decisions" in value)) {
    throw new Error(`${path} lacks revision or decisions`);
  }
  const revision = value.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    throw new Error(`${path}: revision is not a whole number`);
  }
  return { revision, decisions: value.decisions };
}

/**
 * Write a file whole: to a temporary file beside it, then renamed over it.
 * The temporary file has a fresh, unpredictable name and is created
 * exclusively, so nothing left in the folder, a link least of all, is written
 * through, and two writers never share one.
 */
export async function writeWhole(path: string, text: string): Promise<void> {
  const name = `.${basename(path)}.${randomBytes(12).toString("hex")}.tmp`;
  const temporary = join(dirname(path), name);
  const file = await open(temporary, "wx");
  try {
    try {
      await file.writeFile(text, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/**
 * The text of one line of the event log. With a secret, it is struck out of
 * every string and every field name of the line first, whatever put it there.
 */
function lineOf(line: object, secret: string | null): string {
  const safe = secret === null ? line : redactValue(line, redactorOf(secret));
  return `${JSON.stringify(safe)}\n`;
}

export interface StoreOptions {
  /** The folder the state is kept in, which exists. */
  readonly dir: string;
  /** Stamps the event log. */
  readonly now: () => Date;
  /**
   * The secret no line of the event log may hold: the Comfy key, or null when
   * this machine has none. Asked for before each line is written.
   */
  readonly secret: () => Promise<string | null>;
}

/** Open the state kept in `options.dir`. */
export async function openStore(options: StoreOptions): Promise<Store> {
  const { dir, now, secret } = options;
  const decisionsPath = join(dir, DECISIONS_FILE);
  const eventsPath = join(dir, EVENTS_FILE);
  const saved = await readSaved(decisionsPath);
  let revision = saved === null ? 0 : saved.revision;

  /** The one place a line is written to the event log. */
  async function append(line: object): Promise<void> {
    await appendFile(eventsPath, lineOf(line, await secret()), "utf8");
  }

  /** When the last write asked for has ended, well or badly. */
  let settled: Promise<void> = Promise.resolve();

  /**
   * Run a write when every write asked for before it has ended. A long line
   * goes to the file in pieces, so two writes at once would leave pieces of
   * one line inside the other; a change's line and its decisions belong
   * together for the same reason.
   */
  function inTurn(write: () => Promise<void>): Promise<void> {
    const written = settled.then(write);
    // The failure is the caller's, through `written`; the next write goes on after it.
    settled = written.catch(() => undefined);
    return written;
  }

  return {
    dir,
    saved,
    commit(change) {
      return inTurn(async () => {
        assert(change.revision === revision + 1, `revision ${change.revision} after ${revision}`);
        assert(change.ops.length > 0, "a change has at least one op");
        await append({
          time: now().toISOString(),
          type: "change",
          revision: change.revision,
          ops: change.ops,
        });
        const state = { revision: change.revision, decisions: change.decisions };
        await writeWhole(decisionsPath, `${JSON.stringify(state, null, 2)}\n`);
        revision = change.revision;
      });
    },
    record(event) {
      return inTurn(async () => {
        await append({ time: now().toISOString(), ...event });
      });
    },
  };
}
