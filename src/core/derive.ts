/**
 * The timeline of an episode as decided: every picture and sound the owner
 * sees comes out of here. The rules are in docs/design/decisions.md, "The
 * show's rules, as derive applies them".
 *
 * Three steps. `play` walks what plays in output order and gives every
 * stretch of the recording its place on the output clock. `layoutsOf` decides
 * the layout of every source frame. The stretches are then cut into shots
 * where the layout changes.
 *
 * No file is read past its measured length: the sounds of the opening, the
 * closing and the music's ending stop where their files do.
 */
import { assert } from "./assert.ts";
import { decisionsProblem } from "./parse.ts";
import {
  CLOSING_FRAMES,
  MUSIC_HEAD_START,
  MUSIC_STING_FRAMES,
  MUSIC_STING_START,
  OPENING_PICTURE_FRAMES,
  OPENING_SOUND_FRAMES,
  SHARE_FRAMES_MIN,
} from "./rules.ts";
import { intersect, lengthOf } from "./time.ts";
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
  Part,
  PictureDecision,
  SegmentDecision,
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
  readonly closing: ClosingDecision | null;
  readonly cuts: readonly CutDecision[];
  readonly segments: readonly SegmentDecision[];
  readonly pictures: readonly PictureDecision[];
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
}

/** What `play` collects while it walks the show in output order. */
interface Walk {
  out: Frame;
  /** In output order: stretches still to be cut into shots, and finished shots. */
  readonly pieces: (Stretch | Shot)[];
  readonly sounds: Sound[];
  readonly markers: Marker[];
}

const TWO_UP: Layout = { kind: "twoUp" };

function sort(decisions: readonly Decision[]): Sorted {
  const of = <K extends Decision["kind"]>(kind: K): Extract<Decision, { kind: K }>[] =>
    decisions.filter((decision): decision is Extract<Decision, { kind: K }> => {
      return decision.kind === kind;
    });
  const show = of("show")[0];
  assert(show !== undefined, "there is a show decision");
  return {
    show,
    coldOpen: of("coldOpen")[0] ?? null,
    closing: of("closing")[0] ?? null,
    cuts: of("cut").toSorted((a, b) => a.range.start - b.range.start),
    segments: of("segment").toSorted((a, b) => a.at - b.at),
    pictures: of("picture").toSorted((a, b) => a.range.start - b.range.start),
  };
}

function isInside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

function layoutsEqual(a: Layout, b: Layout): boolean {
  if (a.kind === "twoUp") return b.kind === "twoUp";
  if (a.kind === "single") return b.kind === "single" && a.host === b.host;
  return (
    b.kind === "share" && a.share === b.share && a.preset === b.preset && a.corner === b.corner
  );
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
    walk.pieces.push({ kind: "stretch", container, part, source: inPart, out });
    for (const host of HOSTS) {
      const start = inPart.start - part.offset;
      walk.sounds.push({
        out,
        source: { kind: "host", part: part.id, host, start },
        gainDb: 0,
        role: "host",
        decision: null,
      });
    }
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
 * Plays the show or the cold open: its range without its cuts, each segment's
 * video where the segment is. Marks the decisions it passes. A segment without
 * a video is only marked: the conversation plays through it unbroken.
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
    ...segments.map((segment) => ({ at: segment.at, cut: null, segment })),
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
    if (segment !== null && segment.slot.video !== null) {
      playTo(at);
      walk.markers.push({ decision: segment.id, kind: "segment", out: walk.out });
      playVideo(walk, episode, segment, segment.slot.video);
    }
    if (segment !== null && segment.slot.video === null) {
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

/** The opening: its picture, and its sound running on under what follows. */
function playOpening(walk: Walk, episode: Episode): void {
  const { opening } = episode.assets;
  assert(opening.frames >= OPENING_PICTURE_FRAMES, `the opening has ${opening.frames} frames`);
  const out = { start: walk.out, end: walk.out + OPENING_PICTURE_FRAMES };
  const soundFrames = Math.min(OPENING_SOUND_FRAMES, opening.frames);
  walk.pieces.push(clip(opening, out, null));
  walk.sounds.push(
    fileSound(opening, 0, out.start, soundFrames, { role: "opening", decision: null }),
  );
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
function shareGap(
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
 * Cuts of the show, or of the cold open, with no played frame between them. They are one
 * join in what plays: the cover that hides it is the first cut's before it and the last
 * cut's after it.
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
  for (const cut of sorted.cuts) {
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

function otherHost(host: HostId): HostId {
  return host === "josh" ? "ian" : "josh";
}

/**
 * The ranges in which the covers show one host alone, in source order, sharing no frame. A
 * leg stays inside the stretch next to its join; the legs at the two ends of one stretch
 * divide it. The leg after a join shows the other host when its own is the one alone
 * before the join: the same person on both sides would hide nothing.
 */
function coverSpans(
  sorted: Sorted,
  stretches: readonly Stretch[],
  videoAts: ReadonlySet<Frame>,
): Span[] {
  const endingAt = new Map<Frame, Join>();
  const startingAt = new Map<Frame, Join>();
  for (const join of joinsOf(sorted)) {
    startingAt.set(join.first.range.start, join);
    endingAt.set(join.last.range.end, join);
  }

  const placed = stretches.map(({ source, container }) => {
    // A join of the other container may touch the stretch on the source clock; it is not
    // next to it in the show. A video that plays at the join is what follows it; the leg
    // after it has no room.
    const own = (join: Join | undefined): Join | null =>
      join !== undefined && join.container === container ? join : null;
    const earlier = videoAts.has(source.start) ? null : own(endingAt.get(source.start));
    const later = own(startingAt.get(source.end));
    const after = earlier?.last.cover?.after ?? null;
    const before = later?.first.cover?.before ?? null;
    const legs = shareGap(lengthOf(source), {
      after: after?.frames ?? 0,
      before: before?.frames ?? 0,
    });
    return { source, earlier, later, after, before, legs };
  });

  const aloneBefore = new Map<Join, HostId>();
  for (const { later, before, legs } of placed) {
    if (later !== null && before !== null && legs.before > 0) aloneBefore.set(later, before.host);
  }

  const spans: Span[] = [];
  for (const { source, earlier, later, after, before, legs } of placed) {
    if (earlier !== null && after !== null && legs.after > 0) {
      const host = aloneBefore.get(earlier) === after.host ? otherHost(after.host) : after.host;
      spans.push({
        range: { start: source.start, end: source.start + legs.after },
        layout: { kind: "single", host },
        decision: earlier.last.id,
      });
    }
    if (later !== null && before !== null && legs.before > 0) {
      spans.push({
        range: { start: source.end - legs.before, end: source.end },
        layout: { kind: "single", host: before.host },
        decision: later.first.id,
      });
    }
  }
  return spans.toSorted((a, b) => a.range.start - b.range.start);
}

/** The layout of every source frame, as spans that tile the source clock. */
function layoutsOf(
  episode: Episode,
  sorted: Sorted,
  stretches: readonly Stretch[],
  videoAts: ReadonlySet<Frame>,
): Span[] {
  let spans: Span[] = [
    { range: { start: 0, end: episode.frames }, layout: TWO_UP, decision: null },
  ];

  // Lowest first: shares, then covers, then picture decisions. Among shares the one that
  // started last is painted last, so it shows while it is active and the earlier one after.
  const shares = episode.parts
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
    const layout: Layout = { kind: "share", share, preset: "overlay", corner: "bottomRight" };
    spans = paint(spans, { range, layout, decision: null });
  }
  const covered = overlay(spans, coverSpans(sorted, stretches, videoAts));
  const pictures = sorted.pictures.map((picture) => {
    return { range: picture.range, layout: picture.layout, decision: picture.id };
  });
  return overlay(covered, pictures);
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
      layoutsEqual(last.source.layout, span.layout)
    ) {
      shots[shots.length - 1] = { ...last, out: { start: last.out.start, end: out.end } };
      continue;
    }
    shots.push({
      out,
      source: {
        kind: "hosts",
        part: stretch.part.id,
        start: source.start - stretch.part.offset,
        layout: span.layout,
      },
      decision: span.decision,
    });
  }
  return shots;
}

/** Where each picture decision is first seen; none for one that never plays. */
function pictureMarkers(sorted: Sorted, stretches: readonly Stretch[]): Marker[] {
  const inOrder = stretches.toSorted((a, b) => a.source.start - b.source.start);
  const sources = inOrder.map((stretch) => stretch.source);
  const markers: Marker[] = [];
  for (const picture of sorted.pictures) {
    let first: Frame | null = null;
    for (let index = firstEndingAfter(sources, picture.range.start); ; index += 1) {
      const stretch = inOrder[index];
      if (stretch === undefined || picture.range.end <= stretch.source.start) break;
      const played = intersect(picture.range, stretch.source);
      assert(
        played !== null,
        "a stretch from the first that ends after the picture starts is in it",
      );
      const out = stretch.out.start + (played.start - stretch.source.start);
      first = first === null ? out : Math.min(first, out);
    }
    if (first !== null) markers.push({ decision: picture.id, kind: "picture", out: first });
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

/** The timeline of an episode as decided. Asserts that parseDecisions would accept the decisions. */
export function derive(episode: Episode, decisions: readonly Decision[]): Timeline {
  const problem = decisionsProblem(episode, decisions);
  assert(problem === null, `derive needs valid decisions: ${problem}`);
  const sorted = sort(decisions);

  const walk: Walk = { out: 0, pieces: [], sounds: [], markers: [] };
  if (sorted.coldOpen !== null) play(walk, episode, sorted.coldOpen, sorted);
  playOpening(walk, episode);
  play(walk, episode, sorted.show, sorted);
  playClosing(walk, episode, sorted.closing);
  const frames = walk.out;

  const stretches = walk.pieces.filter((piece) => "kind" in piece);
  const videoAts = new Set(
    sorted.segments.filter((segment) => segment.slot.video !== null).map((segment) => segment.at),
  );
  const spans = layoutsOf(episode, sorted, stretches, videoAts);
  const ranges = spans.map((span) => span.range);
  const shots = walk.pieces.flatMap((piece) =>
    "kind" in piece ? shotsOf(piece, spans, ranges) : [piece],
  );
  assertTiles(shots, frames);

  const sounds = walk.sounds
    .map((sound) => ({ ...sound, out: intersect(sound.out, { start: 0, end: frames }) }))
    .flatMap((sound) => (sound.out === null ? [] : [{ ...sound, out: sound.out }]));
  const markers = [...walk.markers, ...pictureMarkers(sorted, stretches)].toSorted(
    (a, b) => a.out - b.out || (a.decision < b.decision ? -1 : 1),
  );
  return { frames, shots, sounds, markers };
}
