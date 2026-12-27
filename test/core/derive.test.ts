// Goal: the timeline `derive` makes obeys the show's rules for any episode and any valid
// set of decisions.
// Method: properties over generated small episodes and decision sets, checked against
// arithmetic on the decisions themselves; then examples with the show's own numbers.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { outToSource, sourceToOut } from "./clock.ts";
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { derive } from "../../src/core/derive.ts";
import { parseDecisions } from "../../src/core/parse.ts";
import { contains, lengthOf, overlaps } from "../../src/core/time.ts";
import type { Frame, Range } from "../../src/core/time.ts";
import { HOSTS } from "../../src/core/types.ts";
import type {
  CoverLeg,
  CutDecision,
  Decision,
  Episode,
  HostId,
  Shot,
  Sound,
  SoundRole,
  Timeline,
} from "../../src/core/types.ts";
import {
  aMutatedScenario,
  aScenario,
  aShuffledScenario,
  art,
  closing,
  coldOpen,
  cover,
  cut,
  episodeOf,
  media,
  openingFrames,
  picture,
  segment,
  show,
  voiceOver,
} from "./scenario.ts";

type VoiceOverOf = ReturnType<typeof voiceOver>;

type Kind<K extends Decision["kind"]> = Extract<Decision, { kind: K }>;

function ofKind<K extends Decision["kind"]>(decisions: readonly Decision[], kind: K): Kind<K>[] {
  return decisions.filter((decision): decision is Kind<K> => decision.kind === kind);
}

function inside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** The source range of a hosts shot, on the source clock. */
function sourceOf(episode: Episode, shot: Shot): Range | null {
  if (shot.source.kind !== "hosts") return null;
  const { part: id, start } = shot.source;
  const part = episode.parts.find((candidate) => candidate.id === id)!;
  return { start: part.offset + start, end: part.offset + start + lengthOf(shot.out) };
}

/** A range without the cuts inside it, touching pieces joined. */
function without(range: Range, cuts: readonly CutDecision[]): Range[] {
  const kept: Range[] = [];
  let cursor = range.start;
  for (const made of cuts.toSorted((a, b) => a.range.start - b.range.start)) {
    if (!inside(made.range, range)) continue;
    if (cursor < made.range.start) kept.push({ start: cursor, end: made.range.start });
    cursor = made.range.end;
  }
  if (cursor < range.end) kept.push({ start: cursor, end: range.end });
  return kept;
}

function joined(ranges: readonly Range[]): Range[] {
  const result: Range[] = [];
  for (const next of ranges) {
    const last = result.at(-1);
    if (last !== undefined && last.end === next.start) {
      result[result.length - 1] = { start: last.start, end: next.end };
    } else {
      result.push(next);
    }
  }
  return result;
}

function played(range: Range | undefined, cuts: readonly CutDecision[]): Frame {
  if (range === undefined) return 0;
  return without(range, cuts).reduce((sum, kept) => sum + lengthOf(kept), 0);
}

function layoutAt(episode: Episode, timeline: Timeline, source: Frame): unknown {
  const out = sourceToOut(episode, timeline, source);
  expect(out).not.toBeNull();
  const shot = timeline.shots.find((candidate) => contains(candidate.out, out!))!;
  return shot.source.kind === "hosts" ? shot.source.layout : shot.source.kind;
}

const single = (host: HostId) => ({ kind: "single", host }) as const;
const otherHost = (host: HostId): HostId => (host === "josh" ? "ian" : "josh");

/** Cuts of one container with no played frame between them, and the legs the rules show. */
interface Join {
  readonly first: CutDecision;
  readonly last: CutDecision;
  readonly container: Range;
  /** The leg before the join, when frames before it play and it asks for some. */
  readonly before: CoverLeg | null;
  /** The leg after it, likewise; null as well when a video plays at the join. */
  readonly after: CoverLeg | null;
}

/** The joins of a decision set, in source order, worked out from the decisions alone. */
function joinsOf(decisions: readonly Decision[]): Join[] {
  const containers = [...ofKind(decisions, "show"), ...ofKind(decisions, "coldOpen")];
  const containerOf = (made: CutDecision): Range =>
    containers.find((candidate) => inside(made.range, candidate.range))!.range;
  const videoAt = (source: Frame) =>
    ofKind(decisions, "segment").some((made) => made.at === source && made.slot.video !== null);
  const runs: CutDecision[][] = [];
  for (const made of ofKind(decisions, "cut").toSorted((a, b) => a.range.start - b.range.start)) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    const touches = last !== undefined && last.range.end === made.range.start;
    if (run !== undefined && touches && containerOf(last) === containerOf(made)) run.push(made);
    else runs.push([made]);
  }
  return runs.map((run) => {
    const first = run[0]!;
    const last = run.at(-1)!;
    const container = containerOf(first);
    const before = first.cover?.before ?? null;
    const after = last.cover?.after ?? null;
    const beforeShows = before !== null && before.frames > 0 && first.range.start > container.start;
    const afterShows =
      after !== null &&
      after.frames > 0 &&
      last.range.end < container.end &&
      !videoAt(last.range.end);
    return {
      first,
      last,
      container,
      before: beforeShows ? before : null,
      after: afterShows ? after : null,
    };
  });
}

/** Who the leg after a join shows: its host, or the other when the leg before shows the same. */
function hostAfter(join: Join): HostId | null {
  if (join.after === null) return null;
  return join.before?.host === join.after.host ? otherHost(join.after.host) : join.after.host;
}

/**
 * The first output frame of every slot that plays, by the id of its decision, and the
 * length of the show: arithmetic on the decisions, without the timeline.
 */
function slotStartsOf(decisions: readonly Decision[]): {
  readonly starts: ReadonlyMap<string, Frame>;
  readonly frames: Frame;
} {
  const cuts = ofKind(decisions, "cut");
  const showRange = ofKind(decisions, "show")[0]!.range;
  const showStart =
    played(ofKind(decisions, "coldOpen")[0]?.range, cuts) + openingFrames(decisions);
  const starts = new Map<string, Frame>();
  let videoFrames = 0;
  for (const made of ofKind(decisions, "segment").toSorted((a, b) => a.at - b.at)) {
    if (made.slot.video === null) continue;
    const before = played({ start: showRange.start, end: made.at }, cuts);
    starts.set(made.id, showStart + before + videoFrames);
    videoFrames += made.slot.video.frames;
  }
  const closingStart = showStart + played(showRange, cuts) + videoFrames;
  const closingId = ofKind(decisions, "closing")[0]?.id;
  if (closingId !== undefined) starts.set(closingId, closingStart);
  return { starts, frames: closingStart + 295 };
}

const byDecision = (a: Sound, b: Sound): number => (a.decision! < b.decision! ? -1 : 1);

describe("derive, for any episode and valid decisions", () => {
  test.prop([aScenario])(
    "a voice-over that plays is one sound: its In to its Out, at its offset into its slot",
    (given) => {
      const { episode, decisions } = given;
      const { starts, frames } = slotStartsOf(decisions);
      const expected: Sound[] = [];
      for (const made of [...ofKind(decisions, "segment"), ...ofKind(decisions, "closing")]) {
        const { voiceOver: voice } = made.slot;
        const slotStart = starts.get(made.id);
        // A segment without a video does not stop the show: its voice-over is not heard.
        if (voice === null || slotStart === undefined) continue;
        const start = slotStart + voice.offset;
        // What reaches past the end of the show is cut off there.
        if (start >= frames) continue;
        const end = Math.min(start + (voice.range.end - voice.range.start), frames);
        expected.push({
          out: { start, end },
          source: {
            kind: "file",
            media: voice.finalized === null ? voice.recorded : voice.finalized,
            start: voice.range.start,
          },
          gainDb: 0,
          role: "voiceOver",
          decision: made.id,
        });
      }
      const heard = derive(episode, decisions).sounds.filter((sound) => sound.role === "voiceOver");
      expect(heard.toSorted(byDecision)).toEqual(expected.toSorted(byDecision));
    },
  );

  test.prop([aScenario])("every sound says what it is and which decision is behind it", (given) => {
    const { episode, decisions } = given;
    const { sounds } = derive(episode, decisions);
    const { opening, codingOpening, closing: stock, transitionMusic } = episode.assets;
    const chosen = ofKind(decisions, "opening")[0];
    const billed = (role: SoundRole) =>
      sounds
        .filter((sound) => sound.role === role)
        .map((sound) => [sound.source.kind === "file" ? sound.source.media : null, sound.decision]);
    const credits = chosen?.credits === "coding" ? codingOpening : opening;
    expect(billed("opening")).toEqual([[credits, chosen?.id ?? null]]);
    expect(billed("closing")).toEqual([[stock, ofKind(decisions, "closing")[0]?.id ?? null]]);
    // The head and the ending, for each bumper in the order they play.
    const bumpers = ofKind(decisions, "segment")
      .filter((made) => made.slot.video !== null)
      .toSorted((a, b) => a.at - b.at);
    const music = bumpers.map((made) => [transitionMusic, made.id]);
    expect(billed("music")).toEqual(music);
    expect(billed("sting")).toEqual(music);
    for (const sound of sounds) {
      expect(sound.role === "host").toBe(sound.source.kind === "host");
      if (sound.role === "host") expect(sound.decision).toBeNull();
    }
  });

  test.prop([aScenario])("the shots tile the timeline and no shot or sound is empty", (given) => {
    const timeline = derive(given.episode, given.decisions);
    let end = 0;
    for (const shot of timeline.shots) {
      expect(shot.out.start).toBe(end);
      expect(shot.out.end).toBeGreaterThan(shot.out.start);
      end = shot.out.end;
    }
    expect(end).toBe(timeline.frames);
    for (const sound of timeline.sounds) {
      expect(sound.out.end).toBeGreaterThan(sound.out.start);
      expect(sound.out.end).toBeLessThanOrEqual(timeline.frames);
    }
  });

  test.prop([aScenario])("the hosts are shown from one part, inside what plays", (given) => {
    const { episode, decisions } = given;
    const containers = [...ofKind(decisions, "show"), ...ofKind(decisions, "coldOpen")];
    for (const shot of derive(episode, decisions).shots) {
      if (shot.source.kind !== "hosts") continue;
      const { part: id, start } = shot.source;
      const part = episode.parts.find((candidate) => candidate.id === id)!;
      expect(start + lengthOf(shot.out)).toBeLessThanOrEqual(part.frames);
      const source = sourceOf(episode, shot)!;
      expect(containers.some((container) => inside(source, container.range))).toBe(true);
      expect(ofKind(decisions, "cut").some((made) => overlaps(made.range, source))).toBe(false);
    }
  });

  test.prop([aScenario])("the length is what plays, the opening and the closing", (given) => {
    const { episode, decisions } = given;
    const cuts = ofKind(decisions, "cut");
    const videos = ofKind(decisions, "segment").map((made) => made.slot.video?.frames ?? 0);
    expect(derive(episode, decisions).frames).toBe(
      played(ofKind(decisions, "coldOpen")[0]?.range, cuts) +
        openingFrames(decisions) +
        played(ofKind(decisions, "show")[0]!.range, cuts) +
        videos.reduce((sum, frames) => sum + frames, 0) +
        295,
    );
  });

  // Where a cut's audio is not 0 a host may be silent under the picture, or heard twice
  // under one shot: test/core/derive.audio.test.ts has what holds then.
  test.prop([aScenario])(
    "with every cut's audio at 0, each host is heard once, in sync, exactly where shown",
    (given) => {
      const zeroed = given.decisions.map((decision) =>
        decision.kind === "cut" ? { ...decision, audio: defaultCutAudio() } : decision,
      );
      const timeline = derive(given.episode, zeroed);
      for (const shot of timeline.shots) {
        for (const host of HOSTS) {
          const under = timeline.sounds.filter(
            (sound) =>
              sound.source.kind === "host" &&
              sound.source.host === host &&
              overlaps(sound.out, shot.out),
          );
          if (shot.source.kind !== "hosts") {
            expect(under).toEqual([]);
            continue;
          }
          expect(under).toHaveLength(1);
          const sound = under[0]!;
          expect(inside(shot.out, sound.out)).toBe(true);
          expect(sound.gainDb).toBe(0);
          expect(sound.source).toEqual({
            kind: "host",
            host,
            part: shot.source.part,
            start: shot.source.start - (shot.out.start - sound.out.start),
          });
        }
      }
    },
  );

  test.prop([aScenario])("the show without its cuts plays once, in order", (given) => {
    const { episode, decisions } = given;
    const showRange = ofKind(decisions, "show")[0]!.range;
    const shown = derive(episode, decisions)
      .shots.map((shot) => sourceOf(episode, shot))
      .filter((source) => source !== null && inside(source, showRange)) as Range[];
    expect(joined(shown)).toEqual(joined(without(showRange, ofKind(decisions, "cut"))));
  });

  test.prop([aScenario])("a cut shortens the show by its length, a video lengthens it", (given) => {
    const { episode, decisions } = given;
    const { frames } = derive(episode, decisions);
    for (const made of ofKind(decisions, "cut")) {
      const rest = decisions.filter((decision) => decision !== made);
      expect(derive(episode, rest).frames).toBe(frames + lengthOf(made.range));
    }
    for (const made of ofKind(decisions, "segment")) {
      if (made.slot.video !== null) continue;
      const filled = { ...made, slot: { ...made.slot, video: media("/bumper.mp4", 193) } };
      const changed = decisions.map((decision) => (decision === made ? filled : decision));
      expect(derive(episode, changed).frames).toBe(frames + 193);
    }
  });

  test.prop([aShuffledScenario])("the order of the decisions does not matter", (given) => {
    expect(derive(given.episode, given.shuffled)).toEqual(derive(given.episode, given.decisions));
  });

  test.prop([aScenario, fc.string(), fc.string(), fc.nat()])(
    "an art decision places nothing: the timeline is the same with it and without",
    (given, coverPrompt, thumbnailPrompt, place) => {
      const { episode, decisions } = given;
      const at = place % (decisions.length + 1);
      const withArt = decisions.toSpliced(at, 0, art(coverPrompt, thumbnailPrompt));
      const timeline = derive(episode, withArt);
      expect(timeline).toEqual(derive(episode, decisions));
      expect(timeline.markers.some((marker) => marker.decision === "art")).toBe(false);
      expect(timeline.shots.some((shot) => shot.decision === "art")).toBe(false);
    },
  );

  test.prop([aScenario])("the two clocks undo each other on what plays", (given) => {
    const { episode, decisions } = given;
    const timeline = derive(episode, decisions);
    for (const shot of timeline.shots) {
      const source = sourceOf(episode, shot);
      for (const out of [shot.out.start, shot.out.end - 1]) {
        const at = outToSource(episode, timeline, out);
        if (source === null) {
          expect(at).toBeNull();
          continue;
        }
        expect(at).toBe(source.start + (out - shot.out.start));
        expect(sourceToOut(episode, timeline, at!)).toBe(out);
      }
    }
    for (const made of ofKind(decisions, "cut")) {
      expect(sourceToOut(episode, timeline, made.range.start)).toBeNull();
      expect(sourceToOut(episode, timeline, made.range.end - 1)).toBeNull();
    }
  });

  test.prop([aScenario])("a join shows one host before it and the other after", (given) => {
    const { episode, decisions } = given;
    const timeline = derive(episode, decisions);
    const overridden = (source: Frame) =>
      ofKind(decisions, "picture").some((made) => contains(made.range, source));
    const joins = joinsOf(decisions);
    for (const [index, join] of joins.entries()) {
      const before = join.first.range.start - 1;
      const after = join.last.range.end;
      if (join.before !== null && !overridden(before)) {
        expect(layoutAt(episode, timeline, before)).toEqual(single(join.before.host));
      }
      const host = hostAfter(join);
      if (host === null || overridden(after)) continue;
      // One frame between two joins cannot be shared; the leg before the later one has it.
      const next = joins[index + 1];
      const nextHasIt =
        next !== undefined &&
        next.container === join.container &&
        next.first.range.start === after + 1 &&
        next.before !== null;
      expect(layoutAt(episode, timeline, after)).toEqual(
        single(nextHasIt ? next.before.host : host),
      );
    }
  });

  const aLegLength = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 }));
  const aHost = fc.constantFrom<HostId>("josh", "ian");
  test.prop([
    fc.oneof(fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 400 })),
    aLegLength,
    aLegLength,
    fc.tuple(aHost, aHost, aHost, aHost),
  ])(
    "two covered cuts, touching or apart, share what is between them and hide each join",
    (gap, asksAfter, asksBefore, [outerBefore, innerAfter, innerBefore, outerAfter]) => {
      const episode = episodeOf([{ frames: 3000 }]);
      const earlier = {
        ...cut("earlier", 1000, 1100),
        cover: {
          before: { host: outerBefore, frames: 100 },
          after: { host: innerAfter, frames: asksAfter },
        },
      };
      const later = {
        ...cut("later", 1100 + gap, 1200 + gap),
        cover: {
          before: { host: innerBefore, frames: asksBefore },
          after: { host: outerAfter, frames: 100 },
        },
      };
      const timeline = derive(episode, [show(0, 3000), earlier, later]);
      const between = timeline.shots.flatMap((shot) => {
        const source = sourceOf(episode, shot);
        const isBetween = source !== null && inside(source, { start: 1100, end: 1100 + gap });
        return isBetween ? [{ source, decision: shot.decision }] : [];
      });
      const legOf = (id: string) => between.filter((shot) => shot.decision === id);
      const framesOf = (id: string) =>
        legOf(id).reduce((sum, shot) => sum + lengthOf(shot.source), 0);
      const after = framesOf("earlier");
      const before = framesOf("later");
      expect(after).toBeLessThanOrEqual(asksAfter);
      expect(before).toBeLessThanOrEqual(asksBefore);
      expect(after + before).toBeLessThanOrEqual(gap);
      // Each gets what it asked for up to its half; the earlier half is the smaller.
      const half = Math.floor(gap / 2);
      expect(after).toBeGreaterThanOrEqual(Math.min(asksAfter, half));
      expect(before).toBeGreaterThanOrEqual(Math.min(asksBefore, gap - half));
      if (after < asksAfter || before < asksBefore) expect(after + before).toBe(gap);
      // Each leg is one shot, against its own cut.
      expect(legOf("earlier")).toHaveLength(after > 0 ? 1 : 0);
      expect(legOf("later")).toHaveLength(before > 0 ? 1 : 0);
      if (after > 0) expect(legOf("earlier")[0]!.source.start).toBe(1100);
      if (before > 0) expect(legOf("later")[0]!.source.end).toBe(1100 + gap);
      // No join has the same host alone on both of its sides.
      const unlike = (host: HostId, shownBefore: HostId | null) =>
        single(host === shownBefore ? otherHost(host) : host);
      expect(layoutAt(episode, timeline, 999)).toEqual(single(outerBefore));
      if (after > 0) {
        expect(layoutAt(episode, timeline, 1100)).toEqual(unlike(innerAfter, outerBefore));
      }
      if (before > 0) {
        expect(layoutAt(episode, timeline, 1099 + gap)).toEqual(single(innerBefore));
      }
      const shownBeforeLater = gap === 0 ? outerBefore : before > 0 ? innerBefore : null;
      expect(layoutAt(episode, timeline, 1200 + gap)).toEqual(unlike(outerAfter, shownBeforeLater));
    },
  );

  test.prop([aScenario])("a segment without a video changes no picture and no sound", (given) => {
    const { episode, decisions } = given;
    const markers = ofKind(decisions, "segment").filter((made) => made.slot.video === null);
    const without = decisions.filter((decision) => !markers.some((made) => made === decision));
    const timeline = derive(episode, decisions);
    const plain = derive(episode, without);
    expect(timeline.frames).toBe(plain.frames);
    expect(timeline.shots).toEqual(plain.shots);
    expect(timeline.sounds).toEqual(plain.sounds);
    expect(
      timeline.markers.filter((marker) => !markers.some((made) => made.id === marker.decision)),
    ).toEqual(plain.markers);
    for (const made of markers) {
      const out = sourceToOut(episode, timeline, made.at);
      expect(out).not.toBeNull();
      const marker = timeline.markers.find((candidate) => candidate.decision === made.id);
      expect(marker).toEqual({ decision: made.id, kind: "segment", out });
    }
  });

  test.prop([aScenario])("no clip and no file sound is read past the end of its file", (given) => {
    const timeline = derive(given.episode, given.decisions);
    for (const shot of timeline.shots) {
      if (shot.source.kind !== "clip") continue;
      expect(shot.source.media.hasVideo).toBe(true);
      expect(shot.source.start + lengthOf(shot.out)).toBeLessThanOrEqual(shot.source.media.frames);
    }
    for (const sound of timeline.sounds) {
      if (sound.source.kind !== "file") continue;
      expect(sound.source.media.hasAudio).toBe(true);
      expect(sound.source.start + lengthOf(sound.out)).toBeLessThanOrEqual(
        sound.source.media.frames,
      );
    }
  });

  test.prop([aScenario])("a picture decision is shown as stated wherever it plays", (given) => {
    const { episode, decisions } = given;
    const pictures = ofKind(decisions, "picture");
    for (const shot of derive(episode, decisions).shots) {
      const source = sourceOf(episode, shot);
      if (source === null || shot.source.kind !== "hosts") continue;
      const over = pictures.filter((made) => overlaps(made.range, source));
      const named = pictures.find((made) => made.id === shot.decision);
      if (over.length === 0) {
        expect(named).toBeUndefined();
        continue;
      }
      expect(over).toHaveLength(1);
      expect(inside(source, over[0]!.range)).toBe(true);
      expect(shot.decision).toBe(over[0]!.id);
      expect(shot.source.layout).toEqual(over[0]!.layout);
    }
  });

  test.prop([aScenario])("a cover leg stays beside its cut, in what the cut is in", (given) => {
    const { episode, decisions } = given;
    const containers = [...ofKind(decisions, "show"), ...ofKind(decisions, "coldOpen")];
    const joins = joinsOf(decisions);
    for (const shot of derive(episode, decisions).shots) {
      const made = ofKind(decisions, "cut").find((candidate) => candidate.id === shot.decision);
      const source = sourceOf(episode, shot);
      if (made === undefined || source === null || shot.source.kind !== "hosts") continue;
      expect(made.cover).not.toBeNull();
      const { before, after } = made.cover!;
      const container = containers.find((candidate) => inside(made.range, candidate.range))!;
      expect(inside(source, container.range)).toBe(true);
      const isBefore = source.end <= made.range.start;
      const leg = isBefore ? before : after;
      const reach = isBefore
        ? { start: made.range.start - leg.frames, end: made.range.start }
        : { start: made.range.end, end: made.range.end + leg.frames };
      expect(inside(source, reach)).toBe(true);
      // Only the first cut of a join has a leg before it, only the last a leg after.
      const join = joins.find(
        (candidate) => (isBefore ? candidate.first : candidate.last) === made,
      );
      expect(join).toBeDefined();
      const host = isBefore ? join!.before?.host : hostAfter(join!);
      expect(shot.source.layout).toEqual({ kind: "single", host });
    }
  });
});

describe("a host who was away", () => {
  interface Away {
    readonly host: HostId;
    readonly start: Frame;
    readonly frames: Frame;
  }
  const anAway: fc.Arbitrary<Away> = fc.record({
    host: fc.constantFrom<HostId>("josh", "ian"),
    start: fc.integer({ min: 0, max: 5000 }),
    frames: fc.integer({ min: 1, max: 900 }),
  });
  const withAway = (episode: Episode, { host, start, frames }: Away): Episode => ({
    ...episode,
    parts: episode.parts.map((part) => {
      const end = Math.min(start + frames, part.takes[host].media.frames);
      const away = start < end ? [{ start, end }] : [];
      return { ...part, takes: { ...part.takes, [host]: { ...part.takes[host], away } } };
    }),
  });

  test.prop([aScenario, anAway])(
    "is on no camera shown then; nothing else about the show changes",
    ({ episode, decisions }, drawn) => {
      const before = derive(episode, decisions);
      const after = derive(withAway(episode, drawn), decisions);
      expect(after.frames).toBe(before.frames);
      expect(after.sounds).toEqual(before.sounds);
      const at = (timeline: Timeline, out: Frame) => {
        const shot = timeline.shots.find((candidate) => out < candidate.out.end)!;
        const { source } = shot;
        if (source.kind !== "hosts") return { frame: null, layout: null, decision: shot.decision };
        const frame = source.start + (out - shot.out.start);
        return { frame, layout: source.layout, decision: shot.decision };
      };
      const edges = [...before.shots, ...after.shots].flatMap(({ out }) => [
        out.start,
        out.end - 1,
      ]);
      for (const out of new Set(edges)) {
        const was = at(before, out);
        const is = at(after, out);
        const { host, start, frames } = drawn;
        const isAway = is.frame !== null && start <= is.frame && is.frame < start + frames;
        const showed =
          was.layout?.kind === "twoUp" ||
          (was.layout?.kind === "single" && was.layout.host === host);
        const layout = isAway && showed ? single(otherHost(host)) : was.layout;
        expect(is).toEqual({ ...was, layout });
      }
    },
  );
});

describe("a picture that changes beside its cut", () => {
  const episode = episodeOf([{ frames: 3000 }, { frames: 500 }]);
  const made = (offset: number, start = 1000, end = 1100) => ({
    ...cut("c", start, end),
    cover: { ...cover("josh", "ian", 50), ...(offset === 0 ? {} : { offset }) },
  });
  const around = (offset: number) => {
    const { shots } = derive(episode, [show(0, 3000), made(offset)]);
    const join = 417 + 1000;
    return shots
      .filter(({ out }) => out.start < join + 90 && out.end > join - 90)
      .map(({ out, source }) => {
        const from = source.kind === "hosts" ? source.start : null;
        const who =
          source.kind === "hosts" && source.layout.kind === "single" ? source.layout.host : null;
        return [out.start - join, out.end - join, who, from];
      })
      .filter(([, , who]) => who !== null);
  };

  it("goes on with the host before the cut, in what was cut out, and then changes", () => {
    expect(around(0)).toEqual([
      [-50, 0, "josh", 950],
      [0, 50, "ian", 1100],
    ]);
    expect(around(12)).toEqual([
      [-50, 0, "josh", 950],
      // His own next frames: no jump.
      [0, 12, "josh", 1000],
      [12, 62, "ian", 1112],
    ]);
  });

  it("brings the host after the cut in early, from just before it ends", () => {
    expect(around(-12)).toEqual([
      [-62, -12, "josh", 938],
      [-12, 0, "ian", 1088],
      [0, 50, "ian", 1100],
    ]);
  });

  it("goes no further than the cut is long, and not at a bumper or into another part", () => {
    expect(around(500)[1]).toEqual([0, 100, "josh", 1000]);
    const changesAt = (decisions: Decision[]) =>
      derive(episode, decisions).shots.filter(
        ({ source }) => source.kind === "hosts" && source.plays !== undefined,
      );
    expect(changesAt([show(0, 3500), made(12, 2900, 3100)])).toEqual([]);
    for (const offset of [12, -12]) {
      const bumper = segment("s", 1100, { video: media("/v.mp4", 48) });
      expect(changesAt([show(0, 3000), made(offset), bumper])).toEqual([]);
    }
  });

  test.prop([
    aScenario,
    fc.array(fc.integer({ min: -40, max: 40 }), { minLength: 20, maxLength: 20 }),
  ])("changes no sound, no length and no place of anything in the show", (given, offsets) => {
    const moved = given.decisions.map((decision, index) => {
      const offset = offsets[index % offsets.length]!;
      return decision.kind === "cut" && decision.cover !== null && offset !== 0
        ? { ...decision, cover: { ...decision.cover, offset } }
        : decision;
    });
    const plain = derive(given.episode, given.decisions);
    const timeline = derive(given.episode, moved);
    expect(timeline.frames).toBe(plain.frames);
    expect(timeline.sounds).toEqual(plain.sounds);
    expect(timeline.markers).toEqual(plain.markers);
    for (const shot of timeline.shots) {
      for (const out of [shot.out.start, shot.out.end - 1]) {
        expect(outToSource(given.episode, timeline, out)).toBe(
          outToSource(given.episode, plain, out),
        );
      }
      if (shot.source.kind !== "hosts") continue;
      const part = given.episode.parts.find(
        ({ id }) => id === (shot.source as { part: string }).part,
      )!;
      expect(shot.source.start).toBeGreaterThanOrEqual(0);
      expect(shot.source.start + lengthOf(shot.out)).toBeLessThanOrEqual(part.frames);
    }
  });
});

describe("derive, for decisions that may be wrong", () => {
  test.prop([aMutatedScenario])("refuses exactly what parseDecisions refuses", (given) => {
    const { episode, mutated } = given;
    let refusal: string | null = null;
    try {
      parseDecisions(mutated, episode);
    } catch (error) {
      refusal = (error as Error).message;
    }
    if (refusal === null) {
      expect(derive(episode, mutated).frames).toBeGreaterThan(0);
    } else {
      expect(() => derive(episode, mutated)).toThrow(`assertion failed`);
      expect(() => derive(episode, mutated)).toThrow(refusal);
    }
  });
});

describe("derive, with the show's numbers", () => {
  const twoUp = { kind: "twoUp" } as const;

  it("puts the opening after a 328-frame cold open and the show after the opening", () => {
    const episode = episodeOf([{ frames: 5000 }]);
    const timeline = derive(episode, [coldOpen(0, 328), show(328, 5000)]);
    expect(timeline.shots.map((shot) => [shot.out.start, shot.source.kind])).toEqual([
      [0, "hosts"],
      [328, "clip"],
      [745, "hosts"],
      [745 + 4672, "clip"],
    ]);
    expect(timeline.shots[1]!.source).toEqual({
      kind: "clip",
      media: episode.assets.opening,
      start: 0,
    });
    expect(timeline.sounds).toContainEqual({
      out: { start: 328, end: 857 },
      source: { kind: "file", media: episode.assets.opening, start: 0 },
      gainDb: 0,
      role: "opening",
      decision: null,
    });
    expect(timeline.markers).toEqual([
      { decision: "cold", kind: "coldOpen", out: 0 },
      { decision: "show", kind: "show", out: 745 },
    ]);
    expect(timeline.frames).toBe(328 + 417 + 4672 + 295);
  });

  it("covers a cut across the part boundary with one host from each part", () => {
    const episode = episodeOf([{ frames: 1000 }, { frames: 800 }]);
    const timeline = derive(episode, [show(0, 1800), cut("c", 900, 1100, cover("ian", "josh"))]);
    const hosts = (out: Range, part: string, start: Frame, layout: unknown, decision: unknown) => {
      return { out, source: { kind: "hosts", part, start, layout }, decision };
    };
    expect(timeline.shots.slice(1, -1)).toEqual([
      hosts({ start: 417, end: 1217 }, "pt1", 0, twoUp, null),
      hosts({ start: 1217, end: 1317 }, "pt1", 800, { kind: "single", host: "ian" }, "c"),
      hosts({ start: 1317, end: 1417 }, "pt2", 100, { kind: "single", host: "josh" }, "c"),
      hosts({ start: 1417, end: 2017 }, "pt2", 200, twoUp, null),
    ]);
    expect(timeline.sounds.filter((sound) => sound.source.kind === "host")).toEqual(
      [
        [{ start: 417, end: 1317 }, "pt1", 0] as const,
        [{ start: 1317, end: 2017 }, "pt2", 100] as const,
      ].flatMap(([out, part, start]) =>
        HOSTS.map((host) => ({
          out,
          source: { kind: "host", part, host, start },
          gainDb: 0,
          role: "host",
          decision: null,
        })),
      ),
    );
    expect(timeline.markers).toContainEqual({ decision: "c", kind: "cut", out: 1317 });
  });

  it("splits the picture at a part boundary and the sound with it", () => {
    const episode = episodeOf([{ frames: 1000 }, { frames: 800 }]);
    const timeline = derive(episode, [show(0, 1800)]);
    expect(timeline.shots.map((shot) => shot.out.start)).toEqual([0, 417, 1417, 2217]);
    expect(timeline.sounds.filter((sound) => sound.source.kind === "host")).toHaveLength(4);
  });

  it("keeps a cover leg out of the cold open that touches the show, and the other way", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const shotsWith = (made: CutDecision) =>
      derive(episode, [coldOpen(0, 300), show(300, 2000), made]).shots.map((shot) => {
        return [shot.out.start, shot.source.kind, shot.decision];
      });
    expect(shotsWith(cut("first", 300, 400, cover("ian", "josh")))).toEqual([
      [0, "hosts", null],
      [300, "clip", null],
      [717, "hosts", "first"],
      [817, "hosts", null],
      [2317, "clip", null],
    ]);
    expect(shotsWith(cut("last", 200, 300, cover("ian", "josh")))).toEqual([
      [0, "hosts", null],
      [100, "hosts", "last"],
      [200, "clip", null],
      [617, "hosts", null],
      [2317, "clip", null],
    ]);
  });

  it("lets a picture decision win over a cover leg and over a share", () => {
    const episode = episodeOf([{ frames: 2000, shares: [[{ start: 0, end: 2000 }]] }]);
    const timeline = derive(episode, [
      show(0, 2000),
      cut("c", 600, 700, cover("josh", "ian")),
      picture("p", 550, 750, { kind: "twoUp" }),
    ]);
    expect(
      timeline.shots
        .slice(1, -1)
        .map((shot) => [
          shot.out.start,
          shot.source.kind === "hosts" && shot.source.layout.kind,
          shot.decision,
        ]),
    ).toEqual([
      [417, "share", null],
      [917, "single", "c"],
      [967, "twoUp", "p"],
      [1017, "twoUp", "p"],
      [1067, "single", "c"],
      [1117, "share", null],
    ]);
  });

  it("stops the conversation for a bumper, with its music and voice-over", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const video = media("/bumper.mp4", 193);
    const recorded = media("/voice.wav", 120, "audio");
    const timeline = derive(episode, [
      show(0, 2000),
      segment("news", 500, { video, voiceOver: voiceOver(recorded), musicHeadFrames: 140 }),
      segment("mail", 900),
    ]);
    expect(timeline.shots[2]).toEqual({
      out: { start: 917, end: 1110 },
      source: { kind: "clip", media: video, start: 0 },
      decision: "news",
    });
    expect(outToSource(episode, timeline, 1110)).toBe(500);
    const music = episode.assets.transitionMusic;
    const file = (start: Frame, end: Frame, from: unknown, at: Frame, role: SoundRole) => {
      return {
        out: { start, end },
        source: { kind: "file", media: from, start: at },
        gainDb: 0,
        role,
        decision: "news",
      };
    };
    expect(timeline.sounds.filter((sound) => sound.source.kind === "file").slice(1, 4)).toEqual([
      file(917, 1057, music, 7, "music"),
      file(1057, 1185, music, 5322, "sting"),
      file(925, 1045, recorded, 0, "voiceOver"),
    ]);
    expect(timeline.markers).toEqual([
      { decision: "show", kind: "show", out: 417 },
      { decision: "news", kind: "segment", out: 917 },
      { decision: "mail", kind: "segment", out: 1510 },
    ]);
  });

  it("plays the finalized file in place of the recorded one, at the same place", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const video = media("/bumper.mp4", 193);
    const recorded = media("/voice_prepped.wav", 120, "audio");
    const finalized = media("/voice_final.wav", 120, "audio");
    const heard = (voice: VoiceOverOf) =>
      derive(episode, [show(0, 2000), segment("news", 500, { video, voiceOver: voice })])
        .sounds.filter((sound) => sound.role === "voiceOver")
        .map((sound) => [sound.out, sound.source]);
    expect(heard(voiceOver(recorded))).toEqual([
      [
        { start: 925, end: 1045 },
        { kind: "file", media: recorded, start: 0 },
      ],
    ]);
    expect(heard(voiceOver(recorded, { finalized }))).toEqual([
      [
        { start: 925, end: 1045 },
        { kind: "file", media: finalized, start: 0 },
      ],
    ]);
  });

  it("moves a voice-over with its In, its Out and its offset", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const video = media("/bumper.mp4", 193);
    const recorded = media("/voice.wav", 120, "audio");
    const heard = (parts: Partial<VoiceOverOf>) =>
      derive(episode, [
        show(0, 2000),
        segment("news", 500, { video, voiceOver: voiceOver(recorded, parts) }),
      ])
        .sounds.filter((sound) => sound.role === "voiceOver")
        .map((sound) => [sound.out.start, sound.out.end, (sound.source as { start: Frame }).start]);
    // The bumper starts at 917. Whole, 8 frames in.
    expect(heard({})).toEqual([[925, 1045, 0]]);
    // A later In reads later and plays shorter; it does not start later.
    expect(heard({ range: { start: 30, end: 120 } })).toEqual([[925, 1015, 30]]);
    // An earlier Out stops earlier.
    expect(heard({ range: { start: 0, end: 90 } })).toEqual([[925, 1015, 0]]);
    // The offset slides it: at the first frame of the bumper, and on past its end at 1110.
    expect(heard({ offset: 0 })).toEqual([[917, 1037, 0]]);
    expect(heard({ range: { start: 30, end: 90 }, offset: 150 })).toEqual([[1067, 1127, 30]]);
  });

  it("ends a cover leg where a bumper starts", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const timeline = derive(episode, [
      show(0, 2000),
      cut("c", 600, 700, cover("josh", "ian")),
      segment("news", 560, { video: media("/bumper.mp4", 193) }),
      segment("mail", 700, { video: media("/bumper2.mp4", 50) }),
    ]);
    const singles = timeline.shots.filter(
      (shot) => shot.source.kind === "hosts" && shot.source.layout.kind === "single",
    );
    expect(
      singles.map((shot) => [shot.source.kind === "hosts" && shot.source.start, shot.out]),
    ).toEqual([[560, { start: 417 + 560 + 193, end: 417 + 600 + 193 }]]);
  });

  it("splits the 100 frames between two cuts that each ask for 100", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const timeline = derive(episode, [
      show(0, 1000),
      cut("a", 200, 220, cover("josh", "ian")),
      cut("b", 320, 340, cover("josh", "ian")),
    ]);
    expect(
      timeline.shots
        .slice(1, -1)
        .map((shot) => [
          shot.source.kind === "hosts" && shot.source.start,
          shot.source.kind === "hosts" && shot.source.layout,
          shot.decision,
        ]),
    ).toEqual([
      [0, twoUp, null],
      [100, { kind: "single", host: "josh" }, "a"],
      [220, { kind: "single", host: "ian" }, "a"],
      [270, { kind: "single", host: "josh" }, "b"],
      [340, { kind: "single", host: "ian" }, "b"],
      [440, twoUp, null],
    ]);
  });

  it("lets a leg that asks for less than its half leave the rest to the other", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const legs = (after: Frame, before: Frame) => {
      const timeline = derive(episode, [
        show(0, 1000),
        { ...cut("a", 200, 220), cover: cover("josh", "ian", after) },
        { ...cut("b", 320, 340), cover: cover("josh", "ian", before) },
      ]);
      return timeline.shots.flatMap((shot) => {
        if (shot.source.kind !== "hosts" || shot.decision === null) return [];
        const { start } = shot.source;
        return 220 <= start && start < 320 ? [[shot.decision, start, lengthOf(shot.out)]] : [];
      });
    };
    expect(legs(100, 10)).toEqual([
      ["a", 220, 90],
      ["b", 310, 10],
    ]);
    expect(legs(10, 100)).toEqual([
      ["a", 220, 10],
      ["b", 230, 90],
    ]);
    expect(legs(30, 40)).toEqual([
      ["a", 220, 30],
      ["b", 280, 40],
    ]);
  });

  it("keeps the legs and the sounds of a cut whole beside segments without a video", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const timeline = derive(episode, [
      show(0, 2000),
      cut("c", 500, 600, cover("josh", "ian")),
      segment("news", 490),
      segment("mail", 610),
    ]);
    expect(
      timeline.shots
        .slice(1, -1)
        .map((shot) => [shot.out.start, lengthOf(shot.out), shot.decision]),
    ).toEqual([
      [417, 400, null],
      [817, 100, "c"],
      [917, 100, "c"],
      [1017, 1300, null],
    ]);
    expect(timeline.sounds.filter((sound) => sound.source.kind === "host")).toHaveLength(4);
    expect(timeline.markers).toEqual([
      { decision: "show", kind: "show", out: 417 },
      { decision: "news", kind: "segment", out: 907 },
      { decision: "c", kind: "cut", out: 917 },
      { decision: "mail", kind: "segment", out: 927 },
    ]);
  });

  it("plays an opening and a closing shorter than their sounds only as far as they go", () => {
    const source = episodeOf([{ frames: 1000 }]);
    const opening = { ...source.assets.opening, frames: 528 };
    const stock = { ...source.assets.closing, frames: 200 };
    const music = { ...source.assets.transitionMusic, frames: 5449 };
    const assets = { ...source.assets, opening, closing: stock, transitionMusic: music };
    const episode = { ...source, assets };
    const timeline = derive(episode, [
      show(0, 1000),
      segment("news", 500, { video: media("/bumper.mp4", 193) }),
    ]);
    const files = timeline.sounds.flatMap((sound) =>
      sound.source.kind === "file" ? [[sound.out, sound.source.media, sound.source.start]] : [],
    );
    expect(files).toEqual([
      [{ start: 0, end: 528 }, opening, 0],
      [{ start: 917, end: 1066 }, music, 7],
      [{ start: 1066, end: 1193 }, music, 5322],
      [{ start: 1610, end: 1810 }, stock, 0],
    ]);
    expect(timeline.shots.slice(-2)).toEqual([
      {
        out: { start: 1610, end: 1810 },
        source: { kind: "clip", media: stock, start: 0 },
        decision: null,
      },
      { out: { start: 1810, end: 1905 }, source: { kind: "black" }, decision: null },
    ]);
  });

  it("derives 2000 decisions, half of them cuts with covers and half pictures", () => {
    const episode = episodeOf([{ frames: 6000 }]);
    const decisions: Decision[] = [show(0, 6000)];
    for (let index = 0; index < 999; index += 1) {
      decisions.push(cut(`c${index}`, 6 * index + 2, 6 * index + 3, cover("josh", "ian", 2)));
      decisions.push(picture(`p${index}`, 6 * index + 5, 6 * index + 6, twoUp));
    }
    decisions.push(closing());
    expect(decisions).toHaveLength(2000);
    const timeline = derive(episode, decisions);
    expect(timeline.frames).toBe(417 + 6000 - 999 + 295);
    // Each six frames: Josh for two, (the cut), Ian for two, the picture decision.
    expect(timeline.shots.slice(1, 6).map((shot) => [lengthOf(shot.out), shot.decision])).toEqual([
      [2, "c0"],
      [2, "c0"],
      [1, "p0"],
      [2, "c1"],
      [2, "c1"],
    ]);
    expect(timeline.shots).toHaveLength(1 + 999 * 3 + 2);
  });

  it("plays the closing slot's video, then black, under the stock sound", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const video = media("/closing.mp4", 200);
    const recorded = media("/closing.wav", 400, "audio");
    const timeline = derive(episode, [
      show(0, 1000),
      closing({ video, voiceOver: voiceOver(recorded) }),
    ]);
    expect(timeline.shots.slice(-2)).toEqual([
      {
        out: { start: 1417, end: 1617 },
        source: { kind: "clip", media: video, start: 0 },
        decision: "closing",
      },
      { out: { start: 1617, end: 1712 }, source: { kind: "black" }, decision: "closing" },
    ]);
    expect(timeline.sounds.slice(-2)).toEqual([
      {
        out: { start: 1417, end: 1712 },
        source: { kind: "file", media: episode.assets.closing, start: 0 },
        gainDb: 0,
        role: "closing",
        decision: "closing",
      },
      {
        out: { start: 1425, end: 1712 },
        source: { kind: "file", media: recorded, start: 0 },
        gainDb: 0,
        role: "voiceOver",
        decision: "closing",
      },
    ]);
    expect(timeline.markers.at(-1)).toEqual({ decision: "closing", kind: "closing", out: 1417 });
  });

  it("plays the stock closing, unmarked, when nothing was decided about it", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const timeline = derive(episode, [show(0, 1000)]);
    expect(timeline.shots.at(-1)).toEqual({
      out: { start: 1417, end: 1712 },
      source: { kind: "clip", media: episode.assets.closing, start: 0 },
      decision: null,
    });
    expect(timeline.markers.map((marker) => marker.kind)).toEqual(["show"]);
  });

  it("shows a share while it is active, the latest started on top, a short one never", () => {
    const active = (start: Frame, end: Frame) => [{ start, end }];
    const episode = episodeOf([
      { frames: 2000, shares: [active(100, 600), [...active(300, 400), ...active(700, 795)]] },
    ]);
    const timeline = derive(episode, [
      show(0, 2000),
      picture("p", 350, 500, { kind: "single", host: "ian" }),
    ]);
    const share = (id: string) => {
      return { kind: "share", share: id, preset: "overlay", corner: "bottomRight" };
    };
    const layouts = timeline.shots.flatMap((shot) =>
      shot.source.kind === "hosts" ? [[shot.source.start, shot.source.layout, shot.decision]] : [],
    );
    expect(layouts).toEqual([
      [0, twoUp, null],
      [100, share("screenshare1"), null],
      [300, share("screenshare2"), null],
      [350, { kind: "single", host: "ian" }, "p"],
      [500, share("screenshare1"), null],
      [600, twoUp, null],
    ]);
    expect(timeline.markers).toContainEqual({ decision: "p", kind: "picture", out: 767 });
  });

  it("marks a picture decision at its first played frame, or not at all", () => {
    const episode = episodeOf([{ frames: 2000 }]);
    const timeline = derive(episode, [
      show(100, 2000),
      cut("c", 400, 600),
      picture("early", 0, 50, twoUp),
      picture("cut", 450, 500, twoUp),
      picture("late", 500, 700, { kind: "single", host: "josh" }),
    ]);
    expect(timeline.markers.filter((marker) => marker.kind === "picture")).toEqual([
      { decision: "late", kind: "picture", out: 417 + 300 },
    ]);
  });

  it("hides a join of two touching cuts whose covers would show Josh on both sides", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const singles = (decisions: Decision[]) =>
      derive(episode, decisions).shots.flatMap((shot) =>
        shot.source.kind === "hosts" && shot.source.layout.kind === "single"
          ? [[shot.source.start, lengthOf(shot.out), shot.source.layout.host, shot.decision]]
          : [],
      );
    expect(
      singles([
        show(0, 1000),
        cut("a", 200, 220, cover("josh", "ian")),
        cut("b", 220, 240, cover("ian", "josh")),
      ]),
    ).toEqual([
      [100, 100, "josh", "a"],
      [240, 100, "ian", "b"],
    ]);
    // Three in a row: the middle one's cover is never seen.
    expect(
      singles([
        show(0, 1000),
        cut("a", 200, 220, cover("ian", "josh")),
        cut("m", 220, 230, cover("josh", "josh")),
        cut("b", 230, 240, cover("ian", "josh")),
      ]),
    ).toEqual([
      [100, 100, "ian", "a"],
      [240, 100, "josh", "b"],
    ]);
    expect(singles([show(0, 1000), cut("c", 200, 240, cover("josh", "josh"))])).toEqual([
      [100, 100, "josh", "c"],
      [240, 100, "ian", "c"],
    ]);
  });

  it("keeps the after-host of a join that nothing alone comes before", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const hostsAfter = (decisions: Decision[]) =>
      derive(episode, decisions).shots.flatMap((shot) =>
        shot.source.kind === "hosts" && shot.source.layout.kind === "single"
          ? [[shot.source.start, shot.source.layout.host]]
          : [],
      );
    // At the first frame of the show, and after a leg of no frames.
    expect(hostsAfter([show(200, 1000), cut("c", 200, 240, cover("josh", "josh"))])).toEqual([
      [240, "josh"],
    ]);
    const noneBefore = {
      ...cover("josh", "josh", 50),
      before: { host: "josh", frames: 0 },
    } as const;
    expect(hostsAfter([show(0, 1000), cut("c", 200, 240, noneBefore)])).toEqual([[240, "josh"]]);
    // Touching on the source clock, but one ends the cold open and the other starts the show.
    expect(
      hostsAfter([
        coldOpen(0, 220),
        show(220, 1000),
        cut("a", 200, 220, cover("josh", "ian")),
        cut("b", 220, 240, cover("ian", "josh")),
      ]),
    ).toEqual([
      [100, "josh"],
      [240, "josh"],
    ]);
  });

  it("gives frame 220 to the cut before it when the next cut is in the show", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const timeline = derive(episode, [
      coldOpen(0, 221),
      show(221, 1000),
      cut("a", 200, 220, cover("josh", "ian")),
      cut("b", 221, 240, cover("josh", "ian")),
    ]);
    expect(layoutAt(episode, timeline, 220)).toEqual({ kind: "single", host: "ian" });
  });

  it("refuses decisions that parseDecisions would refuse", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    expect(() => derive(episode, [])).toThrow(/assertion failed.*no show/);
    expect(() => derive(episode, [show(0, 1001)])).toThrow(/assertion failed/);
    const relative = segment("s", 10, { video: media("bumper.mp4", 100) });
    expect(() => derive(episode, [show(0, 1000), relative])).toThrow(/assertion failed.*absolute/);
    const silent = { ...media("/voice.wav", 100, "audio"), hasAudio: false };
    const mute = segment("s", 10, { voiceOver: voiceOver(silent) });
    expect(() => derive(episode, [show(0, 1000), mute])).toThrow(/assertion failed.*sound/);
    const negative = segment("s", 10, { video: { ...media("/bumper.mp4", 100), width: -1 } });
    expect(() => derive(episode, [show(0, 1000), negative])).toThrow(
      /assertion failed.*slot\.video\.width/,
    );
    const nul = segment("s", 10, { video: media("/clip\u0000.mp4", 100) });
    expect(() => derive(episode, [show(0, 1000), nul])).toThrow(
      /assertion failed.*control character/,
    );
  });
});
