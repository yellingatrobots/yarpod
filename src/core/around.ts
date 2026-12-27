/** Cutting around a segment: the segments a cut takes along, so that none is left inside it. */
import { cutAudioInside } from "./parse.ts";
import { segmentAt } from "./segment-cut.ts";
import { contains, FRAME_RATE, lengthOf, overlaps, type Frame, type Range } from "./time.ts";
import type { CutDecision, Decision, HostId, SegmentDecision } from "./types.ts";

/** A segment nearer to a cut than this is meant to be at it: what plays between them is a flash. */
export const SNAP_FRAMES: Frame = FRAME_RATE / 2;

const near = (at: Frame, edge: Frame): boolean => Math.abs(at - edge) <= SNAP_FRAMES;

/** Where a segment put at `at` starts: at the Start of the cut that covers it, when one does. */
export function outOfCuts(decisions: readonly Decision[], at: Frame): Frame {
  const cuts = decisions.filter((decision) => decision.kind === "cut");
  let free = at;
  // Cuts that touch are one: each turn passes one for good.
  for (let turn = 0; turn < cuts.length; turn += 1) {
    const cut = cuts.find(({ range }) => contains(range, free));
    if (cut === undefined) return free;
    free = cut.range.end;
  }
  return free;
}

/**
 * The segments that move with a cut, where they are to be: exactly at its
 * Start, the first frame that plays again, so that nothing plays between the
 * cut and the segment. Those are the ones the cut covers, the ones beside
 * either edge, and the ones at the Start it had, `before`. Where another cut
 * or segment is in the way it is the next frame that is free, and where the
 * show ends there, the last one before the cut.
 *
 * A segment that removes frames itself is at a cut already, its own: it goes
 * only when the cut covers it. It then removes nothing more: the cut does.
 * One whose removed frames the cut reaches into stays, and stops the show
 * where the cut starts it again.
 */
export function segmentsAround(
  decisions: readonly Decision[],
  cut: CutDecision,
  before: Range | null,
): SegmentDecision[] {
  const show = decisions.find((decision) => decision.kind === "show");
  if (show === undefined || !contains(show.range, cut.range.start)) return [];
  const segments = decisions.filter((decision) => decision.kind === "segment");
  const others = decisions.flatMap((decision) =>
    decision.kind === "cut" && decision.id !== cut.id ? [decision.range] : [],
  );
  const goes = ({ stop, at }: SegmentDecision): boolean =>
    contains(cut.range, at) ||
    // One at the Start of another cut belongs there, and one that removes frames at its own.
    (stop === at &&
      !others.some(({ end }) => end === at) &&
      (near(at, cut.range.start) ||
        near(at, cut.range.end) ||
        (before !== null && at >= before.end && near(at, before.end))));
  const removedBy = ({ stop, at }: SegmentDecision): Range => ({ start: stop, end: at });
  const moving = segments
    .filter((each) => goes(each) || overlaps(cut.range, removedBy(each)))
    .toSorted((a, b) => a.at - b.at);
  const staying = segments.filter((each) => !goes(each));
  // What a segment that stays removes is no place for another one.
  const cuts = [cut.range, ...others, ...staying.map(removedBy)];
  const taken = new Set(staying.map(({ at }) => at));
  const placed: Decision[] = [
    ...decisions.filter(({ kind, id }) => kind !== "segment" && id !== cut.id),
    cut,
    ...staying,
  ];
  /** The first free frame from `from` on, one way; null when the show ends first. */
  function free(from: Frame, step: 1 | -1): Frame | null {
    let at = from;
    // Each turn passes a cut or a segment for good.
    for (let turn = 0; turn <= cuts.length + taken.size; turn += 1) {
      if (!contains(show!.range, at)) return null;
      const inside = cuts.find((range) => contains(range, at));
      if (inside !== undefined) at = step === 1 ? inside.end : inside.start - 1;
      else if (taken.has(at)) at += step;
      else return at;
    }
    return null;
  }
  return moving.flatMap((segment) => {
    const at = goes(segment)
      ? (free(cut.range.end, 1) ?? free(cut.range.start - 1, -1))
      : segment.at;
    if (at === null) return [];
    taken.add(at);
    const next = segmentAt(placed, segment, at);
    if (goes(segment)) placed.push(next);
    return next.at === segment.at && next.stop === segment.stop ? [] : [next];
  });
}

/**
 * A cut that starts in what a segment removes, or where that segment is, takes those
 * frames over: it starts at the segment's Stop, so that none of them comes back when the
 * segment goes to the cut's Start.
 */
function overSegment(decisions: readonly Decision[], cut: CutDecision): CutDecision {
  const { start, end } = cut.range;
  const segment = decisions.find(
    (decision) => decision.kind === "segment" && decision.stop < start && start <= decision.at,
  );
  if (segment?.kind !== "segment") return cut;
  return { ...cut, range: { start: segment.stop, end } };
}

/**
 * A cut and the cuts it overlaps as one, under its own id, and the ids of
 * those that are part of it now. What was set at an edge stays with the edge:
 * the cover and each host's audio before the join are those of the cut that
 * starts first, those after it of the cut that ends last. Cuts that only
 * touch stay apart. A cut that starts in what a segment removes starts at
 * that segment's Stop instead.
 */
export function joinedCut(
  decisions: readonly Decision[],
  asked: CutDecision,
): { readonly cut: CutDecision; readonly gone: readonly string[] } {
  const cut = overSegment(decisions, asked);
  const over = decisions.filter(
    (decision): decision is CutDecision =>
      decision.kind === "cut" && decision.id !== cut.id && overlaps(decision.range, cut.range),
  );
  if (over.length === 0) return { cut, gone: [] };
  const all = [cut, ...over];
  const first = all.reduce((one, each) => (each.range.start < one.range.start ? each : one));
  const last = all.reduce((one, each) => (each.range.end > one.range.end ? each : one));
  const range = { start: first.range.start, end: last.range.end };
  const audioOf = (host: HostId) => {
    const { in: stop } = first.audio[host];
    // A host's audio does not start again before it stops.
    return cutAudioInside({ in: stop, out: Math.max(stop, last.audio[host].out) }, lengthOf(range));
  };
  const offset = first.cover?.offset ?? last.cover?.offset;
  const cover =
    first.cover === null || last.cover === null
      ? null
      : {
          before: first.cover.before,
          after: last.cover.after,
          ...(offset === undefined ? {} : { offset }),
        };
  const audio = { josh: audioOf("josh"), ian: audioOf("ian") };
  return { cut: { ...cut, range, cover, audio }, gone: over.map(({ id }) => id) };
}
