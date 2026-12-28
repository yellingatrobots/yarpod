/**
 * The proposer's runs and what applying one does to the slots the owner has
 * already filled. What a run proposed is in the event log. Its file,
 * `<state>/proposals/<n>.json`, holds the whole conversation as well, for
 * Learn and for the owner's eyes only; a run of an older yarpod, or of
 * `src/assist/main.ts`, has only its file.
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assert } from "../core/assert.ts";
import type { StoredEvent } from "../core/events.ts";
import { MUSIC_HEAD_FRAMES_DEFAULT } from "../core/rules.ts";
import { segmentAt } from "../core/segment-cut.ts";
import { contains } from "../core/time.ts";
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
  /** Keep a run under the next number, above `last` too, which is returned. Never replaces one. */
  add(proposal: NewProposal, last?: number): Promise<number>;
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

    async add(proposal, last = 0) {
      // The log holds the whole conversation: the owner's eyes only.
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // Another run may take a number between the listing and the write.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const n = Math.max(last, (await numbers()).at(-1) ?? 0) + 1;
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

/** What only the owner decides: a proposal has none of it, and applying one leaves it as it is. */
const isOwners = ({ kind }: Decision): boolean =>
  kind === "art" || kind === "notes" || kind === "mute" || kind === "opening";

/** Whether a slot holds anything that was made, picked or written for it. */
export function isFilled(slot: Slot): boolean {
  return (
    slot.video !== null ||
    slot.voiceOver !== null ||
    slot.still !== null ||
    slot.model !== null ||
    slot.seconds !== null ||
    slot.musicHeadFrames !== MUSIC_HEAD_FRAMES_DEFAULT ||
    slot.stillPrompt !== "" ||
    slot.motionPrompt !== ""
  );
}

/**
 * The frame nearest to `at` where a segment can stand among these decisions:
 * in the show, in no cut, in nothing another segment removes, and where no
 * other segment starts. `at` itself when there is none, for the parser to say
 * what is wrong.
 */
function placeNear(at: number, decisions: readonly Decision[]): number {
  const show = decisions.find((decision) => decision.kind === "show");
  if (show === undefined) return at;
  // What a segment removes before it is no place for another, as a cut is none.
  const removed = decisions.flatMap((decision) => {
    if (decision.kind === "cut") return [decision.range];
    if (decision.kind !== "segment" || decision.stop === decision.at) return [];
    return [{ start: decision.stop, end: decision.at }];
  });
  const taken = new Set(
    decisions.flatMap((decision) => (decision.kind === "segment" ? [decision.at] : [])),
  );
  const { start, end } = show.range;
  const inShow = (frame: number) => start <= frame && frame < end;
  const free = (frame: number) =>
    inShow(frame) && !taken.has(frame) && !removed.some((range) => contains(range, frame));
  if (free(at)) return at;
  // The nearest free frame is beside `at`, the show's edge, a cut's edge or a run of segments.
  const edges = [at, start, end - 1, ...removed.flatMap((range) => [range.start - 1, range.end])];
  const near: number[] = [];
  for (const edge of edges) {
    for (let step = 0; step <= taken.size; step += 1) near.push(edge - step, edge + step);
  }
  const [nearest] = near
    .filter(free)
    .toSorted((a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b);
  return nearest ?? at;
}

/** For each slot whose contents are kept by `carrySlots`, the decision that holds them after it. */
export function carriedSlots(
  before: readonly Decision[],
  after: readonly Decision[],
  used: ReadonlySet<string> = new Set(),
): Record<string, string> {
  const carried: Record<string, string> = {};
  for (const from of before) {
    if (!("slot" in from) || !(isFilled(from.slot) || used.has(from.id))) continue;
    const to = after.find((decision) => "slot" in decision && decision.slot === from.slot);
    assert(to !== undefined, `the contents of ${from.id} are kept`);
    carried[from.id] = to.id;
  }
  return carried;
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
 * The decisions with each segment that cannot stand where it is moved to the nearest frame
 * where it can, and with what it removes shortened where that reaches into a cut or over
 * another segment.
 */
export function refitSegments(decisions: readonly Decision[]): Decision[] {
  let result = [...decisions];
  for (const decision of decisions) {
    if (decision.kind !== "segment") continue;
    const others = result.filter(({ id }) => id !== decision.id);
    const fitted = segmentAt(others, decision, placeNear(decision.at, others));
    if (fitted.at === decision.at && fitted.stop === decision.stop) continue;
    result = result.map((each) => (each.id === decision.id ? fitted : each));
  }
  return result;
}

/**
 * Put a decision with a slot among others, at the nearest frame they leave it
 * and under a name none of them has. A closing goes into the closing there is.
 */
export function keepSlotted(
  decisions: readonly Decision[],
  kept: Slotted,
): { decisions: Decision[]; id: string } {
  const closing = decisions.find((decision) => decision.kind === "closing");
  if (kept.kind === "closing" && closing !== undefined) {
    const holder = { ...closing, slot: kept.slot };
    return {
      decisions: decisions.map((decision) => (decision === closing ? holder : decision)),
      id: closing.id,
    };
  }
  const id = freeId(kept.id, new Set(decisions.map((decision) => decision.id)));
  const placed =
    kept.kind === "segment"
      ? segmentAt(decisions, { ...kept, id }, placeNear(kept.at, decisions))
      : { ...kept, id };
  return { decisions: [...decisions, placed], id };
}

/**
 * The proposal's decisions, with every filled slot of the current ones
 * carried over: a segment's to the proposal's segment nearest in time that
 * no nearer filled slot has taken, the closing's to the closing. A filled
 * slot the proposal has no place for stays as the decision it was in, moved
 * to the nearest frame the proposal leaves it when it would stand in a cut or
 * outside the show: nothing is dropped by applying a proposal. The art decision,
 * the show notes, the mutes and the opening are kept as they are: they are the owner's, and no
 * proposer writes one.
 * A slot that something was made for (`used`) counts as filled: its stills and
 * videos, and a recording under way, are found by the slot.
 */
export function carrySlots(
  current: readonly Decision[],
  proposed: readonly Decision[],
  used: ReadonlySet<string> = new Set(),
): Decision[] {
  const isKept = ({ id, slot }: Slotted) => isFilled(slot) || used.has(id);
  const offered = proposed.filter((decision) => !isOwners(decision));
  let result: Decision[] = [...offered];
  const keep = (decision: Slotted): void => {
    result = keepSlotted(result, decision).decisions;
  };

  const closing = current.find((decision) => decision.kind === "closing");
  if (closing !== undefined && isKept(closing)) {
    const index = result.findIndex((decision) => decision.kind === "closing");
    const target = result[index];
    if (target?.kind === "closing") result[index] = { ...target, slot: closing.slot };
    else keep(closing);
  }

  const filled = current.filter(
    (decision): decision is Segment => decision.kind === "segment" && isKept(decision),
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
  return [...result, ...current.filter(isOwners)];
}

/**
 * Whether two sets of decisions differ in the art decision and the mutes at
 * most: every other decision is the same, in the same place. Neither moves
 * anything in the show, so a proposal made from one set fits the other.
 */
export function sameButOwners(one: readonly Decision[], other: readonly Decision[]): boolean {
  const rest = (decisions: readonly Decision[]) =>
    decisions.filter((decision) => !isOwners(decision));
  return isDeepStrictEqual(rest(one), rest(other));
}

/** What a run proposed, from its `proposal-made` event; null for one that has only its file. */
export function proposalInLog(events: readonly StoredEvent[], n: number): StoredProposal | null {
  const event = events.find(({ type, fields }) => type === "proposal-made" && fields.n === n);
  if (event === undefined) return null;
  const { note, runner, createdAt, decisions } = event.fields;
  if (typeof note !== "string" || typeof runner !== "string" || typeof createdAt !== "string") {
    throw new Error(
      `the event log, line ${event.line}: a proposal without its note, runner or time`,
    );
  }
  return { n, note, runner, createdAt, decisions };
}

/** The numbers of the runs that are in the log. */
export function proposalsInLog(events: readonly StoredEvent[]): number[] {
  return events.flatMap(({ type, fields }) =>
    type === "proposal-made" && typeof fields.n === "number" ? [fields.n] : [],
  );
}
