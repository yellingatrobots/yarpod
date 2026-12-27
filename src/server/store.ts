/**
 * The episode's state on disk (ADR 0006). `events.jsonl` is the truth: when
 * the store is opened the decisions are replayed from it, and a change has
 * happened once its event is on the disk. Events are written one after
 * another, in the order they were asked for, so each line is whole; a write
 * that fails part way is taken back before the next one.
 *
 * `decisions.json` is a projection, written after each change for people and
 * programs to read. It is read here only when the log has no
 * `episode-started` event: for an episode of an older yarpod it is the state
 * that was last confirmed, and it becomes that event.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import {
  CHANGE,
  countEvents,
  EPISODE_STARTED,
  EventError,
  hasStart,
  projectDecisions,
  decodeLog,
  readEvents,
  type StoredEvent,
} from "../core/events.ts";
import type { Decision } from "../core/types.ts";
import type { Speech } from "../core/voice.ts";
import { redactorOf, redactValue } from "../generate/redact.ts";
import type { Op } from "./api.ts";
import type { LogLine } from "./lineage.ts";

/** The decisions as they were when the store was opened. Untrusted: `parseDecisions` checks them. */
export interface Saved {
  readonly revision: number;
  readonly decisions: unknown;
}

export interface Change {
  /** The revision this change makes: one more than the last. */
  readonly revision: number;
  readonly decisions: readonly Decision[];
  readonly ops: readonly Op[];
  /** What made it, when it was not the owner at a decision. */
  readonly by?: ChangeBy;
}

/** A job that filled a slot, a proposal that was applied, Enhance, Trim to speech, or Undo and Redo. */
export type ChangeBy =
  /**
   * A recording that a job put has one of two: `trimmed`, where podio found
   * its speech, which its In and Out are set from; or `untrimmed`, why it
   * lies whole.
   */
  | { readonly job: string; readonly trimmed?: Speech; readonly untrimmed?: string }
  /** `carried`: for each slot whose contents were kept, the decision they are in now. */
  | { readonly proposal: number; readonly carried: Readonly<Record<string, string>> }
  | { readonly enhanced: true }
  /** A voice-over's In and Out were set from where podio found its speech, in seconds. */
  | { readonly trimmed: Speech }
  /** The revision of the change that this one undoes, or does again; `carried` when that was a proposal. */
  | {
      readonly undoes?: number;
      readonly redoes?: number;
      readonly carried?: Readonly<Record<string, string>>;
    };

/** The event log as it was when the store was opened. */
export interface LogSize {
  readonly events: number;
  readonly bytes: number;
  /** How many of each type, the most frequent first. */
  readonly types: readonly (readonly [type: string, count: number])[];
}

export interface Store {
  /** The folder the state is kept in. */
  readonly dir: string;
  /** Null when nothing was decided in this episode yet. */
  readonly saved: Saved | null;
  readonly size: LogSize;
  /** A value as it would be written: with this machine's secret struck out of it. */
  safely(value: unknown): Promise<unknown>;
  /** Every event in the log, as it stands there: what each projection is made from. */
  events(): readonly StoredEvent[];
  /**
   * The saved decisions, as they fit the episode. When the log does not say
   * where their history begins, it now does. `decisions.json` is written
   * again when it does not say what the log says.
   */
  adopt(decisions: readonly Decision[]): Promise<void>;
  /** Make a change: it has happened when its event is in the log. */
  commit(change: Change): Promise<void>;
  /** Add an event that is not a change to the decisions: a proposer run, say. */
  record(...events: LogLine[]): Promise<void>;
  /** Take nothing more to write: another server may have the episode from now on. */
  close(): void;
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

export interface StoreOptions {
  /** The folder the state is kept in, which exists. */
  readonly dir: string;
  /** Stamps the event log. */
  readonly now: () => Date;
  /**
   * The secret nothing written here may hold: the Comfy key, or null when
   * this machine has none. Asked for before each write.
   */
  readonly secret: () => Promise<string | null>;
  /** The decisions of an episode in which nothing was decided yet. */
  readonly defaults: readonly Decision[];
  /** Where what was put right, and a projection that could not be written, is reported. */
  readonly log: (message: string) => void;
}

/** Add text to the end of a file and wait until it is on the disk. */
async function appendDurably(path: string, text: string): Promise<void> {
  const file = await open(path, "a");
  try {
    await file.writeFile(text, "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return 0;
    throw error;
  }
}

/** Cut a file off at a length, and wait until that is on the disk. */
async function truncateDurably(path: string, length: number): Promise<void> {
  const file = await open(path, "r+");
  try {
    await file.truncate(length);
    await file.sync();
  } finally {
    await file.close();
  }
}

/**
 * The events of a log file, and the file put right when its last write did
 * not finish: an event that lacks only its line end gets it, a piece of one
 * is cut off. Nobody was told that either had happened.
 */
async function openLog(
  path: string,
  log: StoreOptions["log"],
): Promise<{ events: readonly StoredEvent[]; bytes: number }> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return { events: [], bytes: 0 };
    throw error;
  }
  const { text, whole, rest, restIsEvent } = decodeLog(bytes);
  if (rest === "") return { events: readEvents(text).events, bytes: whole };
  if (restIsEvent) {
    await appendDurably(path, "\n");
    log(`yarpod: ${path}: the last event lacked its line end, which was added`);
    return { events: readEvents(`${text}${rest}\n`).events, bytes: bytes.length + 1 };
  }
  // Read first: a log that cannot be read is left as it is.
  const { events } = readEvents(text);
  await truncateDurably(path, whole);
  const start = JSON.stringify(rest.slice(0, 80));
  log(`yarpod: ${path}: the last event was not written whole and was cut off: ${start}`);
  return { events, bytes: whole };
}

/** Open the state kept in `options.dir`: replay its log. */
export async function openStore(options: StoreOptions): Promise<Store> {
  const { dir, now, secret, defaults, log } = options;
  const decisionsPath = join(dir, DECISIONS_FILE);
  const eventsPath = join(dir, EVENTS_FILE);

  async function safely(value: unknown): Promise<unknown> {
    const key = await secret();
    return key === null ? value : redactValue(value, redactorOf(key));
  }

  /**
   * The state the log begins the episode with, and where it comes from. A log
   * without a start is new, or an older yarpod wrote it. That one kept the
   * last change it accepted in decisions.json; the log can end with one that
   * it refused after it was written.
   */
  async function replayed() {
    try {
      const { events, bytes } = await openLog(eventsPath, log);
      const started = hasStart(events);
      const kept = started ? null : await readSaved(decisionsPath);
      if (kept !== null) {
        // As the log will hold it: what is checked, served and replayed is one thing.
        const saved = { revision: kept.revision, decisions: await safely(kept.decisions) };
        return { events, bytes, started, saved, from: DECISIONS_FILE };
      }
      const saved = projectDecisions(events, defaults);
      if (saved !== null && !started) {
        log(
          `yarpod: ${eventsPath} is from an older yarpod and there is no ${DECISIONS_FILE} beside ` +
            `it: revision ${saved.revision} was replayed from its changes`,
        );
      }
      return { events, bytes, started, saved, from: saved === null ? "defaults" : "older-events" };
    } catch (error) {
      if (error instanceof EventError) {
        throw new Error(`${eventsPath}: ${error.message}`, { cause: error });
      }
      throw error;
    }
  }
  const opened = await replayed();
  const { bytes, from } = opened;
  const saved: Saved | null = opened.saved;
  /** Whether the log says what the decisions were when their history in it begins. */
  let { started } = opened;
  const events: StoredEvent[] = [...opened.events];
  const size: LogSize = { events: events.length, bytes, types: countEvents(events) };
  /** The line the next event is written on. */
  let line = (events.at(-1)?.line ?? 0) + 1;
  let revision = saved === null ? 0 : saved.revision;

  /** The length of the log without a write that failed, while that write may still be in it. */
  let keep: number | null = null;

  /** Take a failed write out of the log. */
  async function cutBack(): Promise<void> {
    if (keep === null) return;
    if ((await sizeOf(eventsPath)) > keep) await truncateDurably(eventsPath, keep);
    keep = null;
  }

  /** The one place events are written. All of them are in the log after it, or none is. */
  async function append(...added: readonly object[]): Promise<void> {
    await cutBack();
    const time = now().toISOString();
    const lines: string[] = [];
    for (const event of added) {
      lines.push(`${JSON.stringify(await safely({ time, ...event }))}\n`);
    }
    const before = await sizeOf(eventsPath);
    const text = lines.join("");
    try {
      await appendDurably(eventsPath, text);
    } catch (error) {
      keep = before;
      try {
        await cutBack();
      } catch (left) {
        const why = left instanceof Error ? left.message : String(left);
        log(`yarpod: ${eventsPath}: a failed write is still in it, until the next one: ${why}`);
      }
      throw error;
    }
    // Read back from the text, so what is projected now is what a restart projects.
    for (const event of readEvents(text).events) {
      events.push({ ...event, line });
      line += 1;
    }
  }

  function startEvent(decisions: unknown): object {
    return { type: EPISODE_STARTED, from, revision, decisions };
  }

  async function project(decisions: readonly Decision[]): Promise<void> {
    const text = `${JSON.stringify(await safely({ revision, decisions }), null, 2)}\n`;
    try {
      const there = await readFile(decisionsPath, "utf8");
      if (there === text) return;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
    await writeWhole(decisionsPath, text);
  }

  /** The projection for a change that has happened: failing to write it does not undo the change. */
  async function projectAfter(decisions: readonly Decision[]): Promise<void> {
    try {
      await project(decisions);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      log(
        `yarpod: revision ${revision} is in the log, but ${decisionsPath} was not written: ${why}`,
      );
    }
  }

  let closed = false;
  /** When the last write asked for has ended, well or badly. */
  let settled: Promise<void> = Promise.resolve();

  /**
   * Run a write when every write asked for before it has ended. A long line
   * goes to the file in pieces, so two writes at once would leave pieces of
   * one line inside the other.
   */
  function inTurn(write: () => Promise<void>): Promise<void> {
    if (closed) return Promise.reject(new Error("the server has closed: nothing more is written"));
    const written = settled.then(write);
    // The failure is the caller's, through `written`; the next write goes on after it.
    settled = written.catch(() => undefined);
    return written;
  }

  return {
    dir,
    saved,
    size,
    safely,
    events: () => events,
    adopt(decisions) {
      return inTurn(async () => {
        assert(saved !== null, "there are saved decisions to adopt");
        assert(
          revision === saved.revision,
          "nothing was changed before the decisions were adopted",
        );
        if (!started) {
          await append(startEvent(decisions));
          started = true;
        }
        await projectAfter(decisions);
      });
    },
    commit(change) {
      return inTurn(async () => {
        assert(change.revision === revision + 1, `revision ${change.revision} after ${revision}`);
        assert(change.ops.length > 0, "a change has at least one op");
        const event = {
          type: CHANGE,
          revision: change.revision,
          ...change.by,
          ops: change.ops,
        };
        if (started) await append(event);
        else await append(startEvent(saved === null ? defaults : saved.decisions), event);
        started = true;
        revision = change.revision;
        await projectAfter(change.decisions);
      });
    },
    record(...added) {
      return inTurn(() => append(...added));
    },
    close() {
      closed = true;
    },
  };
}
