/**
 * What was generated for an episode, as projections of its event log (ADR
 * 0006): every set of stills with the prompt that made it, and every video.
 * Nothing that was asked for is ever dropped: a set that failed or was
 * interrupted is there with what its agents made before that.
 *
 * Paths are as the events hold them: from the folder the log is in, or
 * absolute for a file elsewhere and in events from before 2026-12-23.
 */
import { videoSecondsOf, type VideoSeconds } from "./rules.ts";
import { EventError, replayEvents, type StoredEvent } from "./events.ts";
import type { Media } from "./types.ts";

/** What a set of stills is for: a slot's decision, or the episode's cover or thumbnail. */
export type StillsTarget = { readonly slot: string } | { readonly art: "cover" | "thumbnail" };

/** How one alternate ended. */
export type StillCandidate =
  | { readonly file: string; readonly reply: string }
  /** The model's words. */
  | { readonly refused: string }
  | { readonly failed: string };

/** `waiting` until its turn comes; `interrupted` when the server stopped before it ended. */
export type WorkState = "waiting" | "running" | "done" | "failed" | "interrupted";

export interface StillsSet {
  readonly for: StillsTarget;
  readonly job: string;
  readonly state: WorkState;
  /** The owner's prompt, as the set was asked for. */
  readonly prompt: string;
  /** The whole text the image model was handed. */
  readonly sent: string;
  /** What each alternate was told besides, by its place: "" is the prompt as written. Empty in older events. */
  readonly directions: readonly string[];
  /** The pictures of characters the model was given. Empty in older events. */
  readonly references: readonly string[];
  /** When the set was asked for. Of a set from before 2026-12-23: when it ended. */
  readonly time: string;
  /** One for each alternate, in order. Null while that alternate has not ended. */
  readonly candidates: readonly (StillCandidate | null)[];
  /** Why the set as a whole failed, when it did. */
  readonly error?: string;
  /** The line of the event that asked for it: its slot is followed from there. */
  readonly line: number;
  /** Where its pictures go, as `<dir>/<name>_<n>.<ext>`. Null in older events. */
  readonly files: { readonly dir: string; readonly name: string } | null;
}

/** How a video ended: in its slot, refused in the model's words, or failed. */
export type VideoOutcome =
  | { readonly file: string; readonly credits: number | null }
  | { readonly refused: string }
  | { readonly failed: string };

export interface VideoWork {
  readonly job: string;
  readonly slot: string;
  readonly model: string;
  readonly seconds: VideoSeconds;
  readonly still: string;
  readonly prompt: string;
  /** The stem of its files. */
  readonly name: string;
  readonly time: string;
  /** The line of the event that asked for it: its slot is followed from there. */
  readonly line: number;
  /** Whether it was about to be sent: before that nothing was, after it something may have been. */
  readonly sending: boolean;
  /** The job Comfy took it as, once it did: what a restart picks it up by. */
  readonly submitted: { readonly comfyJob: string; readonly credits: number } | null;
  /** The video as it came from the model. */
  readonly made: string | null;
  /** The video as filed in the library. */
  readonly filed: string | null;
  /** Why the last run could not go on with it, when it can still be gone on with. */
  readonly stalled: string | null;
  /** Null while it has not ended. */
  readonly outcome: VideoOutcome | null;
}

type Fields = StoredEvent["fields"];

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string") throw new EventError(`its ${name} is not text`);
  return value;
}

function countOf(fields: Fields, name: string, min: number): number {
  const value = fields[name];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) {
    throw new EventError(`its ${name} is not a whole number from ${min}`);
  }
  return value;
}

function creditsOf(fields: Fields): number {
  const { credits } = fields;
  if (typeof credits !== "number" || !Number.isFinite(credits) || credits < 0) {
    throw new EventError("its credits are not an amount");
  }
  return credits;
}

function targetOf(value: unknown): StillsTarget {
  if (isRecord(value)) {
    if (typeof value.slot === "string") return { slot: value.slot };
    if (value.art === "cover" || value.art === "thumbnail") return { art: value.art };
  }
  throw new EventError("it is for neither a slot nor the art");
}

function candidateOf(value: unknown): StillCandidate {
  if (isRecord(value)) {
    if (typeof value.file === "string" && typeof value.reply === "string") {
      return { file: value.file, reply: value.reply };
    }
    if (typeof value.refused === "string") return { refused: value.refused };
    if (typeof value.failed === "string") return { failed: value.failed };
  }
  throw new EventError("a candidate is of no known kind");
}

/** The work an event is about. One that is not there, or has ended, takes no more events. */
function openWork<Work extends { readonly job: string }>(
  works: ReadonlyMap<string, Work>,
  fields: Fields,
  ended: (work: Work) => boolean,
): Work {
  const job = textOf(fields, "job");
  const work = works.get(job);
  if (work === undefined) throw new EventError(`${job} was not asked for`);
  if (ended(work)) throw new EventError(`${job} has already ended`);
  return work;
}

export function stillsEnded({ state }: Pick<StillsSet, "state">): boolean {
  return state === "done" || state === "failed" || state === "interrupted";
}

/** A list of texts that older events do not have. */
function textsOf(fields: Fields, name: string): string[] {
  const value = fields[name];
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new EventError(`its ${name} are not a list`);
  return value.map((text: unknown) => {
    if (typeof text !== "string") throw new EventError(`one of its ${name} is not text`);
    return text;
  });
}

/** A set's candidates with one more ended. */
function settled(set: StillsSet, fields: Fields, candidate: StillCandidate): StillsSet {
  const index = countOf(fields, "index", 0);
  if (index >= set.candidates.length) throw new EventError(`${set.job} has no alternate ${index}`);
  if (set.candidates[index] !== null) throw new EventError(`alternate ${index} has already ended`);
  return { ...set, candidates: set.candidates.with(index, candidate) };
}

/**
 * A `stills` event from before 2026-12-23: the whole set in one event,
 * written when it ended. Job names were then used again by each run of the
 * server, so one that is taken gets its line's number.
 */
function wholeSet({ fields, line }: StoredEvent, taken: (job: string) => boolean): StillsSet {
  const named = textOf(fields, "job");
  const base = {
    for: targetOf(fields.for),
    job: taken(named) ? `${named}@${line}` : named,
    prompt: textOf(fields, "prompt"),
    sent: textOf(fields, "sent"),
    directions: [],
    references: [],
    time: textOf(fields, "time"),
    files: null,
    line,
  };
  if (typeof fields.error === "string") {
    return { ...base, state: "failed", candidates: [], error: fields.error };
  }
  if (!Array.isArray(fields.candidates)) throw new EventError("its candidates are not a list");
  return { ...base, state: "done", candidates: fields.candidates.map(candidateOf) };
}

/** Every set of stills ever asked for, oldest first. */
export function projectStills(events: readonly StoredEvent[]): StillsSet[] {
  const sets = new Map<string, StillsSet>();
  const open = (fields: Fields) => openWork(sets, fields, stillsEnded);
  replayEvents(events, (event) => {
    const { type, fields } = event;
    let set: StillsSet;
    switch (type) {
      case "stills":
        set = wholeSet(event, (job) => sets.has(job));
        break;
      case "stills-requested": {
        const job = textOf(fields, "job");
        if (sets.has(job)) throw new EventError(`${job} was already asked for`);
        set = {
          for: targetOf(fields.for),
          job,
          state: "waiting",
          prompt: textOf(fields, "prompt"),
          sent: textOf(fields, "sent"),
          directions: textsOf(fields, "directions"),
          references: textsOf(fields, "references"),
          time: textOf(fields, "time"),
          candidates: Array.from({ length: countOf(fields, "count", 1) }, () => null),
          files: { dir: textOf(fields, "dir"), name: textOf(fields, "name") },
          line: event.line,
        };
        break;
      }
      case "stills-started":
        set = { ...open(fields), state: "running" };
        break;
      case "still-made": {
        const made = { file: textOf(fields, "file"), reply: textOf(fields, "reply") };
        set = settled(open(fields), fields, made);
        break;
      }
      case "still-refused":
        set = settled(open(fields), fields, { refused: textOf(fields, "words") });
        break;
      case "still-failed":
        set = settled(open(fields), fields, { failed: textOf(fields, "error") });
        break;
      case "stills-ended":
        set =
          fields.error === undefined
            ? { ...open(fields), state: "done" }
            : { ...open(fields), state: "failed", error: textOf(fields, "error") };
        break;
      case "stills-interrupted":
        set = { ...open(fields), state: "interrupted" };
        break;
      default:
        return;
    }
    sets.set(set.job, set);
  });
  return [...sets.values()];
}

function outcomeOf(value: unknown): VideoOutcome {
  if (isRecord(value)) {
    if (typeof value.file === "string") {
      return { file: value.file, credits: value.credits === null ? null : creditsOf(value) };
    }
    if (typeof value.refused === "string") return { refused: value.refused };
    if (typeof value.failed === "string") return { failed: value.failed };
  }
  throw new EventError("its outcome is of no known kind");
}

/** What `video-requested`, and the `video` event of before 2026-12-23, both say. */
function askedVideo(event: StoredEvent, job: string, name: string): VideoWork {
  const { fields, line } = event;
  const seconds = secondsIn(fields);
  return {
    job,
    slot: textOf(fields, "slot"),
    model: textOf(fields, "model"),
    seconds,
    still: textOf(fields, "still"),
    prompt: textOf(fields, "prompt"),
    name,
    time: textOf(fields, "time"),
    line,
    sending: false,
    submitted: null,
    made: null,
    filed: null,
    stalled: null,
    outcome: null,
  };
}

/** Every video ever asked for a slot, oldest first. */
export function projectVideos(events: readonly StoredEvent[]): VideoWork[] {
  const videos = new Map<string, VideoWork>();
  const open = (fields: Fields) => openWork(videos, fields, ({ outcome }) => outcome !== null);
  replayEvents(events, (event) => {
    const { type, fields, line } = event;
    let video: VideoWork;
    switch (type) {
      case "video": {
        const named = textOf(fields, "job");
        const job = videos.has(named) ? `${named}@${line}` : named;
        video = { ...askedVideo(event, job, ""), outcome: outcomeOf(fields.outcome) };
        break;
      }
      case "video-requested": {
        const job = textOf(fields, "job");
        if (videos.has(job)) throw new EventError(`${job} was already asked for`);
        video = askedVideo(event, job, textOf(fields, "name"));
        break;
      }
      case "video-submitting":
        video = { ...open(fields), sending: true };
        break;
      case "video-submitted": {
        const work = open(fields);
        if (work.submitted !== null) throw new EventError(`${work.job} was already submitted`);
        const comfyJob = textOf(fields, "comfyJob");
        video = { ...work, stalled: null, submitted: { comfyJob, credits: creditsOf(fields) } };
        break;
      }
      case "video-made":
        video = { ...open(fields), stalled: null, made: textOf(fields, "file") };
        break;
      case "video-filed":
        video = { ...open(fields), stalled: null, filed: textOf(fields, "file") };
        break;
      case "video-stalled":
        video = { ...open(fields), stalled: textOf(fields, "error") };
        break;
      case "video-ended":
        video = { ...open(fields), outcome: outcomeOf(fields.outcome) };
        break;
      default:
        return;
    }
    videos.set(video.job, video);
  });
  return [...videos.values()];
}

function secondsIn({ seconds }: Fields): VideoSeconds {
  const known = videoSecondsOf(seconds);
  if (known === undefined) throw new EventError("its seconds are no length a video is made in");
  return known;
}

/** How one model of a bake-off ended, `seconds` after the bake-off was asked for. */
export type BakeoffResult = { readonly model: string; readonly seconds: number } & (
  { readonly media: Media } | { readonly refused: string } | { readonly failed: string }
);

export interface BakeoffEntry {
  readonly model: string;
  /** As a video's. */
  readonly sending: boolean;
  readonly submitted: VideoWork["submitted"];
  readonly made: string | null;
  readonly stalled: string | null;
  /** Null while this model has not ended. */
  readonly result: BakeoffResult | null;
}

export interface BakeoffWork {
  readonly job: string;
  /** Null in events from before 2026-12-23, which do not say. */
  readonly slot: string | null;
  readonly still: string;
  readonly prompt: string;
  readonly seconds: VideoSeconds;
  readonly time: string;
  readonly line: number;
  readonly state: "running" | "done" | "failed";
  readonly error?: string;
  /** One for each model, in the order they were asked for. */
  readonly entries: readonly BakeoffEntry[];
}

function resultOf(value: unknown): BakeoffResult {
  if (isRecord(value) && typeof value.model === "string" && typeof value.seconds === "number") {
    const { model, seconds } = value;
    if (typeof value.refused === "string") return { model, seconds, refused: value.refused };
    if (typeof value.failed === "string") return { model, seconds, failed: value.failed };
    if (isRecord(value.media) && typeof value.media.path === "string") {
      // As the server measured it: nothing else writes one.
      return { model, seconds, media: value.media as unknown as Media };
    }
  }
  throw new EventError("a result is of no known kind");
}

function askedBakeoff({ fields, line }: StoredEvent, job: string): BakeoffWork {
  const { models } = fields;
  const seconds = secondsIn(fields);
  if (!Array.isArray(models)) throw new EventError("its models are not a list");
  return {
    job,
    slot: typeof fields.slot === "string" ? fields.slot : null,
    still: textOf(fields, "still"),
    prompt: textOf(fields, "prompt"),
    seconds,
    time: textOf(fields, "time"),
    line,
    state: "running",
    entries: models.map((model: unknown) => {
      if (typeof model !== "string") throw new EventError("a model is not text");
      return { model, sending: false, submitted: null, made: null, stalled: null, result: null };
    }),
  };
}

/** Every bake-off there ever was, oldest first. */
export function projectBakeoffs(events: readonly StoredEvent[]): BakeoffWork[] {
  const works = new Map<string, BakeoffWork>();
  function step(fields: Fields, change: (entry: BakeoffEntry) => BakeoffEntry): BakeoffWork {
    const work = openWork(works, fields, ({ state }) => state !== "running");
    const model = textOf(fields, "model");
    const entry = work.entries.find((each) => each.model === model);
    if (entry === undefined) throw new EventError(`${work.job} has no model ${model}`);
    if (entry.result !== null) throw new EventError(`${model} has already ended`);
    return { ...work, entries: work.entries.map((each) => (each === entry ? change(each) : each)) };
  }
  replayEvents(events, (event) => {
    const { type, fields, line } = event;
    let work: BakeoffWork;
    switch (type) {
      case "bakeoff": {
        const named = textOf(fields, "job");
        work = askedBakeoff(event, works.has(named) ? `${named}@${line}` : named);
        if (typeof fields.error === "string") {
          work = { ...work, state: "failed", error: fields.error };
        } else {
          if (!Array.isArray(fields.results)) throw new EventError("its results are not a list");
          const results = fields.results.map(resultOf);
          const entries = work.entries.map((entry) => ({
            ...entry,
            result: results.find(({ model }) => model === entry.model) ?? null,
          }));
          work = { ...work, state: "done", entries };
        }
        break;
      }
      case "bakeoff-requested": {
        const job = textOf(fields, "job");
        if (works.has(job)) throw new EventError(`${job} was already asked for`);
        work = askedBakeoff(event, job);
        break;
      }
      case "bakeoff-submitting":
        work = step(fields, (entry) => ({ ...entry, sending: true }));
        break;
      case "bakeoff-submitted": {
        const submitted = { comfyJob: textOf(fields, "comfyJob"), credits: creditsOf(fields) };
        work = step(fields, (entry) => ({ ...entry, stalled: null, submitted }));
        break;
      }
      case "bakeoff-made": {
        const made = textOf(fields, "file");
        work = step(fields, (entry) => ({ ...entry, stalled: null, made }));
        break;
      }
      case "bakeoff-stalled": {
        const stalled = textOf(fields, "error");
        work = step(fields, (entry) => ({ ...entry, stalled }));
        break;
      }
      case "bakeoff-result": {
        const result = resultOf(fields.result);
        work = step({ ...fields, model: result.model }, (entry) => ({
          ...entry,
          stalled: null,
          result,
        }));
        break;
      }
      case "bakeoff-ended": {
        const open = openWork(works, fields, ({ state }) => state !== "running");
        work =
          fields.error === undefined
            ? { ...open, state: "done" }
            : { ...open, state: "failed", error: textOf(fields, "error") };
        break;
      }
      default:
        return;
    }
    works.set(work.job, work);
  });
  return [...works.values()];
}

/** Where the contents of each slot went, for each proposal that was applied. */
function carriedOf({ type, fields }: StoredEvent): ReadonlyMap<string, string> | null {
  if (type !== "change" || !isRecord(fields.carried)) return null;
  return new Map(
    Object.entries(fields.carried).filter(
      (move): move is [string, string] => typeof move[1] === "string",
    ),
  );
}

/** The names a slot's contents have had since a line of the log, the one they have now last. */
export function slotNames(events: readonly StoredEvent[], slot: string, line: number): string[] {
  const names = [slot];
  for (const event of events) {
    const next = event.line > line ? carriedOf(event)?.get(names.at(-1)!) : undefined;
    if (next !== undefined) names.push(next);
  }
  return names;
}

/**
 * The slot that holds now what an unused slot held at a line of the log; null
 * when a proposal applied since did not carry it, whatever has its name now.
 */
export function slotCarried(
  events: readonly StoredEvent[],
  slot: string,
  line: number,
): string | null {
  let now: string | null = slot;
  for (const event of events) {
    const carried = event.line > line ? carriedOf(event) : null;
    if (carried !== null && now !== null) now = carried.get(now) ?? null;
  }
  return now;
}

/**
 * The slot that holds now what a slot held at a line of the log. When a
 * proposal is applied a slot's contents can go to a decision with another id:
 * the stills and videos that were made for it go along. An id can be used
 * again by a later proposal, so only what was applied after the line counts.
 */
export function slotNow(events: readonly StoredEvent[]): (slot: string, line: number) => string {
  const moves = events.flatMap((event) => {
    const carried = carriedOf(event);
    return carried === null ? [] : [{ line: event.line, carried }];
  });
  return (slot, line) =>
    moves.reduce((now, move) => (move.line > line ? (move.carried.get(now) ?? now) : now), slot);
}

/** An entry of the credit ledger, as its events and the older `ledger.jsonl` have it. */
export type CreditEntry =
  | { readonly op: "reserve"; readonly id: string; readonly credits: number }
  | { readonly op: "release"; readonly id: string; readonly reason: string };

function creditEntryOf(value: unknown): CreditEntry {
  if (isRecord(value) && typeof value.id === "string") {
    const { id } = value;
    if (value.op === "release") return { op: "release", id, reason: textOf(value, "reason") };
    if (value.op === "reserve") return { op: "reserve", id, credits: creditsOf(value) };
  }
  throw new EventError("a credit entry is of no known kind");
}

/** What was reserved and released, in order, for the ledger to be made from. */
export function projectCredits(events: readonly StoredEvent[]): CreditEntry[] {
  const entries: CreditEntry[] = [];
  replayEvents(events, ({ type, fields }) => {
    if (type === "credits-imported") {
      if (!Array.isArray(fields.entries)) throw new EventError("its entries are not a list");
      entries.push(...fields.entries.map(creditEntryOf));
    } else if (type === "credits-reserved") {
      entries.push(creditEntryOf({ ...fields, op: "reserve" }));
    } else if (type === "credits-released") {
      entries.push(creditEntryOf({ ...fields, op: "release" }));
    }
  });
  return entries;
}

/** The library's copy of a still that was filed, from the events; null when it was not. */
export function filedStill(events: readonly StoredEvent[], stills: ReadonlySet<string>) {
  const event = events.findLast(
    ({ type, fields }) =>
      type === "still-filed" &&
      typeof fields.file === "string" &&
      typeof fields.still === "string" &&
      stills.has(fields.still),
  );
  return event === undefined ? null : String(event.fields.file);
}

/** The path of a slot's video, or of its recording, or null, each time that events say what is in it. */
function pathsIn(
  events: readonly StoredEvent[],
  slot: string,
  pathOf: (contents: Fields) => unknown,
): (string | null)[] {
  return events.flatMap(({ type, fields }) => {
    const { decisions, ops } = fields;
    const said: unknown[] =
      type === "episode-started" && Array.isArray(decisions)
        ? decisions
        : type === "change" && Array.isArray(ops)
          ? ops.map((op: unknown) => (isRecord(op) && op.op === "put" ? op.decision : null))
          : [];
    return said.flatMap((decision) => {
      if (!isRecord(decision) || decision.id !== slot || !isRecord(decision.slot)) return [];
      const path = pathOf(decision.slot);
      return [typeof path === "string" ? path : null];
    });
  });
}

const videoPathsIn = (events: readonly StoredEvent[], slot: string) =>
  pathsIn(events, slot, ({ video }) => (isRecord(video) ? video.path : null));

const recordingsIn = (events: readonly StoredEvent[], slot: string) =>
  pathsIn(events, slot, ({ voiceOver }) =>
    isRecord(voiceOver) && isRecord(voiceOver.recorded) ? voiceOver.recorded.path : null,
  );

/**
 * Whether a slot, followed through the proposals, got another recording or
 * lost the one it had since a line of the log. A trim of it is neither.
 */
export function recordingChanged(
  events: readonly StoredEvent[],
  asked: string,
  line: number,
): boolean {
  const before = events.filter((event) => event.line < line);
  const held = recordingsIn(before, asked).at(-1) ?? null;
  let slot = asked;
  return events.slice(before.length).some((event) => {
    slot = carriedOf(event)?.get(slot) ?? slot;
    return recordingsIn([event], slot).some((path) => path !== held);
  });
}

/**
 * Why a recording's In and Out are not at its speech, by the recording's
 * path: how its latest trim to speech went. A recording is in here when the
 * change that placed it says that podio gave no speech for it, and is out of
 * it again when a later change set its In and Out from its speech.
 */
export function projectUntrimmed(events: readonly StoredEvent[]): Record<string, string> {
  const why = new Map<string, string>();
  for (const { type, fields } of events) {
    const { ops, trimmed, untrimmed } = fields;
    if (type !== "change" || !Array.isArray(ops)) continue;
    if (typeof untrimmed !== "string" && !isRecord(trimmed)) continue;
    for (const op of ops) {
      const slot = isRecord(op) && op.op === "put" && isRecord(op.decision) && op.decision.slot;
      const recorded = isRecord(slot) && isRecord(slot.voiceOver) && slot.voiceOver.recorded;
      if (!isRecord(recorded) || typeof recorded.path !== "string") continue;
      if (typeof untrimmed === "string") why.set(recorded.path, untrimmed);
      else why.delete(recorded.path);
    }
  }
  return Object.fromEntries(why);
}

/**
 * Whether a video may go into its slot, now that the slot holds `present` (a
 * path, or null). It may not when a change of its own already put it there,
 * whatever the owner did since; nor when what is there came after it was asked
 * for: a video the owner chose, or one that was asked for later. The slot is
 * followed through the proposals that were applied since.
 */
export function placeOf(
  events: readonly StoredEvent[],
  job: string,
  present: string | null,
): "free" | "placed" | "taken" {
  const askedAt = (one: unknown) =>
    events.findIndex(({ type, fields }) => type === "video-requested" && fields.job === one);
  const asked = askedAt(job);
  if (asked === -1) return "free";
  if (events.some(({ type, fields }) => type === "change" && fields.job === job)) return "placed";
  let slot = textOf(events[asked]!.fields, "slot");
  let path = videoPathsIn(events.slice(0, asked), slot).at(-1) ?? null;
  /** The last change of the slot's video since it was asked for, and the job that made it. */
  let last: { readonly job: unknown } | null = null;
  for (const event of events.slice(asked)) {
    slot = carriedOf(event)?.get(slot) ?? slot;
    for (const found of videoPathsIn([event], slot)) {
      // A change of the prompt beside it is not one of the video.
      if (found !== path) last = { job: event.fields.job };
      path = found;
    }
  }
  if (present === null || last === null) return "free";
  return last.job !== undefined && askedAt(last.job) < asked ? "free" : "taken";
}
