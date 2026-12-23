/**
 * The event log as text, and the decisions as a projection of it (ADR 0006).
 *
 * `readEvents` turns the text of `events.jsonl` into events. `projectDecisions`
 * replays those that change the decisions. Both are pure: who opens the file
 * decides what to do about a line that a write left unfinished.
 */
import { assert } from "./assert.ts";

/** A decision as the log holds it: an id is certain, the rest is `parseDecisions`' to check. */
export interface RawDecision {
  readonly id: string;
}

export type DecisionOp =
  | { readonly op: "put"; readonly decision: RawDecision }
  | { readonly op: "remove"; readonly id: string };

/** An op, or a line of the log, that does not say what it must. */
export class EventError extends Error {}

/** An event as it stands in the log. Only its type is checked when it is read. */
export interface StoredEvent {
  readonly type: string;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Its line in the file, from 1: what an error names. */
  readonly line: number;
}

export interface EventsRead {
  readonly events: readonly StoredEvent[];
  /**
   * What follows the last line end: "" in a whole log. A line is written with
   * its end, so this is an event whose write did not finish.
   */
  readonly unfinished: string;
}

/**
 * What the decisions were when their history in the log begins. In a log that
 * an older yarpod wrote it comes after changes: those are history, and the
 * replay begins here.
 */
export const EPISODE_STARTED = "episode-started";
/** An accepted change: `{ revision, ops }`. */
export const CHANGE = "change";

export interface DecisionsProjection {
  readonly revision: number;
  readonly decisions: readonly RawDecision[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export interface LogText {
  /** The whole lines. */
  readonly text: string;
  /** How many bytes they are. */
  readonly whole: number;
  /** What follows the last line end: "" unless a write did not finish. */
  readonly rest: string;
  /** Whether that is an event which lacks only its line end. */
  readonly restIsEvent: boolean;
}

function utf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

function isOneEvent(text: string): boolean {
  try {
    return readEvents(`${text}\n`).events.length === 1;
  } catch (error) {
    if (error instanceof EventError) return false;
    throw error;
  }
}

/** A log's bytes as text. A whole line that is not UTF-8 is an EventError. */
export function decodeLog(bytes: Uint8Array): LogText {
  const whole = bytes.lastIndexOf(0x0a) + 1;
  const text = utf8(bytes.subarray(0, whole));
  if (text === null) throw new EventError("a line is not UTF-8 text");
  const tail = bytes.subarray(whole);
  const rest = utf8(tail);
  // A piece can end inside a character: it is shown as it can be, and is no event.
  if (rest === null) {
    return { text, whole, rest: new TextDecoder().decode(tail), restIsEvent: false };
  }
  return { text, whole, rest, restIsEvent: isOneEvent(rest) };
}

/** The events of a log's text. A whole line that is not an event is an EventError that names it. */
export function readEvents(text: string): EventsRead {
  const lines = text.split("\n");
  const unfinished = lines.pop();
  assert(unfinished !== undefined, "a split text has at least one piece");
  const events: StoredEvent[] = [];
  for (const [index, content] of lines.entries()) {
    if (content.trim() === "") continue;
    const line = index + 1;
    let value: unknown;
    try {
      value = JSON.parse(content);
    } catch (error) {
      throw new EventError(`line ${line} is not JSON`, { cause: error });
    }
    if (!isRecord(value) || typeof value.type !== "string") {
      throw new EventError(`line ${line} is not an event: it has no type`);
    }
    events.push({ type: value.type, fields: value, line });
  }
  return { events, unfinished };
}

function decisionOf(value: unknown, where: string): RawDecision {
  if (!isRecord(value)) throw new EventError(`${where} is not an object`);
  const { id } = value;
  if (typeof id !== "string" || id === "") {
    throw new EventError(`${where}.id is not a non-empty string`);
  }
  return { ...value, id };
}

/** One op from untrusted JSON. `where` names it in the error. */
export function parseOp(value: unknown, where: string): DecisionOp {
  if (!isRecord(value)) throw new EventError(`${where} is not an object`);
  if (value.op === "put") {
    return { op: "put", decision: decisionOf(value.decision, `${where}.decision`) };
  }
  if (value.op === "remove") {
    const { id } = value;
    if (typeof id !== "string" || id === "") {
      throw new EventError(`${where}.id is not a non-empty string`);
    }
    return { op: "remove", id };
  }
  throw new EventError(`${where}.op is neither "put" nor "remove"`);
}

/**
 * The ops applied in order to a copy. `put` replaces the decision with the
 * same id where it stands, or adds it at the end. Removing a decision that is
 * not there is an EventError, so a change never does less than it says.
 */
export function applyOps(
  decisions: readonly RawDecision[],
  ops: readonly DecisionOp[],
): RawDecision[] {
  const result = [...decisions];
  for (const op of ops) {
    const id = op.op === "put" ? op.decision.id : op.id;
    const index = result.findIndex((decision) => decision.id === id);
    if (op.op === "put") {
      if (index === -1) result.push(op.decision);
      else result[index] = op.decision;
    } else {
      if (index === -1) throw new EventError(`no decision with id ${JSON.stringify(id)}`);
      result.splice(index, 1);
    }
  }
  return result;
}

export function startOf({ fields }: StoredEvent): DecisionsProjection {
  const { revision, decisions } = fields;
  if (!isRevision(revision)) throw new EventError("its revision is not a whole number");
  if (!Array.isArray(decisions)) throw new EventError("its decisions are not a list");
  return {
    revision,
    decisions: decisions.map((item, index) => decisionOf(item, `decisions[${index}]`)),
  };
}

export function changeOf({ fields }: StoredEvent): { revision: number; ops: DecisionOp[] } {
  const { revision, ops } = fields;
  if (!isRevision(revision)) throw new EventError("its revision is not a whole number");
  if (!Array.isArray(ops)) throw new EventError("its ops are not a list");
  return { revision, ops: ops.map((op, index) => parseOp(op, `ops[${index}]`)) };
}

/** Whether a log says where the history of the decisions in it begins. */
export function hasStart(events: readonly StoredEvent[]): boolean {
  return events.some(({ type }) => type === EPISODE_STARTED);
}

/**
 * The decisions and their revision, by replaying the log from its
 * `episode-started` event; null when no event touches them.
 *
 * A log without that event is one that an older yarpod wrote. Its first
 * change was made to `defaults`, the decisions a new episode then had. It can
 * hold a change twice under one revision: the first of the two was written
 * and then refused, because `decisions.json` could not be saved. The later
 * one is the one that happened.
 */
export function projectDecisions(
  events: readonly StoredEvent[],
  defaults: readonly RawDecision[],
): DecisionsProjection | null {
  const started = hasStart(events);
  let current: DecisionsProjection | null = null;
  /** The state the last change was made to, for a change that takes its place. */
  let before: DecisionsProjection | null = null;
  for (const event of events) {
    try {
      if (event.type === EPISODE_STARTED) {
        if (current !== null) throw new EventError("the episode has already started");
        current = startOf(event);
      } else if (event.type === CHANGE) {
        const { revision, ops } = changeOf(event);
        // Before the start: history, which the start takes the place of.
        if (started && current === null) continue;
        const last: DecisionsProjection = current ?? { revision: 0, decisions: defaults };
        const repeated = !started && before !== null && revision === last.revision;
        const base: DecisionsProjection = repeated && before !== null ? before : last;
        if (revision !== base.revision + 1) {
          throw new EventError(`revision ${revision} does not follow ${last.revision}`);
        }
        before = base;
        current = { revision, decisions: applyOps(base.decisions, ops) };
      }
    } catch (error) {
      if (!(error instanceof EventError)) throw error;
      throw new EventError(`line ${event.line} (${event.type}): ${error.message}`, {
        cause: error,
      });
    }
  }
  return current;
}

/** The decisions as they were at a revision; null when the log never had it. */
export function projectDecisionsAt(
  events: readonly StoredEvent[],
  defaults: readonly RawDecision[],
  revision: number,
): DecisionsProjection | null {
  const last = events.findLastIndex(
    ({ type, fields }) =>
      (type === CHANGE || type === EPISODE_STARTED) && fields.revision === revision,
  );
  if (last === -1) return revision === 0 ? { revision, decisions: defaults } : null;
  return projectDecisions(events.slice(0, last + 1), defaults);
}

/** Run each event through `apply`; what is wrong with one is an EventError that names its line. */
export function replayEvents(
  events: readonly StoredEvent[],
  apply: (event: StoredEvent) => void,
): void {
  for (const event of events) {
    try {
      apply(event);
    } catch (error) {
      if (!(error instanceof EventError)) throw error;
      throw new EventError(`line ${event.line} (${event.type}): ${error.message}`, {
        cause: error,
      });
    }
  }
}

/** How many events of each type a log holds, the most frequent first. */
export function countEvents(events: readonly StoredEvent[]): [type: string, count: number][] {
  const counts = new Map<string, number>();
  for (const { type } of events) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}
