/**
 * The timeline of an episode as decided: every picture and sound the owner
 * sees comes out of here. The rules are in docs/design/decisions.md, "The
 * show's rules, as derive applies them".
 *
 * Three steps. `play` walks what plays in output order and gives every
 * stretch of the recording its place on the output clock. `layoutsOf` decides
 * the layout of every source frame. The stretches are then cut into shots
 * where the layout changes, and each gives the hosts' sounds: a host's audio
 * follows his own Stop and Start at the cuts beside it (docs/design/cut-audio.md).
 * A segment is a cut too: what it removes before it, and its video, are a join.
 *
 * A mute changes none of this: the host's sounds say in which stretches he is silent.
 *
 * No file is read past its measured length: the sounds of the opening, the
 * closing and the music's ending stop where their files do.
 */
import { assert } from "./assert.ts";
import { mutedRanges, withMutes } from "./mute.ts";
import { DecisionError, parseDecisions } from "./parse.ts";
import {
  CLOSING_FRAMES,
  CODING_OPENING_PICTURE_FRAMES,
  CODING_OPENING_SOUND_FRAMES,
  MUSIC_HEAD_START,
  MUSIC_STING_FRAMES,
  MUSIC_STING_START,
  OPENING_PICTURE_FRAMES,
  OPENING_SOUND_FRAMES,
  SHARE_FRAMES_MIN,
  SIGN_END,
  SIGN_START,
} from "./rules.ts";
import { plainShare, viewOfShare } from "./share.ts";
import { contains, intersect, lengthOf } from "./time.ts";
import type { Frame, Range } from "./time.ts";
import { HOSTS } from "./types.ts";
import type {
  ClosingDecision,
  ColdOpenDecision,
  CutDecision,
  Decision,
  Episode,
  HostId,
  Layout,
  Marker,
  Media,
  MuteDecision,
  OpeningDecision,
  Part,
  PictureDecision,
  SegmentDecision,
  ShareLayout,
  Shot,
  ShowDecision,
  Slot,
  Sound,
  SoundRole,
  Timeline,
} from "./types.ts";
import { voiceOverFile } from "./voice.ts";

/** The decisions by kind, each list in source order, so their given order cannot matter. */
interface Sorted {
  readonly show: ShowDecision;
  readonly coldOpen: ColdOpenDecision | null;
  readonly opening: OpeningDecision | null;
  readonly closing: ClosingDecision | null;
  readonly cuts: readonly CutDecision[];
  readonly segments: readonly SegmentDecision[];
  readonly pictures: readonly PictureDecision[];
  readonly mutes: readonly MuteDecision[];
  /** All that makes a join: the cuts, and the segments that are one, as cuts. */
  readonly removed: readonly CutDecision[];
}

/**
 * Consecutive source frames of one part that play one after the other: the
 * unit of host sound, and the furthest a cover leg can reach.
 */
interface Stretch {
  readonly kind: "stretch";
  /** The id of the show or cold open decision it is played for. */
  readonly container: string;
  readonly part: Part;
  /** Source clock. */
  readonly source: Range;
  /** Output clock. */
  readonly out: Range;
}

/** A stretch of the source clock with one layout, and the decision that chose it. */
interface Span {
  readonly range: Range;
  readonly layout: Layout;
  readonly decision: string | null;
  /** How far from the range its picture is taken, for one that runs on into a cut. */
  readonly shift?: number;
}

/** What `play` collects while it walks the show in output order. */
interface Walk {
  out: Frame;
  /** In output order: stretches still to be cut into shots, and finished shots. */
  readonly pieces: (Stretch | Shot)[];
  /** In output order: stretches still to give the hosts' sounds, and finished sounds. */
  readonly sounds: (Stretch | Sound)[];
  readonly markers: Marker[];
}

const TWO_UP: Layout = { kind: "twoUp" };

function isInside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** What a segment removes before it, as the cut it is: without a cover, under the segment's id. */
export function segmentCut(segment: SegmentDecision): CutDecision {
  const { id, origin, reason, stop, at, audio } = segment;
  const range = { start: stop, end: at };
  return { id, kind: "cut", origin, reason, range, cover: null, certainty: "certain", audio };
}

/**
 * The segments that are a join of their own in what plays, as cuts: each that removes
 * frames, and each whose video plays where nothing else was removed. Where a cut of the
 * show ends at a segment that removes nothing, the cut is the join, and its audio is the
 * one that is heard. A segment that removes nothing and has no video stops nothing.
 */
export function segmentCuts(decisions: readonly Decision[]): CutDecision[] {
  const show = decisions.find((decision) => decision.kind === "show");
  const ends = new Set(
    decisions.flatMap((decision) =>
      decision.kind === "cut" && show !== undefined && isInside(decision.range, show.range)
        ? [decision.range.end]
        : [],
    ),
  );
  return decisions
    .filter((decision) => decision.kind === "segment")
    .filter(({ stop, at, slot }) => stop < at || (slot.video !== null && !ends.has(at)))
    .map(segmentCut);
}

function sort(decisions: readonly Decision[]): Sorted {
  const of = <K extends Decision["kind"]>(kind: K): Extract<Decision, { kind: K }>[] =>
    decisions.filter((decision): decision is Extract<Decision, { kind: K }> => {
      return decision.kind === kind;
    });
  const show = of("show")[0];
  assert(show !== undefined, "there is a show decision");
  const cuts = of("cut").toSorted((a, b) => a.range.start - b.range.start);
  return {
    show,
    coldOpen: of("coldOpen")[0] ?? null,
    opening: of("opening")[0] ?? null,
    closing: of("closing")[0] ?? null,
    cuts,
    segments: of("segment").toSorted((a, b) => a.at - b.at),
    pictures: of("picture").toSorted((a, b) => a.range.start - b.range.start),
    mutes: of("mute").toSorted((a, b) => a.range.start - b.range.start),
    removed: [...cuts, ...segmentCuts(decisions)].toSorted((a, b) => a.range.start - b.range.start),
  };
}

function layoutsEqual(a: Layout, b: Layout): boolean {
  if (a.kind === "twoUp") return b.kind === "twoUp";
  if (a.kind === "single") return b.kind === "single" && a.host === b.host;
  if (b.kind !== "share" || a.share !== b.share) return false;
  if (a.preset !== b.preset || a.corner !== b.corner) return false;
  const [one, other] = [viewOfShare(a), viewOfShare(b)];
  return one.zoom === other.zoom && one.x === other.x && one.y === other.y;
}

function clip(media: Media, out: Range, decision: string | null): Shot {
  return { out, source: { kind: "clip", media, start: 0 }, decision };
}

/** What a sound is in the show, and the decision behind it. */
interface Billing {
  readonly role: SoundRole;
  readonly decision: string | null;
}

function fileSound(
  media: Media,
  start: Frame,
  outStart: Frame,
  frames: Frame,
  billing: Billing,
): Sound {
  return {
    out: { start: outStart, end: outStart + frames },
    source: { kind: "file", media, start },
    gainDb: 0,
    role: billing.role,
    decision: billing.decision,
  };
}

/**
 * A slot's voice-over: its In to its Out, `offset` frames after the slot's first output
 * frame. `decision` is the slot's.
 */
function voiceOverSounds(slot: Slot, outStart: Frame, decision: string): Sound[] {
  const voiceOver = slot.voiceOver;
  if (voiceOver === null) return [];
  const file = voiceOverFile(voiceOver);
  assert(voiceOver.range.end <= file.frames, `the voice-over's Out is inside ${file.path}`);
  return [
    fileSound(file, voiceOver.range.start, outStart + voiceOver.offset, lengthOf(voiceOver.range), {
      role: "voiceOver",
      decision,
    }),
  ];
}

/** Plays `source` from the hosts: one stretch for each part it touches. */
function playHosts(walk: Walk, episode: Episode, container: string, source: Range): void {
  for (const part of episode.parts) {
    const inPart = intersect(source, { start: part.offset, end: part.offset + part.frames });
    if (inPart === null) continue;
    const out = { start: walk.out, end: walk.out + lengthOf(inPart) };
    const stretch: Stretch = { kind: "stretch", container, part, source: inPart, out };
    walk.pieces.push(stretch);
    walk.sounds.push(stretch);
    walk.out = out.end;
  }
}

/** Stops the conversation for a segment's video, with its music and voice-over. */
function playVideo(walk: Walk, episode: Episode, segment: SegmentDecision, video: Media): void {
  const start = walk.out;
  const music = episode.assets.transitionMusic;
  const head = segment.slot.musicHeadFrames;
  const sting = Math.min(MUSIC_STING_FRAMES, music.frames - MUSIC_STING_START);
  assert(sting > 0, `the music reaches its sting: ${music.frames} frames`);
  walk.pieces.push(clip(video, { start, end: start + video.frames }, segment.id));
  walk.sounds.push(
    fileSound(music, MUSIC_HEAD_START, start, head, { role: "music", decision: segment.id }),
    fileSound(music, MUSIC_STING_START, start + head, sting, {
      role: "sting",
      decision: segment.id,
    }),
    ...voiceOverSounds(segment.slot, start, segment.id),
  );
  walk.out = start + video.frames;
}

/**
 * Plays the show or the cold open: its range without its cuts and without what
 * its segments remove, each segment's video where the segment is. Marks the
 * decisions it passes. A segment without a video that removes nothing is only
 * marked: the conversation plays through it unbroken.
 */
function play(
  walk: Walk,
  episode: Episode,
  container: ShowDecision | ColdOpenDecision,
  sorted: Sorted,
): void {
  const cuts = sorted.cuts.filter((cut) => isInside(cut.range, container.range));
  const segments = container.kind === "show" ? sorted.segments : [];
  const events = [
    ...cuts.map((cut) => ({ at: cut.range.start, cut, segment: null })),
    ...segments.map((segment) => ({ at: segment.stop, cut: null, segment })),
  ].toSorted((a, b) => a.at - b.at);

  let cursor = container.range.start;
  let firstPlayed: Frame | null = null;
  const playTo = (source: Frame): void => {
    assert(cursor <= source, `the walk does not go back: ${source} after ${cursor}`);
    if (cursor === source) return;
    firstPlayed ??= walk.out;
    playHosts(walk, episode, container.id, { start: cursor, end: source });
    cursor = source;
  };

  for (const { at, cut, segment } of events) {
    if (cut !== null) {
      playTo(at);
      walk.markers.push({ decision: cut.id, kind: "cut", out: walk.out });
      cursor = cut.range.end;
    }
    if (segment !== null && (segment.slot.video !== null || segment.stop < segment.at)) {
      playTo(at);
      cursor = segment.at;
      walk.markers.push({ decision: segment.id, kind: "segment", out: walk.out });
      if (segment.slot.video !== null) playVideo(walk, episode, segment, segment.slot.video);
    } else if (segment !== null) {
      assert(cursor <= at, `segment "${segment.id}" is not behind the walk at ${cursor}`);
      const out = walk.out + (at - cursor);
      walk.markers.push({ decision: segment.id, kind: "segment", out });
    }
  }
  playTo(container.range.end);
  walk.markers.push({
    decision: container.id,
    kind: container.kind,
    out: container.kind === "coldOpen" ? 0 : (firstPlayed ?? walk.out),
  });
}

/**
 * The opening: its picture, and its sound running on under what follows. The coding credits
 * end on a sign, which has the episode's name once it was given one.
 */
function playOpening(walk: Walk, episode: Episode, chosen: OpeningDecision | null): void {
  const isCoding = chosen?.credits === "coding";
  const media = isCoding ? episode.assets.codingOpening : episode.assets.opening;
  assert(media !== null, "the coding credits are chosen only where the library has them");
  const frames = isCoding ? CODING_OPENING_PICTURE_FRAMES : OPENING_PICTURE_FRAMES;
  assert(media.frames >= frames, `the opening has ${media.frames} frames`);
  const out = { start: walk.out, end: walk.out + frames };
  const soundFrames = isCoding ? CODING_OPENING_SOUND_FRAMES : OPENING_SOUND_FRAMES;
  const decision = chosen?.id ?? null;
  const title = isCoding ? chosen.title : "";
  const sign =
    title === "" ? {} : { sign: { text: title, range: { start: SIGN_START, end: SIGN_END } } };
  walk.pieces.push({ out, source: { kind: "clip", media, start: 0, ...sign }, decision });
  walk.sounds.push(
    fileSound(media, 0, out.start, Math.min(soundFrames, media.frames), {
      role: "opening",
      decision,
    }),
  );
  if (chosen !== null) {
    walk.markers.push({ decision: chosen.id, kind: "opening", out: out.start });
  }
  walk.out = out.end;
}

/**
 * The closing: the slot's video, or the stock picture, and black after either ends early;
 * the stock sound, as far as it goes.
 */
function playClosing(walk: Walk, episode: Episode, closing: ClosingDecision | null): void {
  const stock = episode.assets.closing;
  assert(stock.frames > 0, "the stock closing has a frame");
  const start = walk.out;
  const end = start + CLOSING_FRAMES;
  const decision = closing === null ? null : closing.id;
  const video = (closing === null ? null : closing.slot.video) ?? stock;
  const videoEnd = Math.min(start + video.frames, end);
  walk.pieces.push(clip(video, { start, end: videoEnd }, decision));
  if (videoEnd < end) {
    walk.pieces.push({ out: { start: videoEnd, end }, source: { kind: "black" }, decision });
  }
  const stockFrames = Math.min(CLOSING_FRAMES, stock.frames);
  walk.sounds.push(fileSound(stock, 0, start, stockFrames, { role: "closing", decision }));
  if (closing !== null) {
    walk.sounds.push(...voiceOverSounds(closing.slot, start, closing.id));
    walk.markers.push({ decision: closing.id, kind: "closing", out: start });
  }
  walk.out = end;
}

/** `spans` with `range` given this layout, whatever it had. Spans stay sorted and gapless. */
function paint(spans: readonly Span[], painted: Span): Span[] {
  const { range } = painted;
  assert(range.start < range.end, "a painted range is not empty");
  const result: Span[] = [];
  let placed = false;
  const place = (): void => {
    if (!placed) result.push(painted);
    placed = true;
  };
  for (const span of spans) {
    if (span.range.end <= range.start) {
      result.push(span);
      continue;
    }
    if (span.range.start < range.start) {
      result.push({ ...span, range: { start: span.range.start, end: range.start } });
    }
    place();
    if (range.end < span.range.end) {
      const start = Math.max(range.end, span.range.start);
      result.push({ ...span, range: { start, end: span.range.end } });
    }
  }
  assert(placed, "a painted range lies inside the episode");
  return result;
}

/**
 * `base` with every span of `top` laid over it. Both are in source order, `base` gapless
 * and the spans of `top` sharing no frame, so one pass over the two does it.
 */
function overlay(base: readonly Span[], top: readonly Span[]): Span[] {
  const result: Span[] = [];
  let index = 0;
  let placed = 0;
  let topEnd = 0;
  for (const span of base) {
    let cursor = span.range.start;
    while (index < top.length) {
      const over = top[index]!;
      if (span.range.end <= over.range.start) break;
      if (cursor < over.range.start) {
        result.push({ ...span, range: { start: cursor, end: over.range.start } });
      }
      if (span.range.start <= over.range.start) {
        assert(over.range.start < over.range.end, "a span laid over is not empty");
        assert(topEnd <= over.range.start, "the spans laid over are in order and share no frame");
        topEnd = over.range.end;
        result.push(over);
        placed += 1;
      }
      cursor = Math.min(over.range.end, span.range.end);
      // It goes on over the next span of the base.
      if (span.range.end < over.range.end) break;
      index += 1;
    }
    if (cursor < span.range.end) {
      result.push({ ...span, range: { start: cursor, end: span.range.end } });
    }
  }
  assert(placed === top.length, "every span laid over lies inside the episode");
  return result;
}

/**
 * How the frames between two cuts go to the leg after the earlier and the leg before the
 * later: each what it asks for when both fit; otherwise the earlier leg its half, rounded
 * down, or what the later one leaves when that is more, and the later leg the rest.
 */
export function shareGap(
  gap: Frame,
  asks: { readonly after: Frame; readonly before: Frame },
): { readonly after: Frame; readonly before: Frame } {
  const after = Math.min(asks.after, Math.max(Math.floor(gap / 2), gap - asks.before));
  const before = Math.min(asks.before, gap - after);
  assert(after >= 0, "the leg after a cut has a length");
  assert(before >= 0, "the leg before a cut has a length");
  assert(after + before <= gap, "the legs between two cuts share no frame");
  return { after, before };
}

/**
 * Cuts of the show, or of the cold open, with no played frame between them, a segment that
 * is a join counting as the cut it is. They are one join in what plays: the cover that
 * hides it is the first cut's before it and the last cut's after it.
 */
interface Join {
  readonly first: CutDecision;
  readonly last: CutDecision;
  /** The id of the show or cold open decision the cuts are in. */
  readonly container: string;
}

/** The joins, in source order. */
function joinsOf(sorted: Sorted): Join[] {
  const containerOf = (cut: CutDecision): string => {
    const container = isInside(cut.range, sorted.show.range) ? sorted.show : sorted.coldOpen;
    assert(container !== null, `cut "${cut.id}" is inside the show or the cold open`);
    return container.id;
  };
  const joins: Join[] = [];
  for (const cut of sorted.removed) {
    const container = containerOf(cut);
    const join = joins.at(-1);
    if (
      join !== undefined &&
      join.last.range.end === cut.range.start &&
      join.container === container
    ) {
      joins[joins.length - 1] = { ...join, last: cut };
    } else {
      joins.push({ first: cut, last: cut, container });
    }
  }
  return joins;
}

/**
 * The joins of each container, by the source frame they start at, and by the one they
 * end at. A join of the other container may touch a stretch on the source clock; it is
 * not next to it in the show.
 */
interface JoinEdges {
  readonly startingAt: ReadonlyMap<string, ReadonlyMap<Frame, Join>>;
  readonly endingAt: ReadonlyMap<string, ReadonlyMap<Frame, Join>>;
}

function joinEdgesOf(sorted: Sorted): JoinEdges {
  const startingAt = new Map<string, Map<Frame, Join>>();
  const endingAt = new Map<string, Map<Frame, Join>>();
  const set = (edges: Map<string, Map<Frame, Join>>, frame: Frame, join: Join): void => {
    const own = edges.get(join.container) ?? new Map<Frame, Join>();
    edges.set(join.container, own.set(frame, join));
  };
  for (const join of joinsOf(sorted)) {
    set(startingAt, join.first.range.start, join);
    set(endingAt, join.last.range.end, join);
  }
  return { startingAt, endingAt };
}

/**
 * The joins a stretch plays between: the one that ends where it starts and the one that
 * starts where it ends.
 */
function joinsBeside(
  stretch: Stretch,
  edges: JoinEdges,
): { readonly earlier: Join | null; readonly later: Join | null } {
  const { container, source } = stretch;
  return {
    earlier: edges.endingAt.get(container)?.get(source.start) ?? null,
    later: edges.startingAt.get(container)?.get(source.end) ?? null,
  };
}

/** Where the segments' videos play. Segments are the show's, so their videos are too. */
interface Videos {
  /** The id of the show decision. */
  readonly container: string;
  /** The videos by the source frame their segment is at. */
  readonly ats: ReadonlyMap<Frame, Media>;
}

/**
 * The video that plays at source frame `at` of what the stretch is played for, or null.
 * The cold open can end at the source frame the show starts at: a video there is not
 * next to the cold open in what plays.
 */
function videoAt(videos: Videos, stretch: Stretch, at: Frame): Media | null {
  return stretch.container === videos.container ? (videos.ats.get(at) ?? null) : null;
}

function videoPlaysAt(videos: Videos, stretch: Stretch, at: Frame): boolean {
  return videoAt(videos, stretch, at) !== null;
}

function otherHost(host: HostId): HostId {
  return host === "josh" ? "ian" : "josh";
}

/** One host's sound of `source`, frames of one part on the source clock, from `outStart`. */
function hostSound(part: Part, host: HostId, source: Range, outStart: Frame): Sound {
  assert(source.start < source.end, "a host's sound is not empty");
  assert(part.offset <= source.start, `the sound starts inside part ${part.id}`);
  assert(source.end <= part.offset + part.frames, `the sound ends inside part ${part.id}`);
  return {
    out: { start: outStart, end: outStart + lengthOf(source) },
    source: { kind: "host", part: part.id, host, start: source.start - part.offset },
    gainDb: 0,
    role: "host",
    decision: null,
  };
}

/**
 * One host's sound of `source`, a stretch of the source clock that may be empty, from
 * `outStart`: a sound for each part it touches. Nothing is looked up for an empty one,
 * which is what a cut's audio at 0 asks for at every join.
 */
function hostSoundsOf(episode: Episode, host: HostId, source: Range, outStart: Frame): Sound[] {
  if (source.start === source.end) return [];
  const sounds: Sound[] = [];
  for (const part of episode.parts) {
    const inPart = intersect(source, { start: part.offset, end: part.offset + part.frames });
    if (inPart === null) continue;
    sounds.push(hostSound(part, host, inPart, outStart + (inPart.start - source.start)));
  }
  return sounds;
}

/**
 * What one host is heard saying of what the join before a stretch removed, the stretch
 * starting at output frame `outStart`: what he runs on with from the join, in sync with
 * the stretch before it, and what he comes in early with up to `outStart`, in sync with
 * this one. Where no video plays the join is one output frame: he runs on for as long as
 * he is `silent` at the head of the stretch, and what he comes in early with is heard
 * before the join, with the stretch there. Where a video plays he is heard over it, at
 * its head and under its tail, and the two share its length as cover legs share a stretch.
 */
function removedSounds(
  episode: Episode,
  host: HostId,
  join: Join,
  heard: { readonly video: Media | null; readonly silent: Frame; readonly outStart: Frame },
): Sound[] {
  const { first, last } = join;
  const { video, silent, outStart } = heard;
  const asks = {
    after: Math.max(first.audio[host].in, 0),
    before: Math.max(-last.audio[host].out, 0),
  };
  assert(asks.after <= lengthOf(first.range), `"${first.id}" has what ${host} runs on with`);
  assert(asks.before <= lengthOf(last.range), `"${last.id}" has what ${host} comes in with`);
  const { start } = first.range;
  if (video === null) {
    const frames = Math.min(asks.after, silent);
    return hostSoundsOf(episode, host, { start, end: start + frames }, outStart);
  }
  const over = shareGap(video.frames, asks);
  const { end } = last.range;
  return [
    ...hostSoundsOf(episode, host, { start, end: start + over.after }, outStart - video.frames),
    ...hostSoundsOf(episode, host, { start: end - over.before, end }, outStart - over.before),
  ];
}

/**
 * The hosts' sounds over one stretch. A host's own audio of the stretch starts late by the
 * `out` of the join before it and stops early by the `in` of the join after it; when the
 * stretch is too short for both they share it as cover legs do. Where he is then silent,
 * the audio a join removed is heard, in sync with the far side of that join: what he runs
 * on with after the join before the stretch, what he comes in early with before the join
 * after it. Neither is longer than his silence there, so his sounds share no output frame.
 * At a join where a video plays both are heard over the video instead, and come with the
 * stretch after it.
 */
function hostSounds(episode: Episode, stretch: Stretch, edges: JoinEdges, videos: Videos): Sound[] {
  const { source, out } = stretch;
  const { earlier, later } = joinsBeside(stretch, edges);
  const video = videoAt(videos, stretch, source.start);
  const comesIn =
    later !== null && !videoPlaysAt(videos, stretch, later.last.range.end) ? later.last : null;
  const sounds: Sound[] = [];
  for (const host of HOSTS) {
    const silent = shareGap(lengthOf(source), {
      after: Math.max(earlier?.last.audio[host].out ?? 0, 0),
      before: Math.max(-(later?.first.audio[host].in ?? 0), 0),
    });
    if (earlier !== null) {
      const heard = { video, silent: silent.after, outStart: out.start };
      sounds.push(...removedSounds(episode, host, earlier, heard));
    }
    // A stretch lies in one part, and his own audio of it with it.
    const own = { start: source.start + silent.after, end: source.end - silent.before };
    if (own.start < own.end) {
      sounds.push(hostSound(stretch.part, host, own, out.start + silent.after));
    }
    if (comesIn !== null) {
      const frames = Math.min(Math.max(-comesIn.audio[host].out, 0), silent.before);
      assert(
        frames <= lengthOf(comesIn.range),
        `cut "${comesIn.id}" has what ${host} comes in with`,
      );
      const { end } = comesIn.range;
      sounds.push(...hostSoundsOf(episode, host, { start: end - frames, end }, out.end - frames));
    }
  }
  return sounds;
}

/**
 * How far the picture at a join runs on into its cut, after the join or before
 * it, in frames; at most as far as the cut goes. None where two cuts meet, or
 * where the cut goes from one part to the next: the picture would be of another
 * recording than the sound.
 */
function pictureOffset(join: Join | null, part: Part): number {
  if (join === null || join.first !== join.last) return 0;
  const { cover, range } = join.first;
  if (!isInside(range, { start: part.offset, end: part.offset + part.frames })) return 0;
  const frames = lengthOf(range);
  return Math.max(-frames, Math.min(cover?.offset ?? 0, frames));
}

/**
 * The ranges in which the covers show one host alone, in source order, sharing no frame. A
 * leg stays inside the stretch next to its join; the legs at the two ends of one stretch
 * divide it. The leg after a join shows the other host when its own is the one alone
 * before the join: the same person on both sides would hide nothing. Where the picture
 * changes after the join, the host before it goes on in what the cut removed, and the leg
 * after it starts from there; where it changes before, the host after it comes in early.
 */
function coverSpans(edges: JoinEdges, stretches: readonly Stretch[], videos: Videos): Span[] {
  const placed = stretches.map((stretch) => {
    const { source } = stretch;
    const beside = joinsBeside(stretch, edges);
    // A video that plays at the join is what follows it; the leg after it has no room.
    const earlier = videoPlaysAt(videos, stretch, source.start) ? null : beside.earlier;
    const later = beside.later;
    const after = earlier?.last.cover?.after ?? null;
    const before = later?.first.cover?.before ?? null;
    const runsOn = Math.max(0, pictureOffset(earlier, stretch.part));
    const videoLater = later !== null && videoPlaysAt(videos, stretch, later.last.range.end);
    const comesIn = videoLater ? 0 : Math.max(0, -pictureOffset(later, stretch.part));
    const legs = shareGap(lengthOf(source), {
      after: runsOn + (after?.frames ?? 0),
      before: comesIn + (before?.frames ?? 0),
    });
    return { source, earlier, later, after, before, legs, runsOn, comesIn };
  });

  const aloneBefore = new Map<Join, HostId>();
  for (const { later, before, legs } of placed) {
    if (later !== null && before !== null && legs.before > 0) aloneBefore.set(later, before.host);
  }

  const spans: Span[] = [];
  const add = (start: Frame, end: Frame, host: HostId, decision: string, shift = 0): void => {
    if (start >= end) return;
    const layout: Layout = { kind: "single", host };
    spans.push({ range: { start, end }, layout, decision, ...(shift === 0 ? {} : { shift }) });
  };
  for (const { source, earlier, later, after, before, legs, ...offset } of placed) {
    if (earlier !== null && after !== null) {
      const change = source.start + Math.min(offset.runsOn, legs.after);
      const { cover, id, range } = earlier.last;
      const alone = aloneBefore.get(earlier) ?? null;
      const host = alone === after.host ? otherHost(after.host) : after.host;
      add(source.start, change, cover!.before.host, id, -lengthOf(range));
      add(change, source.start + legs.after, host, id);
    }
    if (later !== null && before !== null) {
      const change = source.end - Math.min(offset.comesIn, legs.before);
      const { cover, id, range } = later.first;
      const { host } = cover!.after;
      const other = host === before.host ? otherHost(host) : host;
      add(source.end - legs.before, change, before.host, id);
      add(change, source.end, other, id, lengthOf(range));
    }
  }
  return spans.toSorted((a, b) => a.range.start - b.range.start);
}

/** What the rule for the shares needs of a recording. The page has this much of one too. */
export interface Recording {
  readonly frames: Frame;
  readonly parts: readonly (Pick<Part, "offset" | "frames"> & {
    readonly shares: readonly { readonly id: string; readonly active: readonly Range[] }[];
  })[];
}

/**
 * The layouts that the recording alone gives, as spans that tile the source clock: a share
 * while it has been active for long enough, and two-up. Among shares the one that started
 * last is painted last, so it shows while it is active and the earlier one after.
 */
function recordedLayouts(recording: Recording): Span[] {
  let spans: Span[] = [
    { range: { start: 0, end: recording.frames }, layout: TWO_UP, decision: null },
  ];
  const shares = recording.parts
    .flatMap((part) =>
      part.shares.flatMap((share) =>
        share.active
          .filter((active) => lengthOf(active) >= SHARE_FRAMES_MIN)
          .flatMap((active) => {
            const range = intersect(
              { start: part.offset + active.start, end: part.offset + active.end },
              { start: part.offset, end: part.offset + part.frames },
            );
            return range === null ? [] : [{ share: share.id, range }];
          }),
      ),
    )
    .toSorted((a, b) => a.range.start - b.range.start);
  for (const { share, range } of shares) {
    spans = paint(spans, { range, layout: plainShare(share), decision: null });
  }
  return spans;
}

/**
 * The stretch around source frame `at` that a decision about the share there is for: as far
 * as the recording shows that share without a break, inside the show or the cold open, and
 * up to the picture decisions beside it. Null where the recording shows no share, where
 * nothing plays, and where a picture decision is already.
 */
export function shareStretch(
  recording: Recording,
  decisions: readonly Decision[],
  at: Frame,
): { readonly layout: ShareLayout; readonly range: Range } | null {
  const span = recordedLayouts(recording).find(({ range }) => contains(range, at));
  const container = decisions.find(
    (decision) =>
      (decision.kind === "show" || decision.kind === "coldOpen") && contains(decision.range, at),
  );
  if (span?.layout.kind !== "share" || container === undefined) return null;
  assert("range" in container, "what contains a frame has a range");
  let range = intersect(span.range, container.range);
  for (const decision of decisions) {
    if (decision.kind !== "picture") continue;
    if (contains(decision.range, at)) return null;
    assert(range !== null, "the stretch holds the frame it is around");
    range =
      decision.range.end <= at
        ? { ...range, start: Math.max(range.start, decision.range.end) }
        : { ...range, end: Math.min(range.end, decision.range.start) };
  }
  return range === null ? null : { layout: span.layout, range };
}

/** The layout of every source frame, as spans that tile the source clock. */
function layoutsOf(
  episode: Episode,
  sorted: Sorted,
  edges: JoinEdges,
  stretches: readonly Stretch[],
  videos: Videos,
): Span[] {
  // Lowest first: what the recording gives, the picture decisions that leave the covers
  // on, the covers, the other picture decisions.
  const pictures = (covers: boolean): Span[] =>
    sorted.pictures
      .filter((picture) => (picture.covers ?? false) === covers)
      .map(({ range, layout, id }) => ({ range, layout, decision: id }));
  const under = overlay(recordedLayouts(episode), pictures(true));
  const covered = overlay(under, coverSpans(edges, stretches, videos));
  return withoutAway(overlay(covered, pictures(false)), episode);
}

/** Who is away when, on the source clock. */
interface Absence {
  readonly host: HostId;
  readonly range: Range;
}

/**
 * `spans` with the other host alone wherever a camera would show a host who was not
 * recorded, whatever chose the layout. A share keeps its layout.
 */
function withoutAway(spans: readonly Span[], episode: Episode): Span[] {
  // A take can run on past its part, and be away there: that is no frame of the next part.
  const absences: Absence[] = episode.parts.flatMap(({ offset, frames, takes }) =>
    HOSTS.flatMap((host) =>
      takes[host].away
        .filter(({ start }) => start < frames)
        .map(({ start, end }) => ({
          host,
          range: { start: offset + start, end: offset + Math.min(end, frames) },
        })),
    ),
  );
  let result = [...spans];
  for (const absence of absences) {
    result = result.flatMap((span) => splitForAbsence(span, absence));
  }
  return result;
}

/** One span, with the frames whose picture is of an absent host given to the other one. */
function splitForAbsence(span: Span, { host, range }: Absence): Span[] {
  const { layout, shift = 0 } = span;
  const showsHost = layout.kind === "twoUp" || (layout.kind === "single" && layout.host === host);
  // The picture of a shifted span is taken `shift` frames from where it lies.
  const start = Math.max(range.start - shift, span.range.start);
  const end = Math.min(range.end - shift, span.range.end);
  if (!showsHost || start >= end) return [span];
  const alone: Layout = { kind: "single", host: otherHost(host) };
  return [
    { ...span, range: { start: span.range.start, end: start } },
    { ...span, range: { start, end }, layout: alone },
    { ...span, range: { start: end, end: span.range.end } },
  ].filter((part) => part.range.start < part.range.end);
}

/** The index of the first of `ranges`, which are in order, that ends after `frame`. */
function firstEndingAfter(ranges: readonly Range[], frame: Frame): number {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (ranges[middle]!.end <= frame) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A stretch as shots: a new one wherever the layout or the decision behind it changes. */
function shotsOf(stretch: Stretch, spans: readonly Span[], ranges: readonly Range[]): Shot[] {
  const shots: Shot[] = [];
  for (let index = firstEndingAfter(ranges, stretch.source.start); ; index += 1) {
    const span = spans[index];
    if (span === undefined || stretch.source.end <= span.range.start) break;
    const source = intersect(span.range, stretch.source);
    assert(source !== null, "a span from the first that ends after the stretch starts is in it");
    const out = {
      start: stretch.out.start + (source.start - stretch.source.start),
      end: stretch.out.start + (source.end - stretch.source.start),
    };
    const last = shots.at(-1);
    if (
      last !== undefined &&
      last.source.kind === "hosts" &&
      last.decision === span.decision &&
      last.source.plays === undefined &&
      span.shift === undefined &&
      layoutsEqual(last.source.layout, span.layout)
    ) {
      shots[shots.length - 1] = { ...last, out: { start: last.out.start, end: out.end } };
      continue;
    }
    const start = source.start - stretch.part.offset;
    const { layout, shift } = span;
    const taken = shift === undefined ? { start } : { start: start + shift, plays: start };
    shots.push({
      out,
      source: { kind: "hosts", part: stretch.part.id, layout, ...taken },
      decision: span.decision,
    });
  }
  return shots;
}

/** Where each of these is first in the show; none for one that never plays. */
function rangeMarkers(
  decisions: readonly (PictureDecision | MuteDecision)[],
  stretches: readonly Stretch[],
): Marker[] {
  const inOrder = stretches.toSorted((a, b) => a.source.start - b.source.start);
  const sources = inOrder.map((stretch) => stretch.source);
  const markers: Marker[] = [];
  for (const decision of decisions) {
    let first: Frame | null = null;
    for (let index = firstEndingAfter(sources, decision.range.start); ; index += 1) {
      const stretch = inOrder[index];
      if (stretch === undefined || decision.range.end <= stretch.source.start) break;
      const played = intersect(decision.range, stretch.source);
      assert(
        played !== null,
        "a stretch from the first that ends after the decision starts is in it",
      );
      const out = stretch.out.start + (played.start - stretch.source.start);
      first = first === null ? out : Math.min(first, out);
    }
    if (first !== null) markers.push({ decision: decision.id, kind: decision.kind, out: first });
  }
  return markers;
}

function assertTiles(shots: readonly Shot[], frames: Frame): void {
  let end = 0;
  for (const shot of shots) {
    assert(shot.out.start === end, `a shot starts at ${shot.out.start}, the last ended at ${end}`);
    assert(shot.out.start < shot.out.end, `the shot at ${shot.out.start} is empty`);
    end = shot.out.end;
  }
  assert(end === frames, `the shots end at ${end}, the timeline at ${frames}`);
}

/**
 * The decisions as parseDecisions reads them, so the two cannot disagree about what is
 * valid, or about a cut stored without its audio. A set it refuses is a programmer error.
 */
function validDecisions(episode: Episode, decisions: readonly Decision[]): Decision[] {
  try {
    return parseDecisions(decisions, episode);
  } catch (error) {
    const problem = error instanceof DecisionError ? error.message : null;
    assert(problem === null, `derive needs valid decisions: ${problem}`);
    throw error;
  }
}

/** The timeline of an episode as decided. Asserts that parseDecisions accepts the decisions. */
export function derive(episode: Episode, decisions: readonly Decision[]): Timeline {
  const sorted = sort(validDecisions(episode, decisions));

  const walk: Walk = { out: 0, pieces: [], sounds: [], markers: [] };
  if (sorted.coldOpen !== null) play(walk, episode, sorted.coldOpen, sorted);
  playOpening(walk, episode, sorted.opening);
  play(walk, episode, sorted.show, sorted);
  playClosing(walk, episode, sorted.closing);
  const frames = walk.out;

  const stretches = walk.pieces.filter((piece) => "kind" in piece);
  const videos: Videos = {
    container: sorted.show.id,
    ats: new Map(
      sorted.segments.flatMap(({ at, slot }) => (slot.video === null ? [] : [[at, slot.video]])),
    ),
  };
  const edges = joinEdgesOf(sorted);
  const spans = layoutsOf(episode, sorted, edges, stretches, videos);
  const ranges = spans.map((span) => span.range);
  const shots = walk.pieces.flatMap((piece) =>
    "kind" in piece ? shotsOf(piece, spans, ranges) : [piece],
  );
  assertTiles(shots, frames);

  const muted = { josh: mutedRanges(sorted.mutes, "josh"), ian: mutedRanges(sorted.mutes, "ian") };
  const sounds = walk.sounds
    .flatMap((piece) => ("kind" in piece ? hostSounds(episode, piece, edges, videos) : [piece]))
    .map((sound) => ({ ...sound, out: intersect(sound.out, { start: 0, end: frames }) }))
    .flatMap((sound) => (sound.out === null ? [] : [{ ...sound, out: sound.out }]))
    .map((sound) => withMutes(episode, sound, muted));
  const markers = [
    ...walk.markers,
    ...rangeMarkers([...sorted.pictures, ...sorted.mutes], stretches),
  ].toSorted((a, b) => a.out - b.out || (a.decision < b.decision ? -1 : 1));
  return { frames, shots, sounds, markers };
}
