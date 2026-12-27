// Goal: at every join each host's audio stops and starts where his own Stop and Start put it,
// in sync with the picture, on one track, and shortened where it does not fit
// (docs/design/cut-audio.md). With every value 0 the hosts' sounds are what they were.
// Method: properties over generated scenarios, checked against runs worked out from the
// decisions alone; then examples a reader would look for.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { derive } from "../../src/core/derive.ts";
import { lengthOf, overlaps } from "../../src/core/time.ts";
import type { Frame, Range } from "../../src/core/time.ts";
import { HOSTS } from "../../src/core/types.ts";
import type {
  CutAudio,
  CutDecision,
  Decision,
  Episode,
  HostId,
  Sound,
  Timeline,
} from "../../src/core/types.ts";
import {
  aCutAudio,
  aScenario,
  coldOpen,
  cut,
  episodeOf,
  fitCutAudio,
  media,
  openingFrames,
  segment,
  show,
} from "./scenario.ts";

type Kind<K extends Decision["kind"]> = Extract<Decision, { kind: K }>;

function ofKind<K extends Decision["kind"]>(decisions: readonly Decision[], kind: K): Kind<K>[] {
  return decisions.filter((decision): decision is Kind<K> => decision.kind === kind);
}

function inside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** The decisions with every cut's audio where the picture is cut. */
function atZero(decisions: readonly Decision[]): Decision[] {
  return decisions.map((decision) =>
    decision.kind === "cut" ? { ...decision, audio: defaultCutAudio() } : decision,
  );
}

/**
 * Source frames that play one after the other with nothing between them: no cut, no bumper
 * and no edge of the show or the cold open. `out` is the output range they play at.
 */
interface Run {
  readonly container: Range;
  readonly source: Range;
  readonly out: Range;
}

/** A bumper as it plays: the source frame its segment is at, and the output range of its video. */
interface Bumper {
  readonly at: Frame;
  readonly out: Range;
}

/** The runs in output order: arithmetic on the decisions, without the timeline. */
function runsOf(decisions: readonly Decision[]): Run[] {
  return playedOf(decisions).runs;
}

/** The runs and the bumpers, each in output order. */
function playedOf(decisions: readonly Decision[]): { runs: Run[]; bumpers: Bumper[] } {
  const cuts = ofKind(decisions, "cut").toSorted((a, b) => a.range.start - b.range.start);
  const runs: Run[] = [];
  const bumpers: Bumper[] = [];
  let out = 0;
  const play = (container: Range, range: Range): void => {
    let cursor = range.start;
    const keep = (end: Frame): void => {
      if (cursor < end) {
        runs.push({ container, source: { start: cursor, end }, out: range2(out, end - cursor) });
        out += end - cursor;
      }
    };
    for (const made of cuts) {
      if (!inside(made.range, range)) continue;
      keep(made.range.start);
      cursor = made.range.end;
    }
    keep(range.end);
  };
  const cold = ofKind(decisions, "coldOpen")[0];
  if (cold !== undefined) play(cold.range, cold.range);
  out += openingFrames(decisions);
  const whole = ofKind(decisions, "show")[0]!.range;
  let cursor = whole.start;
  for (const made of ofKind(decisions, "segment").toSorted((a, b) => a.at - b.at)) {
    if (made.slot.video === null) continue;
    play(whole, { start: cursor, end: made.at });
    bumpers.push({ at: made.at, out: range2(out, made.slot.video.frames) });
    out += made.slot.video.frames;
    cursor = made.at;
  }
  play(whole, { start: cursor, end: whole.end });
  return { runs, bumpers };
}

function range2(start: Frame, frames: Frame): Range {
  return { start, end: start + frames };
}

/**
 * The hosts' sounds as derive made them before a cut had audio of its own: both hosts over
 * every run, a sound for each part the run touches.
 */
function soundsBefore(episode: Episode, decisions: readonly Decision[]): Sound[] {
  const sounds: Sound[] = [];
  for (const run of runsOf(decisions)) {
    for (const part of episode.parts) {
      const start = Math.max(run.source.start, part.offset);
      const end = Math.min(run.source.end, part.offset + part.frames);
      if (start >= end) continue;
      for (const host of HOSTS) {
        sounds.push({
          out: range2(run.out.start + (start - run.source.start), end - start),
          source: { kind: "host", part: part.id, host, start: start - part.offset },
          gainDb: 0,
          role: "host",
          decision: null,
        });
      }
    }
  }
  return sounds;
}

/** The touching cuts of a run's own container that end where it starts, or start where it ends. */
interface Join {
  readonly first: CutDecision;
  readonly last: CutDecision;
}

function joinAt(decisions: readonly Decision[], run: Run, side: "before" | "after"): Join | null {
  const cuts = ofKind(decisions, "cut").filter((made) => inside(made.range, run.container));
  const next = (frame: Frame): CutDecision | undefined =>
    cuts.find((made) => (side === "before" ? made.range.end : made.range.start) === frame);
  const chain: CutDecision[] = [];
  let frame = side === "before" ? run.source.start : run.source.end;
  for (let made = next(frame); made !== undefined; made = next(frame)) {
    chain.push(made);
    frame = side === "before" ? made.range.start : made.range.end;
  }
  if (chain.length === 0) return null;
  return side === "before"
    ? { first: chain.at(-1)!, last: chain[0]! }
    : { first: chain[0]!, last: chain.at(-1)! };
}

interface Heard {
  readonly out: Range;
  /** Source clock. */
  readonly source: Range;
}

/** One host's sounds in output order, each inside its part. */
function heardBy(episode: Episode, timeline: Timeline, host: HostId): Heard[] {
  const heard: Heard[] = [];
  for (const sound of timeline.sounds) {
    if (sound.source.kind !== "host" || sound.source.host !== host) continue;
    const { part: id, start } = sound.source;
    const part = episode.parts.find((candidate) => candidate.id === id)!;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start + lengthOf(sound.out)).toBeLessThanOrEqual(part.frames);
    expect(lengthOf(sound.out)).toBeGreaterThan(0);
    heard.push({ out: sound.out, source: range2(part.offset + start, lengthOf(sound.out)) });
  }
  return heard.toSorted((a, b) => a.out.start - b.out.start);
}

/** No two sounds of one host share an output frame. */
function expectOneTrack(episode: Episode, timeline: Timeline): void {
  for (const host of HOSTS) {
    let end = 0;
    for (const sound of heardBy(episode, timeline, host)) {
      expect(sound.out.start).toBeGreaterThanOrEqual(end);
      end = sound.out.end;
    }
  }
}

/** The host sounds of the cold open: it plays first, so they are the ones before its last frame. */
function coldOpenSounds(decisions: readonly Decision[], timeline: Timeline): Sound[] {
  const cold = ofKind(decisions, "coldOpen")[0];
  if (cold === undefined) return [];
  const removed = ofKind(decisions, "cut")
    .filter((made) => inside(made.range, cold.range))
    .reduce((frames, made) => frames + lengthOf(made.range), 0);
  const end = lengthOf(cold.range) - removed;
  return timeline.sounds.filter((sound) => isHost(sound) && sound.out.end <= end);
}

/**
 * How a bumper's frames go to what a host runs on with over its head and to what he comes
 * in early with under its tail, as cover legs share a stretch (docs/design/cut-audio.md):
 * each what he asks for when both fit; otherwise the head its half, rounded down, or what
 * the tail leaves when that is more, and the tail the rest.
 */
function bumperShares(
  frames: Frame,
  asks: { readonly head: Frame; readonly tail: Frame },
): { readonly head: Frame; readonly tail: Frame } {
  const head = Math.min(asks.head, Math.max(Math.floor(frames / 2), frames - asks.tail));
  return { head, tail: Math.min(asks.tail, frames - head) };
}

/**
 * Whether a sound over a bumper is what `host` runs on with from the join there, and
 * whether it is what he comes in early with: each in sync, and inside his share.
 */
function overBumper(join: Join, host: HostId, bumper: Bumper, sound: Heard): boolean[] {
  const shares = bumperShares(lengthOf(bumper.out), {
    head: Math.max(join.first.audio[host].in, 0),
    tail: Math.max(-join.last.audio[host].out, 0),
  });
  const ranOn =
    sound.out.end <= bumper.out.start + shares.head &&
    inside(sound.source, join.first.range) &&
    sound.source.start - join.first.range.start === sound.out.start - bumper.out.start;
  const cameIn =
    sound.out.start >= bumper.out.end - shares.tail &&
    inside(sound.source, join.last.range) &&
    join.last.range.end - sound.source.end === bumper.out.end - sound.out.end;
  return [ranOn, cameIn];
}

/**
 * Every host sound lies inside one run on the output clock, or over one bumper, so it
 * crosses no cut, no edge of a bumper and no edge of the show, and is one of three things.
 * The run's own audio, where the picture's mapping puts it. What the join before the run
 * removed, where the picture before that join would put it were the cut not there: source
 * `s + k` at `J + k`. Or what the join after the run removed, where the picture after it
 * would: source `e - k` at `J - k`. At a join where a bumper plays the last two are heard
 * over the bumper and never in a run: from its first frame on for the host's share of the
 * bumper, and up to its last for his share. The two shares have no frame in common, so a
 * sound over a bumper is one or the other, also where the join removed as many frames as
 * the bumper has and both would put the same source frame at the same output frame.
 * Bumpers are the show's, so never at a join of the cold open, whatever source frame the
 * show starts at.
 */
function expectInSync(episode: Episode, decisions: readonly Decision[], timeline: Timeline): void {
  const { runs, bumpers } = playedOf(decisions);
  const videoAts = new Set(
    ofKind(decisions, "segment")
      .filter((made) => made.slot.video !== null)
      .map((made) => made.at),
  );
  const whole = ofKind(decisions, "show")[0]!.range;
  const bumperAt = (run: Run, frame: Frame): boolean =>
    run.container === whole && videoAts.has(frame);
  for (const host of HOSTS) {
    for (const sound of heardBy(episode, timeline, host)) {
      const bumper = bumpers.find((candidate) => inside(sound.out, candidate.out));
      if (bumper !== undefined) {
        // The run after a bumper starts at the frame its segment is at.
        const next = runs.find((run) => run.container === whole && run.source.start === bumper.at);
        expect(next, `the show goes on after the bumper at ${bumper.at}`).toBeDefined();
        const join = joinAt(decisions, next!, "before");
        // Without a join there, nothing was removed that he could be heard with.
        const kinds = join === null ? [] : overBumper(join, host, bumper, sound);
        expect(
          kinds.filter(Boolean),
          `${host} at ${sound.out.start} plays source ${sound.source.start} in sync over a bumper`,
        ).toHaveLength(1);
        continue;
      }
      const run = runs.find((candidate) => inside(sound.out, candidate.out));
      expect(run, `a sound at ${sound.out.start} is inside one run`).toBeDefined();
      const before = joinAt(decisions, run!, "before");
      const after = joinAt(decisions, run!, "after");
      const own =
        inside(sound.source, run!.source) &&
        sound.source.start - run!.source.start === sound.out.start - run!.out.start;
      const ranOn =
        before !== null &&
        !bumperAt(run!, run!.source.start) &&
        inside(sound.source, before.first.range) &&
        sound.source.start - before.first.range.start === sound.out.start - run!.out.start;
      const cameIn =
        after !== null &&
        !bumperAt(run!, after.last.range.end) &&
        inside(sound.source, after.last.range) &&
        after.last.range.end - sound.source.end === run!.out.end - sound.out.end;
      expect(
        [own, ranOn, cameIn].filter(Boolean),
        `${host} at ${sound.out.start} plays source ${sound.source.start} in sync`,
      ).toHaveLength(1);
    }
  }
}

/**
 * A host is silent in a run only where his audio says so: his own audio of the run is heard
 * from no later than the `out` of the join before it and to no earlier than the `in` of
 * the join after it, as one piece.
 */
function expectSilentOnlyWhereAsked(
  episode: Episode,
  decisions: readonly Decision[],
  timeline: Timeline,
): void {
  for (const run of runsOf(decisions)) {
    const before = joinAt(decisions, run, "before");
    const after = joinAt(decisions, run, "after");
    for (const host of HOSTS) {
      const from = run.out.start + Math.max(before?.last.audio[host].out ?? 0, 0);
      const until = run.out.end + Math.min(after?.first.audio[host].in ?? 0, 0);
      if (from >= until) continue;
      const own = heardBy(episode, timeline, host).filter(
        (sound) =>
          inside(sound.out, run.out) &&
          inside(sound.source, run.source) &&
          overlaps(sound.out, { start: from, end: until }),
      );
      expect(own.length).toBeGreaterThan(0);
      expect(own[0]!.out.start).toBeLessThanOrEqual(from);
      expect(own.at(-1)!.out.end).toBeGreaterThanOrEqual(until);
      for (const [index, sound] of own.entries()) {
        if (index > 0) expect(sound.out.start).toBe(own[index - 1]!.out.end);
      }
    }
  }
}

const isHost = (sound: Sound): boolean => sound.role === "host";

/** A cold open that ends where the show starts, a cut at its last frames, bumpers in the show. */
const aColdOpenBesideBumpers = fc
  .record({
    frames: fc.integer({ min: 1, max: 120 }),
    seed: aCutAudio,
    atStart: fc.boolean(),
    later: fc.uniqueArray(fc.integer({ min: 301, max: 999 }), { maxLength: 3 }),
    videoFrames: fc.integer({ min: 1, max: 300 }),
  })
  .map(({ frames, seed, atStart, later, videoFrames }) => {
    const audio = { josh: fitCutAudio(seed.josh, frames), ian: fitCutAudio(seed.ian, frames) };
    const video = media("/bumper.mp4", videoFrames);
    const ats = [...(atStart ? [300] : []), ...later];
    const decisions: Decision[] = [
      coldOpen(0, 300),
      show(300, 1000),
      cut("last", 300 - frames, 300, null, audio),
      ...ats.map((at) => segment(`segment${at}`, at, { video })),
    ];
    return { episode: episodeOf([{ frames: 1000 }]), decisions };
  });

describe("derive, a cut's audio for each host", () => {
  test.prop([aScenario])(
    "with every cut's audio at 0 both hosts are heard over every run, as before",
    (given) => {
      const { episode, decisions } = given;
      const zeroed = atZero(decisions);
      expect(derive(episode, zeroed).sounds.filter(isHost)).toEqual(soundsBefore(episode, zeroed));
    },
  );

  test.prop([aScenario])(
    "a cut's audio changes no picture, no marker and no sound but the hosts'",
    (given) => {
      const { episode, decisions } = given;
      const timeline = derive(episode, decisions);
      const plain = derive(episode, atZero(decisions));
      expect(timeline.frames).toBe(plain.frames);
      expect(timeline.shots).toEqual(plain.shots);
      expect(timeline.markers).toEqual(plain.markers);
      const others = (sounds: readonly Sound[]) => sounds.filter((sound) => !isHost(sound));
      expect(others(timeline.sounds)).toEqual(others(plain.sounds));
    },
  );

  test.prop([aScenario])(
    "every host sound is in sync with the picture on one side of a join",
    (given) => {
      const { episode, decisions } = given;
      expectInSync(episode, decisions, derive(episode, decisions));
    },
  );

  test.prop([aScenario])("no two sounds of one host overlap", (given) => {
    expectOneTrack(given.episode, derive(given.episode, given.decisions));
  });

  test.prop([aScenario])("a host is silent only where his In or his Out says so", (given) => {
    const { episode, decisions } = given;
    expectSilentOnlyWhereAsked(episode, decisions, derive(episode, decisions));
  });

  test.prop([fc.oneof(aScenario, aColdOpenBesideBumpers)])(
    "the show's bumpers change no sound of the cold open",
    (given) => {
      const { episode, decisions } = given;
      const without = decisions.filter((decision) => decision.kind !== "segment");
      expect(coldOpenSounds(decisions, derive(episode, decisions))).toEqual(
        coldOpenSounds(without, derive(episode, without)),
      );
    },
  );

  test.prop([fc.integer({ min: 1, max: 300 }), aCutAudio])(
    "at a lone cut each host is heard up to J + in and from J + out, as asked",
    (frames, seed) => {
      const episode = episodeOf([{ frames: 3000 }]);
      const audio = { josh: fitCutAudio(seed.josh, frames), ian: fitCutAudio(seed.ian, frames) };
      // Offsets that fit: the far ones of the seed would be shortened.
      fc.pre(HOSTS.every((host) => audio[host].in >= -1000 && audio[host].out <= 1000));
      const end = 1000 + frames;
      const timeline = derive(episode, [show(0, 3000), cut("c", 1000, end, null, audio)]);
      const join = 417 + 1000;
      for (const host of HOSTS) {
        // One comparison for each host, not one for each frame: 6000 frames a run is
        // slow enough frame by frame to pass the test's time limit on a busy machine.
        const heard = new Map<Frame, Frame>();
        const heardTwice: Frame[] = [];
        for (const sound of heardBy(episode, timeline, host)) {
          for (let out = sound.out.start; out < sound.out.end; out += 1) {
            if (heard.has(out)) heardTwice.push(out);
            heard.set(out, sound.source.start + (out - sound.out.start));
          }
        }
        expect(heardTwice, `${host} is heard twice`).toEqual([]);
        const asked = new Map<Frame, Frame>();
        for (let out = 417; out < 417 + 3000 - frames; out += 1) {
          if (out < join + audio[host].in) asked.set(out, out - 417);
          else if (out >= join + audio[host].out) asked.set(out, end + (out - join));
        }
        expect(asked.size).toBe(3000 - frames - (audio[host].out - audio[host].in));
        expect(
          [...heard].toSorted(([a], [b]) => a - b),
          host,
        ).toEqual([...asked]);
      }
    },
  );

  const anExtreme = (frames: Frame) =>
    fc
      .constantFrom<CutAudio>(
        { in: frames, out: frames },
        { in: frames, out: 100_000 },
        { in: -100_000, out: -frames },
        { in: -frames, out: -frames },
        { in: -100_000, out: 100_000 },
        { in: 0, out: 0 },
      )
      .chain((josh) =>
        fc
          .constantFrom<CutAudio>(
            { in: frames, out: frames },
            { in: -frames, out: -frames },
            { in: -100_000, out: 100_000 },
          )
          .map((ian) => ({ josh, ian })),
      );
  test.prop([
    fc.integer({ min: 0, max: 3 }),
    fc.array(anExtreme(40), { minLength: 7, maxLength: 7 }),
    fc.boolean(),
  ])(
    "offsets as large as allowed are shortened beside a cut, a bumper and each edge, never refused",
    (gap, audios, withColdOpen) => {
      const episode = episodeOf([{ frames: 1500 }, { frames: 1500 }]);
      const video = media("/bumper.mp4", 193);
      const at = (index: number, start: Frame) =>
        cut(`c${index}`, start, start + 40, null, audios[index]!);
      const decisions: Decision[] = [
        ...(withColdOpen ? [coldOpen(0, 100)] : []),
        show(100, 2900),
        // At the first frame of the show and at its last.
        at(0, 100),
        at(1, 2860),
        // Two cuts that touch, or have at most three frames between them.
        at(2, 1000),
        at(3, 1040 + gap),
        // Across the part boundary, a bumper two frames after it.
        at(4, 1480),
        segment("soon", 1522, { video }),
        // A bumper at its Out, and one three frames before its In.
        at(5, 2000),
        segment("atOut", 2040, { video }),
        segment("near", 2397, { video }),
        at(6, 2400),
      ];
      const timeline = derive(episode, decisions);
      expectInSync(episode, decisions, timeline);
      expectOneTrack(episode, timeline);
      expectSilentOnlyWhereAsked(episode, decisions, timeline);
      expect(timeline.shots).toEqual(derive(episode, atZero(decisions)).shots);
    },
  );
});

describe("derive, a cut's audio, in examples", () => {
  const episode = episodeOf([{ frames: 1000 }]);
  const zero = { in: 0, out: 0 };
  /** One host's sounds as [first output frame, end, first source frame]. */
  const heard = (decisions: Decision[], host: HostId) =>
    heardBy(episode, derive(episode, decisions), host).map((sound) => [
      sound.out.start,
      sound.out.end,
      sound.source.start,
    ]);
  // The show starts at output 417, so the join of a cut at 400 is at 817.
  const whole = [
    [417, 817, 0],
    [817, 1317, 500],
  ];

  it("brings Ian in 12 frames late while Josh is heard from the join", () => {
    const audio = { josh: zero, ian: { in: 0, out: 12 } };
    const decisions = [show(0, 1000), cut("c", 400, 500, null, audio)];
    expect(heard(decisions, "josh")).toEqual(whole);
    expect(heard(decisions, "ian")).toEqual([
      [417, 817, 0],
      [829, 1317, 512],
    ]);
  });

  it("lets Josh run on 6 frames over the join with what the cut removed", () => {
    const audio = { josh: { in: 6, out: 6 }, ian: zero };
    const decisions = [show(0, 1000), cut("c", 400, 500, null, audio)];
    expect(heard(decisions, "josh")).toEqual([
      [417, 817, 0],
      [817, 823, 400],
      [823, 1317, 506],
    ]);
    expect(heard(decisions, "ian")).toEqual(whole);
  });

  it("stops Ian 5 frames early and brings him in 3 frames early with the end of the cut", () => {
    const audio = { josh: zero, ian: { in: -5, out: -3 } };
    const decisions = [show(0, 1000), cut("c", 400, 500, null, audio)];
    expect(heard(decisions, "ian")).toEqual([
      [417, 812, 0],
      [814, 817, 497],
      [817, 1317, 500],
    ]);
  });

  it("reads two cuts that touch as one join: the first one's in, the last one's out", () => {
    const first = cut("a", 400, 450, null, { josh: { in: -8, out: 30 }, ian: zero });
    const last = cut("b", 450, 500, null, { josh: { in: -40, out: 10 }, ian: zero });
    expect(heard([show(0, 1000), first, last], "josh")).toEqual([
      [417, 809, 0],
      [827, 1317, 510],
    ]);
  });

  it("lets neither side of a join of two cuts cross the other: run-on and early entry meet at the join", () => {
    const first = cut("a", 400, 450, null, { josh: { in: 5, out: 5 }, ian: zero });
    const last = cut("b", 450, 500, null, { josh: { in: -3, out: -3 }, ian: zero });
    expect(heard([show(0, 1000), first, last], "josh")).toEqual(whole);
  });

  it("shares the 10 frames between two cuts as cover legs do: 5 silent after, 5 before", () => {
    const late = { josh: { in: 0, out: 100 }, ian: zero };
    const early = { josh: { in: -100, out: 0 }, ian: zero };
    const decisions = [
      show(0, 1000),
      cut("a", 400, 500, null, late),
      cut("b", 510, 600, null, early),
    ];
    expect(heard(decisions, "josh")).toEqual([
      [417, 817, 0],
      [827, 1227, 600],
    ]);
    // Asking for less than half leaves the rest: silent 2 after, then heard for 8.
    const little = { josh: { in: 0, out: 2 }, ian: zero };
    expect(
      heard([show(0, 1000), cut("a", 400, 500, null, little), cut("b", 510, 600)], "josh"),
    ).toEqual([
      [417, 817, 0],
      [819, 827, 502],
      [827, 1227, 600],
    ]);
  });

  it("plays what a cut removed over the bumper at its join: at its head and under its tail", () => {
    const audio = { josh: { in: 6, out: 6 }, ian: { in: -4, out: -4 } };
    const decisions = [
      show(0, 1000),
      cut("c", 400, 500, null, audio),
      segment("news", 500, { video: media("/bumper.mp4", 193) }),
    ];
    // The bumper plays from 817 to 1010. Josh runs on over its first 6 frames, and still
    // comes in 6 frames late after it.
    expect(heard(decisions, "josh")).toEqual([
      [417, 817, 0],
      [817, 823, 400],
      [1016, 1510, 506],
    ]);
    // Ian still stops 4 frames early, and comes in under its last 4 frames.
    expect(heard(decisions, "ian")).toEqual([
      [417, 813, 0],
      [1006, 1010, 496],
      [1010, 1510, 500],
    ]);
  });

  it("brings Ian in early at the cold open's last cut, also when a bumper opens the show", () => {
    const audio = { josh: zero, ian: { in: -4, out: -4 } };
    const decisions = [
      coldOpen(0, 300),
      show(300, 1000),
      cut("c", 200, 300, null, audio),
      segment("news", 300, { video: media("/bumper.mp4", 193) }),
    ];
    // The cold open is output 0 to 200; the opening follows it, the bumper is at 617.
    expect(heard(decisions, "ian")).toEqual([
      [0, 196, 0],
      [196, 200, 296],
      [810, 1510, 300],
    ]);
  });

  it("runs on across a part boundary inside the cut as a sound from each part", () => {
    const parts = episodeOf([{ frames: 500 }, { frames: 500 }]);
    const audio = { josh: { in: 20, out: 20 }, ian: zero };
    const timeline = derive(parts, [show(0, 1000), cut("c", 490, 600, null, audio)]);
    const josh = timeline.sounds.filter(
      (sound) => sound.source.kind === "host" && sound.source.host === "josh",
    );
    expect(josh.map((sound) => [sound.out, sound.source])).toEqual([
      [
        { start: 417, end: 907 },
        { kind: "host", part: "pt1", host: "josh", start: 0 },
      ],
      [
        { start: 907, end: 917 },
        { kind: "host", part: "pt1", host: "josh", start: 490 },
      ],
      [
        { start: 917, end: 927 },
        { kind: "host", part: "pt2", host: "josh", start: 0 },
      ],
      [
        { start: 927, end: 1307 },
        { kind: "host", part: "pt2", host: "josh", start: 120 },
      ],
    ]);
  });
});
