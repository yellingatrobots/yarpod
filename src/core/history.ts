/**
 * Undo and Redo, as a projection of the event log (ADR 0006). The log is never
 * rewritten: to undo a change is a new change, which says which one it undoes.
 *
 * What is undone is what the owner did: an edit, an Enhance, a proposal. What
 * a job put in a slot meanwhile is not his, and stays as it is.
 */
import { defaultCutAudio } from "./defaults.ts";
import {
  applyOps,
  CHANGE,
  changeOf,
  EPISODE_STARTED,
  EventError,
  replayEvents,
  startOf,
  type DecisionOp,
  type RawDecision,
  type StoredEvent,
} from "./events.ts";

/** One change of the owner's. */
export interface HistoryEntry {
  readonly revision: number;
  /** The line of the event that made it: what was made for a slot after it came after the change. */
  readonly line: number;
  /**
   * Segments that made way when it was last undone or done again: the Stop, the position
   * and the audio each had, and those it got (`placeOf`).
   */
  readonly moved: Readonly<Record<string, { readonly was: Fields; readonly is: Fields }>>;
  readonly before: readonly RawDecision[];
  readonly after: readonly RawDecision[];
  /**
   * Of a proposal: for each slot whose contents were kept, the decision they
   * went to. Once it was undone, as they went back then: from after to before, turned round.
   */
  readonly carried: Readonly<Record<string, string>> | null;
  /** What it was, for the owner to read. */
  readonly label: string;
}

/** What can be undone and what can be done again, each with the next one last. */
export interface History {
  readonly undo: readonly HistoryEntry[];
  readonly redo: readonly HistoryEntry[];
}

type Fields = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether two values from JSON say the same, in whatever order their fields are. */
export function same(one: unknown, other: unknown): boolean {
  if (Array.isArray(one) && Array.isArray(other)) {
    return one.length === other.length && one.every((item, index) => same(item, other[index]));
  }
  if (!isRecord(one) || !isRecord(other)) return one === other;
  const names = new Set([...Object.keys(one), ...Object.keys(other)]);
  return [...names].every((name) => same(one[name], other[name]));
}

/** A decision with all its fields: here only its id is typed. */
const fieldsOf = (decision: RawDecision): Fields => ({ ...decision });

const find = (decisions: readonly RawDecision[], id: string): RawDecision | undefined =>
  decisions.find((decision) => decision.id === id);

const KIND_NAMES: Readonly<Record<string, string>> = {
  coldOpen: "cold open",
  mute: "mute",
  notes: "show notes",
  picture: "picture override",
};
const FIELD_NAMES: Readonly<Record<string, string>> = {
  at: "position",
  chapters: "chapters",
  coverPrompt: "cover prompt",
  layout: "layout",
  model: "video model",
  motionPrompt: "motion prompt",
  musicHeadFrames: "sting",
  range: "position",
  seconds: "video length",
  still: "picked still",
  stillPrompt: "still prompt",
  stop: "Stop",
  summary: "summary",
  thumbnailPrompt: "thumbnail prompt",
  voiceOver: "voice-over",
};

function nameOf(decision: RawDecision): string {
  const { title, kind } = fieldsOf(decision);
  if (typeof title === "string" && title !== "") return `“${title}”`;
  return typeof kind === "string" ? (KIND_NAMES[kind] ?? kind) : "decision";
}

/** The fields that differ, those of a slot by their own names. */
function changedFields(one: Fields, other: Fields): string[] {
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].flatMap((name) => {
    const [a, b] = [one[name], other[name]];
    if (same(a, b)) return [];
    return name === "slot" && isRecord(a) && isRecord(b) ? changedFields(a, b) : [name];
  });
}

function labelOf(
  fields: Fields,
  ops: readonly DecisionOp[],
  ids: readonly string[],
  before: readonly RawDecision[],
  after: readonly RawDecision[],
): string {
  if (typeof fields.proposal === "number") return `proposal ${fields.proposal} applied`;
  // What came along with it, as a segment does with a cut, is put before it.
  const last = ids.at(-1)!;
  const op = ops.at(-1);
  const named = op?.op === "put" ? op.decision.id : op?.id;
  const id = named !== undefined && ids.includes(named) ? named : last;
  const [was, is] = [find(before, id), find(after, id)];
  if (was === undefined) return `${nameOf(is!)} added`;
  if (is === undefined) return `${nameOf(was)} removed`;
  if (fields.enhanced === true) return `Enhance of ${nameOf(is)}`;
  const [name, ...others] = changedFields(fieldsOf(was), fieldsOf(is));
  const what = name === undefined || others.length > 0 ? "" : `${FIELD_NAMES[name] ?? name} of `;
  return `${what}${nameOf(is)} changed`;
}

/** The ids of the decisions that differ between two states. */
function changedIds(before: readonly RawDecision[], after: readonly RawDecision[]): string[] {
  const ids = new Set([...before, ...after].map(({ id }) => id));
  return [...ids].filter((id) => !same(find(before, id), find(after, id)));
}

function carriedOf(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  return Object.fromEntries(
    Object.entries(value).filter((move): move is [string, string] => typeof move[1] === "string"),
  );
}

/**
 * Where a segment is, what it removes and what is heard there: all that making way can
 * change. One stored without a Stop or audio is read as the parser reads it.
 */
function placeOf(segment: RawDecision): Fields {
  const { stop, at, audio } = fieldsOf(segment);
  return { stop: stop ?? at, at, audio: audio ?? defaultCutAudio() };
}

/** The segments that stand elsewhere after a change than before it, or remove or sound otherwise. */
function movedIn(
  before: readonly RawDecision[],
  after: readonly RawDecision[],
): HistoryEntry["moved"] {
  return Object.fromEntries(
    before.flatMap((decision) => {
      const now = find(after, decision.id);
      if (now === undefined || fieldsOf(decision).kind !== "segment") return [];
      const [was, is] = [placeOf(decision), placeOf(now)];
      return same(was, is) ? [] : [[decision.id, { was, is }]];
    }),
  );
}

const turnedRound = (carried: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(carried).map(([from, to]) => [to, from]));

/** What the owner can undo and do again. It goes back to the start that the log has. */
export function projectHistory(events: readonly StoredEvent[]): History {
  let decisions: readonly RawDecision[] | null = null;
  const undo: HistoryEntry[] = [];
  let redo: HistoryEntry[] = [];
  /** Move the last entry of one list to the other. It must be the one the event names. */
  function move(
    from: HistoryEntry[],
    to: HistoryEntry[],
    carriedNow: unknown,
    moved: HistoryEntry["moved"],
    revision: unknown,
    turn: (carried: Record<string, string>) => Record<string, string>,
  ): void {
    const entry = from.pop();
    if (entry === undefined || entry.revision !== revision) {
      throw new EventError(`revision ${String(revision)} is not the next to undo or do again`);
    }
    const carried = carriedOf(carriedNow);
    const own = new Set(changedIds(entry.before, entry.after));
    const others = Object.entries(moved).filter(([id]) => !own.has(id));
    to.push({ ...entry, moved: Object.fromEntries(others), carried: carried && turn(carried) });
  }
  replayEvents(events, (event) => {
    const { type, fields } = event;
    if (type === EPISODE_STARTED) decisions = startOf(event).decisions;
    // Before the start: history, which the start takes the place of.
    if (type !== CHANGE || decisions === null) return;
    const before = decisions;
    const { revision, ops } = changeOf(event);
    const after = applyOps(before, ops);
    decisions = after;
    if (fields.undoes !== undefined)
      return move(undo, redo, fields.carried, movedIn(before, after), fields.undoes, turnedRound);
    if (fields.redoes !== undefined)
      return move(
        redo,
        undo,
        fields.carried,
        movedIn(before, after),
        fields.redoes,
        (same) => same,
      );
    const ids = changedIds(before, after);
    // A job's change is not the owner's, and one that changed nothing is nothing to undo.
    if (fields.job !== undefined || ids.length === 0) return;
    const label = labelOf(fields, ops, ids, before, after);
    undo.push({
      revision,
      line: event.line,
      before,
      after,
      carried: carriedOf(fields.carried),
      moved: {},
      label,
    });
    redo = [];
  });
  return { undo, redo };
}

/** Each field that the change made different, put back; one that changed again since stays as it is now. */
function mergeBack(now: Fields, from: Fields, to: Fields): Fields {
  const merged: Record<string, unknown> = { ...now };
  for (const name of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const [current, left, right] = [now[name], from[name], to[name]];
    if (same(left, right)) continue;
    if (
      isRecord(current) &&
      isRecord(left) &&
      isRecord(right) &&
      // The trim of a recording is by itself: Finalize can have added a file beside it.
      (name === "slot" ||
        (name === "voiceOver" &&
          [left, right].every(({ recorded }) => same(recorded, current.recorded))))
    ) {
      merged[name] = mergeBack(current, left, right);
    } else if (same(current, left)) {
      merged[name] = right;
    }
  }
  return merged;
}

export interface Swap {
  readonly ops: DecisionOp[];
  /** Of a proposal: where the contents of each slot go. */
  readonly carried?: Readonly<Record<string, string>>;
  /** The names of decisions that stay, though the change had brought them: something was made for them since. */
  readonly kept: readonly string[];
}

/** Put a decision that stays among others, where it fits. `id` is what holds its contents then. */
export type Keep = (
  decisions: readonly RawDecision[],
  decision: RawDecision,
) => { readonly decisions: readonly RawDecision[]; readonly id: string };

const isClosing = (decision: RawDecision) => fieldsOf(decision).kind === "closing";

function swapEdit(
  current: readonly RawDecision[],
  from: readonly RawDecision[],
  to: readonly RawDecision[],
  used: ReadonlySet<string>,
): Swap {
  const ops: DecisionOp[] = [];
  const kept: string[] = [];
  for (const id of changedIds(from, to)) {
    const [now, left, right] = [find(current, id), find(from, id), find(to, id)];
    if (now === undefined) {
      // One that did not come back, for a closing that stays, has nothing to change.
      if (left !== undefined) continue;
      const stays = isClosing(right!) ? current.find(isClosing) : undefined;
      // There is one closing: the one there is stays, with what was made for it.
      if (stays === undefined) ops.push({ op: "put", decision: right! });
      else kept.push(nameOf(stays));
    } else if (left !== undefined && right !== undefined) {
      const merged = mergeBack(fieldsOf(now), fieldsOf(left), fieldsOf(right));
      ops.push({ op: "put", decision: { ...merged, id } });
    } else if (left !== undefined && same(now, left) && !used.has(id)) {
      ops.push({ op: "remove", id });
    } else {
      // It is there with what was made for it since, or stayed for that before.
      ops.push({ op: "put", decision: now });
      kept.push(nameOf(now));
    }
  }
  return { ops, kept };
}

/**
 * The decisions of before a proposal, or of after it again. What is in the
 * slots now goes along, a slot that something was made for since stays, and
 * the art, the show notes, the mutes and the opening are as they are now: no proposal holds any.
 */
function swapProposal(
  current: readonly RawDecision[],
  from: readonly RawDecision[],
  to: readonly RawDecision[],
  allMoves: Readonly<Record<string, string>>,
  used: ReadonlySet<string>,
  keep: Keep,
): Swap {
  const isOwners = (decision: RawDecision) =>
    ["art", "mute", "notes", "opening"].includes(String(fieldsOf(decision).kind));
  const slotOf = (decision: RawDecision | undefined) => decision && fieldsOf(decision).slot;
  // What stayed at the last Undo went to no decision of this side: it stays again.
  const moves = Object.fromEntries(
    Object.entries(allMoves).filter(([, right]) => find(to, right) !== undefined),
  );
  const source = new Map(Object.entries(moves).map(([left, right]) => [right, left]));
  let next: readonly RawDecision[] = to
    .filter((decision) => !isOwners(decision))
    .map((decision) => {
      const left = source.get(decision.id);
      const slot = left === undefined ? undefined : slotOf(find(current, left));
      return slot === undefined ? decision : { ...decision, slot };
    });
  const carried: Record<string, string> = { ...moves };
  const kept: string[] = [];
  for (const decision of current) {
    const slot = slotOf(decision);
    if (slot === undefined || Object.hasOwn(moves, decision.id)) continue;
    const stayed = Object.hasOwn(allMoves, decision.id);
    if (!stayed && !used.has(decision.id) && same(slot, slotOf(find(from, decision.id)))) continue;
    const stays = keep(next, decision);
    next = stays.decisions;
    carried[decision.id] = stays.id;
    kept.push(nameOf(decision));
  }
  const puts = [...next, ...current.filter(isOwners)];
  return {
    ops: [
      ...current.map(({ id }): DecisionOp => ({ op: "remove", id })),
      ...puts.map((decision): DecisionOp => ({ op: "put", decision })),
    ],
    carried,
    kept,
  };
}

/**
 * The ops that undo an entry, or do it again, on the decisions as they are
 * now. `used` are the slots that anything was made for since the entry's line:
 * none is taken away, and history goes on past it.
 */
export function swapOf(
  entry: HistoryEntry,
  direction: "undo" | "redo",
  current: readonly RawDecision[],
  used: ReadonlySet<string>,
  keep: Keep,
): Swap {
  const { before, after, carried } = entry;
  const [from, to] = direction === "undo" ? [after, before] : [before, after];
  if (carried === null) {
    const { ops, kept } = swapEdit(current, from, to, used);
    // A segment that made way goes back as it was, with its Stop and its audio, unless it
    // was moved or trimmed since.
    const back = Object.entries(entry.moved).flatMap(([id, { was, is }]): DecisionOp[] => {
      const now = find(current, id);
      if (now === undefined || !same(placeOf(now), is)) return [];
      return [{ op: "put", decision: { ...now, ...was } }];
    });
    return { ops: [...back, ...ops], kept };
  }
  const moves = direction === "redo" ? carried : turnedRound(carried);
  return swapProposal(current, from, to, moves, used, keep);
}
