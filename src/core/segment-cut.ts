/**
 * A segment as the cut it is: where its Stop and its Start can go, how far each host's
 * audio is heard there, and how it keeps what it removes when it is moved. The limits are
 * the ones `derive` shortens to (docs/design/cut-audio.md), so more than a limit is stored
 * and not heard.
 */
import { segmentCuts, shareGap } from "./derive.ts";
import { cutAudioInside } from "./parse.ts";
import { contains, lengthOf, type Frame } from "./time.ts";
import type {
  CutAudio,
  CutDecision,
  Decision,
  HostId,
  Part,
  SegmentDecision,
  ShowDecision,
} from "./types.ts";

/** The least and the most a value can be, both included. */
export interface Limit {
  readonly min: number;
  readonly max: number;
}

export interface SegmentLimits {
  /** Source clock: where its Stop can be while its Start stays. */
  readonly stop: Limit;
  /** Source clock: where its Start, `at`, can be while its Stop stays. */
  readonly at: Limit;
  /**
   * How far each host's audio is heard. Null for a value that is not the segment's to set:
   * its `in` where a cut ends at its Stop, both where a cut ends at a segment that removes
   * nothing, or where the segment removes nothing and has no video.
   */
  readonly audio: Readonly<Record<HostId, Readonly<Record<keyof CutAudio, Limit | null>>>>;
}

/** A segment with its Stop and Start here, each host's audio pulled inside what it now removes. */
export function segmentWith(segment: SegmentDecision, stop: Frame, at: Frame): SegmentDecision {
  const frames = at - stop;
  const audio = {
    josh: cutAudioInside(segment.audio.josh, frames),
    ian: cutAudioInside(segment.audio.ian, frames),
  };
  return { ...segment, stop, at, audio };
}

/**
 * The earliest frame the Stop of segment `id` can be when it is at `at`: in the show, after
 * every cut that ends before it, and after every other segment before it.
 */
function stopFloor(decisions: readonly Decision[], id: string, at: Frame): Frame {
  let floor = 0;
  for (const decision of decisions) {
    if (decision.id === id) continue;
    if (decision.kind === "show") floor = Math.max(floor, decision.range.start);
    if (decision.kind === "cut" && decision.range.end <= at) {
      floor = Math.max(floor, decision.range.end);
    }
    if (decision.kind === "segment" && decision.at < at) floor = Math.max(floor, decision.at + 1);
  }
  return Math.min(floor, at);
}

/** The last frame the Start of segment `id` can be: in the show, before the next cut and the next segment's Stop. */
function atCeiling(decisions: readonly Decision[], id: string, at: Frame): Frame {
  let ceiling = Infinity;
  for (const decision of decisions) {
    if (decision.id === id) continue;
    if (decision.kind === "show") ceiling = Math.min(ceiling, decision.range.end - 1);
    if (decision.kind === "cut" && decision.range.start > at) {
      ceiling = Math.min(ceiling, decision.range.start - 1);
    }
    if (decision.kind === "segment" && decision.at > at) {
      ceiling = Math.min(ceiling, decision.stop - 1);
    }
  }
  return Math.max(ceiling, at);
}

/**
 * A segment moved to `at` among these decisions, with what it removes: as long as it was,
 * and shorter where a cut, another segment or the start of the show is in the way. One
 * that a cut of these covers where it was removes nothing, wherever it goes: the cut does,
 * and frames beside the cut are not the segment's to remove. Whether it can stand at `at`
 * is for `parseDecisions` to say.
 */
export function segmentAt(
  decisions: readonly Decision[],
  segment: SegmentDecision,
  at: Frame,
): SegmentDecision {
  const covered = decisions.some(
    (decision) => decision.kind === "cut" && contains(decision.range, segment.at),
  );
  const removed = covered ? 0 : Math.max(segment.at - segment.stop, 0);
  const stop = Math.max(at - removed, stopFloor(decisions, segment.id, at));
  return segmentWith(segment, stop, at);
}

/** Part boundaries are all we need of the episode. The page has no takes. */
type Boundaries = { readonly parts: readonly Pick<Part, "offset">[] };

/** The stretch of the show that plays before one join and after another, and what bounds it. */
interface Room {
  /** How many frames play between the join and what is before it, or after it. */
  readonly frames: Frame;
  /** The cut on the far side of those frames, when one is: its audio takes its share of them. */
  readonly beside: CutDecision | null;
}

/** What plays before source frame `start`, back to the nearest thing that stops the show. */
function roomBefore(
  episode: Boundaries,
  show: ShowDecision,
  removed: readonly CutDecision[],
  start: Frame,
): Room {
  const beside = removed.findLast(({ range }) => range.end < start) ?? null;
  const parts = episode.parts.map((part) => part.offset).filter((offset) => offset < start);
  const edge = Math.max(show.range.start, beside?.range.end ?? 0, ...parts);
  return { frames: start - edge, beside: beside?.range.end === edge ? beside : null };
}

/** What plays from source frame `end` on, up to the nearest thing that stops the show. */
function roomAfter(
  episode: Boundaries,
  show: ShowDecision,
  removed: readonly CutDecision[],
  end: Frame,
): Room {
  const beside = removed.find(({ range }) => range.start > end) ?? null;
  const parts = episode.parts.map((part) => part.offset).filter((offset) => offset > end);
  const edge = Math.min(show.range.end, beside?.range.start ?? Infinity, ...parts);
  return { frames: edge - end, beside: beside?.range.start === edge ? beside : null };
}

/**
 * How far each value of one host's audio at a segment is heard, the other values as they
 * are. `first` is the cut the segment's join starts with: the segment itself, as a cut,
 * unless a cut ends at its Stop.
 */
function audioLimits(
  host: HostId,
  own: CutDecision,
  first: CutDecision,
  video: Frame | null,
  rooms: { readonly before: Room; readonly after: Room },
): SegmentLimits["audio"][HostId] {
  const { before, after } = rooms;
  const removed = lengthOf(own.range);
  const late = Math.max(before.beside?.audio[host].out ?? 0, 0);
  const early = Math.max(-(after.beside?.audio[host].in ?? 0), 0);
  // The most he can be silent before the join and after it: `shareGap`, asked for it all.
  const silentBefore = before.frames - Math.min(late, Math.floor(before.frames / 2));
  const silentAfter = Math.max(Math.floor(after.frames / 2), after.frames - early);
  const stops = Math.max(first.audio[host].in, 0);
  const starts = Math.max(-own.audio[host].out, 0);
  // What he runs on and comes in early with: over the video, or in his silence beside the join.
  const runsOn =
    video === null
      ? shareGap(after.frames, { after: Math.max(own.audio[host].out, 0), before: early }).after
      : Math.max(Math.floor(video / 2), video - starts);
  const comesIn =
    video === null
      ? shareGap(before.frames, { after: late, before: Math.max(-first.audio[host].in, 0) }).before
      : video - Math.min(stops, Math.floor(video / 2));
  const none = (value: number): number => (value === 0 ? 0 : value);
  return {
    in: first === own ? { min: none(-silentBefore), max: Math.min(removed, runsOn) } : null,
    out: { min: none(-Math.min(removed, comesIn)), max: silentAfter },
  };
}

/**
 * How far a segment's Stop, its Start and each host's audio can go among these decisions,
 * which hold the segment as it is. The decisions are valid for the episode.
 */
export function segmentLimits(
  episode: Boundaries,
  decisions: readonly Decision[],
  segment: SegmentDecision,
): SegmentLimits {
  const { id, stop, at } = segment;
  const place = {
    stop: { min: stopFloor(decisions, id, at), max: at },
    at: { min: stop, max: atCeiling(decisions, id, at) },
  };
  const show = decisions.find((decision) => decision.kind === "show");
  const joins = segmentCuts(decisions);
  const own = joins.find((cut) => cut.id === id);
  const unset = { in: null, out: null };
  if (show === undefined || own === undefined) {
    return { ...place, audio: { josh: unset, ian: unset } };
  }
  // The cuts of the show. One of the cold open can end where the show starts.
  const cuts = decisions.flatMap((decision) =>
    decision.kind === "cut" &&
    show.range.start <= decision.range.start &&
    decision.range.end <= show.range.end
      ? [decision]
      : [],
  );
  const removed = [...cuts, ...joins].toSorted((a, b) => a.range.start - b.range.start);
  // Cuts that touch are one join: the cuts that end where the segment stops come first in it.
  let first = own;
  for (const cut of removed.toReversed()) if (cut.range.end === first.range.start) first = cut;
  const rooms = {
    before: roomBefore(episode, show, removed, first.range.start),
    after: roomAfter(episode, show, removed, at),
  };
  const video = segment.slot.video?.frames ?? null;
  return {
    ...place,
    audio: {
      josh: audioLimits("josh", own, first, video, rooms),
      ian: audioLimits("ian", own, first, video, rooms),
    },
  };
}
