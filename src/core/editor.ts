/**
 * What the page shows that is not an edit, as projections of the event log
 * (ADR 0006): where the owner is in the editor, his preferences in this
 * episode, and what each prompt said before.
 *
 * The playhead as it moves and the zoom are not events: they would add one
 * for each frame.
 */
import { CHANGE, EPISODE_STARTED, replayEvents, type StoredEvent } from "./events.ts";
import { ART_ID } from "./defaults.ts";
import { STILLS_COUNT_DEFAULT, STILLS_COUNT_MAX } from "./rules.ts";
import type { Frame } from "./time.ts";
import { varietyOf, VARIETY_RANDOM, type Variety } from "./variety.ts";

export type View = "watch" | "review";
/** The panels that stand by themselves. The model picker and the comparison belong to a click. */
export const PANELS = ["proposals", "artwork", "lesson", "tray", "shownotes"] as const;
export type Panel = (typeof PANELS)[number];

/** The marked stretch of the recording; its end is null until it is marked. */
export interface Marks {
  readonly start: Frame;
  readonly end: Frame | null;
}

export const TRACKS = [
  "joshCamera",
  "ianCamera",
  "share",
  "video",
  "josh",
  "ian",
  "music",
  "voice",
] as const;
export type TrackName = (typeof TRACKS)[number];

/** The seconds that play before and after a join or a transition. */
export interface Roll {
  readonly before: number;
  readonly after: number;
}

export interface Preferences {
  readonly stillsCount: number;
  readonly stillsVariety: Variety;
  readonly cutRoll: Roll;
  readonly transitionRoll: Roll;
  readonly hiddenTracks: readonly TrackName[];
  /** Whether new covers, and new thumbnails, have the show's title in them. */
  readonly coverTitle: boolean;
  readonly thumbnailTitle: boolean;
}

export const ROLL_SECONDS_DEFAULT = 2;
export const ROLL_SECONDS_MIN = 0.25;
export const ROLL_SECONDS_MAX = 30;
const ROLL_DEFAULT: Roll = { before: ROLL_SECONDS_DEFAULT, after: ROLL_SECONDS_DEFAULT };

export const PREFERENCES_DEFAULT: Preferences = {
  stillsCount: STILLS_COUNT_DEFAULT,
  stillsVariety: VARIETY_RANDOM,
  cutRoll: ROLL_DEFAULT,
  transitionRoll: ROLL_DEFAULT,
  hiddenTracks: [],
  coverTitle: true,
  thumbnailTitle: true,
};

export interface Place {
  /** The decision that was selected, made or changed last; null when none was. */
  readonly decision: string | null;
  readonly marks: Marks | null;
  readonly view: View;
  readonly script: boolean;
  readonly panel: Panel | null;
  readonly preferences: Preferences;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFrameNumber(value: unknown): value is Frame {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Marks from untrusted JSON; undefined when they are none. */
export function marksOf(value: unknown): Marks | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || !isFrameNumber(value.start)) return undefined;
  const { start, end } = value;
  if (end === null) return { start, end };
  return isFrameNumber(end) && end > start ? { start, end } : undefined;
}

function rollOf(value: unknown): Roll | undefined {
  if (!isRecord(value)) return undefined;
  const { before, after } = value;
  const isSeconds = (seconds: unknown): seconds is number =>
    typeof seconds === "number" &&
    seconds >= ROLL_SECONDS_MIN &&
    seconds <= ROLL_SECONDS_MAX &&
    Number.isInteger(seconds * 4);
  return isSeconds(before) && isSeconds(after) ? { before, after } : undefined;
}

/** One preference from untrusted JSON, as the part of the preferences it sets; undefined for any other. */
export function preferenceOf(name: unknown, value: unknown): Partial<Preferences> | undefined {
  switch (name) {
    case "stillsCount":
      return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 1 &&
        value <= STILLS_COUNT_MAX
        ? { stillsCount: value }
        : undefined;
    case "stillsVariety": {
      const variety = varietyOf(value);
      return variety === undefined ? undefined : { stillsVariety: variety };
    }
    case "cutRoll":
    case "transitionRoll": {
      const roll = rollOf(value);
      return roll === undefined ? undefined : { [name]: roll };
    }
    case "coverTitle":
    case "thumbnailTitle":
      return typeof value === "boolean" ? { [name]: value } : undefined;
    case "hiddenTracks": {
      if (!Array.isArray(value)) return undefined;
      const tracks = TRACKS.filter((track) => value.includes(track));
      return tracks.length === value.length ? { hiddenTracks: tracks } : undefined;
    }
    default:
      return undefined;
  }
}

/** Where the view is, from untrusted JSON; undefined when it says none. */
export function viewOf(value: unknown): Pick<Place, "view" | "script" | "panel"> | undefined {
  if (!isRecord(value)) return undefined;
  const { view, script } = value;
  if ((view !== "watch" && view !== "review") || typeof script !== "boolean") return undefined;
  const panel = value.panel === null ? null : PANELS.find((name) => name === value.panel);
  return panel === undefined ? undefined : { view, script, panel };
}

/** The decision a change of the owner's is about: the last one it put. Null for any other change. */
function changedDecision({ fields }: StoredEvent): string | null {
  // A job's change, a proposal applied, an Enhance that ended and notes that a model wrote
  // are not the owner at a decision.
  // One that is undone or done again is, but a whole proposal is no place.
  const { job, proposal, enhanced, written, carried } = fields;
  if ([job, proposal, enhanced, written, carried].some((by) => by !== undefined)) return null;
  if (!Array.isArray(fields.ops)) return null;
  const last: unknown = fields.ops.at(-1);
  if (!isRecord(last) || last.op !== "put" || !isRecord(last.decision)) return null;
  return typeof last.decision.id === "string" ? last.decision.id : null;
}

/** Where the owner is. `exists` says whether a decision is still there: one that is gone is passed over. */
export function projectPlace(
  events: readonly StoredEvent[],
  exists: (decision: string) => boolean,
): Place {
  let place: Place = {
    decision: null,
    marks: null,
    view: "watch",
    script: false,
    panel: null,
    preferences: PREFERENCES_DEFAULT,
  };
  replayEvents(events, (event) => {
    const { type, fields } = event;
    if (type === "decision-selected" || type === CHANGE) {
      const id = type === CHANGE ? changedDecision(event) : fields.decision;
      if (typeof id === "string" && exists(id)) place = { ...place, decision: id };
    } else if (type === "marks-set") {
      place = { ...place, marks: marksOf(fields.marks) ?? null };
    } else if (type === "view-opened") {
      place = { ...place, ...viewOf(fields) };
    } else if (type === "preference-set") {
      const preferences = { ...place.preferences, ...preferenceOf(fields.name, fields.value) };
      place = { ...place, preferences };
    }
  });
  return place;
}

export const PROMPTS = ["stillPrompt", "motionPrompt", "coverPrompt", "thumbnailPrompt"] as const;
export type PromptName = (typeof PROMPTS)[number];
/** For each decision, what a prompt goes back to with Undo. A prompt with nothing before it is not there. */
export type Undo = Readonly<Record<string, Partial<Record<PromptName, string>>>>;

/**
 * What Undo gives for every prompt, however long ago it was written. A prompt
 * that is put back to what it said before is one step undone, so that Undo
 * goes on to the one before that.
 */
export function projectUndo(events: readonly StoredEvent[]): Undo {
  const said = new Map<string, Map<PromptName, string[]>>();
  function see(decision: unknown): void {
    if (!isRecord(decision) || typeof decision.id !== "string") return;
    const holder = isRecord(decision.slot) ? decision.slot : decision;
    for (const name of PROMPTS) {
      const text = holder[name];
      if (typeof text !== "string") continue;
      const prompts = said.get(decision.id) ?? new Map<PromptName, string[]>();
      said.set(decision.id, prompts);
      const texts = prompts.get(name) ?? [];
      prompts.set(name, texts);
      if (texts.at(-1) === text) continue;
      if (texts.at(-2) === text) texts.pop();
      else texts.push(text);
    }
  }
  /** What each slot said goes with its contents, and a new slot has said nothing. */
  function carry(moves: Readonly<Record<string, unknown>>): void {
    const kept = Object.entries(moves).flatMap(([from, to]) => {
      const prompts = said.get(from);
      return prompts === undefined || typeof to !== "string" ? [] : [[to, prompts] as const];
    });
    const art = said.get(ART_ID);
    said.clear();
    for (const [to, prompts] of kept) said.set(to, prompts);
    if (art !== undefined) said.set(ART_ID, art);
  }
  replayEvents(events, ({ type, fields }) => {
    if (type === EPISODE_STARTED && Array.isArray(fields.decisions)) fields.decisions.forEach(see);
    if (type === CHANGE && isRecord(fields.carried)) carry(fields.carried);
    if (type === CHANGE && Array.isArray(fields.ops)) {
      for (const op of fields.ops) if (isRecord(op) && op.op === "put") see(op.decision);
    }
  });
  const undo: Record<string, Partial<Record<PromptName, string>>> = {};
  for (const [id, prompts] of said) {
    for (const [name, texts] of prompts) {
      const before = texts.at(-2);
      if (before !== undefined) undo[id] = { ...undo[id], [name]: before };
    }
  }
  return undo;
}
