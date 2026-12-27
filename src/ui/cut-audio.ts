import { assert } from "../core/assert.ts";
import { segmentCut, segmentCuts } from "../core/derive.ts";
import { segmentLimits, type Limit } from "../core/segment-cut.ts";
import { contains, lengthOf, type Range } from "../core/time.ts";
import type { CutAudio, CutDecision, Decision, HostId, SegmentDecision } from "../core/types.ts";
import type { State } from "./timeline.ts";

export type Join = CutDecision | SegmentDecision;

/** A segment without a video or a removal is just a mark. */
export function trimOf(d: Decision): Join | undefined {
  if (d.kind === "cut" || (d.kind === "segment" && (d.slot.video || d.stop < d.at))) return d;
}

export function asCut(join: Join) {
  return join.kind === "segment" ? segmentCut(join) : join;
}

/** The core computes the room on both sides from the whole set, including the draft. */
export function limitsFor(state: State, segment: SegmentDecision) {
  const decisions = state.decisions.map((d) => (d.id === segment.id ? segment : d));
  return segmentLimits(state.episode, decisions, segment);
}

/** A touching cut's inside edge has no sound of its own. */
type Limits = Record<keyof CutAudio, Limit | null>;

function neighbors(state: State, cut: CutDecision, section: Range) {
  const decisions = state.decisions.map((d) => (d.id === cut.id ? cut : d));
  const cuts = [...decisions.filter((d) => d.kind === "cut"), ...segmentCuts(decisions)]
    .filter((d) => d.id !== cut.id && contains(section, d.range.start))
    .toSorted((a, b) => a.range.start - b.range.start);
  let first = cut,
    last = cut;
  for (const other of cuts.toReversed()) if (other.range.end === first.range.start) first = other;
  for (const other of cuts) if (other.range.start === last.range.end) last = other;
  return {
    first,
    last,
    previous: cuts.findLast((d) => d.range.end < first.range.start),
    next: cuts.find((d) => d.range.start > last.range.end),
  };
}

/** A move can change the picture before the server has rendered its stretches. */
function stretches(state: State, cut: CutDecision) {
  const section = state.decisions.find(
    (d) => (d.kind === "show" || d.kind === "coldOpen") && contains(d.range, cut.range.start),
  );
  if (!section || !("range" in section)) return;
  const { first, last, previous, next } = neighbors(state, cut, section.range);
  const start = first.range.start,
    end = last.range.end;
  const videos = new Map(
    state.decisions.flatMap((d) =>
      d.kind === "segment" && d.slot.video ? [[d.at, d.slot.video.frames]] : [],
    ),
  );
  const stops = [...videos.keys(), ...state.episode.parts.map((part) => part.offset)];
  let left = previous?.range.end ?? section.range.start;
  let right = next?.range.start ?? section.range.end;
  for (const at of stops) {
    if (at < start) left = Math.max(left, at);
    if (at > end) right = Math.min(right, at);
  }
  return {
    first,
    last,
    before: start - left,
    after: right - end,
    previous: previous?.range.end === left ? previous : undefined,
    next: next?.range.start === right ? next : undefined,
    // The frames of the bumper that plays at the join: audio that crosses it is heard over it.
    video: section.kind === "show" ? videos.get(end) : undefined,
  };
}

/** A microphone block in the adjacent stretch gives its exact remaining reach.
 * Audio that crosses the join comes from inside the cut, not from either stretch. */
function reach(state: State, host: HostId, span: NonNullable<ReturnType<typeof stretches>>) {
  const start = span.first.range.start,
    end = span.last.range.end;
  let left: number | undefined, right: number | undefined;
  for (const { source, out } of state.timeline.sounds) {
    if (source.kind !== "host" || source.host !== host) continue;
    const part = state.episode.parts.find((p) => p.id === source.part);
    assert(part, "host audio belongs to a part");
    const from = part.offset + source.start;
    const to = from + lengthOf(out);
    if (start - span.before <= from && to <= start) left = start - from;
    if (end <= from && to <= end + span.after) right = to - end;
  }
  return { left, right };
}

export function audioLimits(state: State, cut: Join) {
  if (cut.kind === "segment") return limitsFor(state, cut).audio;
  const span = stretches(state, cut);
  const saved = state.decisions.find((d) => d.id === cut.id);
  const onTimeline =
    saved?.kind === "cut" &&
    saved.range.start === cut.range.start &&
    saved.range.end === cut.range.end;
  function limits(host: HostId): Limits {
    if (!span) return { in: null, out: null };
    const { before, after, first, last, previous, next, video } = span;
    // Don't move into another cut's silence. If a picture edit has already
    // made the offsets meet, keep the share derive gives each existing edge.
    const late = Math.max(0, previous?.audio[host].out ?? 0);
    const early = Math.max(0, -(next?.audio[host].in ?? 0));
    const heard = onTimeline ? reach(state, host, span) : { left: undefined, right: undefined };
    const left =
      heard.left ??
      Math.max(0, before - late, Math.min(-first.audio[host].in, Math.ceil(before / 2)));
    const right =
      heard.right ??
      Math.max(0, after - early, Math.min(last.audio[host].out, Math.floor(after / 2)));
    const run = last === cut ? right : Math.min(right, Math.max(0, last.audio[host].out));
    const lead = first === cut ? left : Math.min(left, Math.max(0, -first.audio[host].in));
    // Over a bumper the two share its length as derive shares it: see `removedSounds` there.
    const half = Math.floor((video ?? 0) / 2);
    const over = {
      run: Math.max(half, (video ?? 0) - Math.max(0, -last.audio[host].out)),
      lead: (video ?? 0) - Math.min(half, Math.max(0, first.audio[host].in)),
    };
    return {
      in: first === cut ? { min: -left, max: video ? over.run : run } : null,
      out: last === cut ? { min: video ? -over.lead : -lead, max: right } : null,
    };
  }
  return { josh: limits("josh"), ian: limits("ian") };
}

export function within(value: number, limit: Limit) {
  const bounded = Math.max(limit.min, Math.min(limit.max, value));
  return bounded === 0 ? 0 : bounded;
}

/** A cut's pair stays ordered. Over a bumper what is heard can be the other way round: he runs
 * on for longer than he can come in late, or comes in early with no room to stop early. The
 * value that is not heard there then goes along with the one that is. */
function ordered(stop: number, start: number): CutAudio {
  if (stop <= start) return { in: stop, out: start };
  return stop > 0 ? { in: stop, out: stop } : { in: start, out: start };
}

/** Touching cuts play only the outside pair, but each stored pair must stay ordered. */
export function inRoom(
  kind: Join["kind"],
  limits: Limits,
  { audio, unused }: { audio: CutAudio; unused: CutAudio },
): CutAudio {
  const stop = limits.in ? within(audio.in, limits.in) : unused.in;
  const start = limits.out ? within(audio.out, limits.out) : unused.out;
  if (kind === "segment") return { in: stop, out: start };
  if (limits.in && limits.out) return ordered(stop, start);
  return {
    in: limits.in ? stop : Math.min(stop, start),
    out: limits.out ? start : Math.max(stop, start),
  };
}

/** What the inspector shows and seeks to, not an excess stored before a nearby edit. */
export function heardTiming(state: State, cut: Join) {
  const limits = audioLimits(state, cut);
  function heard(host: HostId) {
    const bounds = limits[host];
    const audio = cut.audio[host];
    const stop = bounds.in ? within(audio.in, bounds.in) : 0;
    const start = bounds.out ? within(audio.out, bounds.out) : 0;
    return cut.kind === "cut" ? ordered(stop, start) : { in: stop, out: start };
  }
  return { range: asCut(cut).range, audio: { josh: heard("josh"), ian: heard("ian") } };
}
