// Goal: a mute silences one host in its range and changes nothing else: no timing, no picture,
// not the other host. Method: any valid scenario, derived with mutes and without them, and
// compared source frame by source frame.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { audibleRanges, joinedMute, mutedRanges } from "../../src/core/mute.ts";
import { DecisionError, parseDecisions } from "../../src/core/parse.ts";
import { contains, range, type Range } from "../../src/core/time.ts";
import { HOSTS, type Episode, type HostId, type MuteDecision } from "../../src/core/types.ts";
import { aScenario, cut, episodeOf, mute, show } from "./scenario.ts";

const seeds = fc.array(
  fc.record({ host: fc.constantFrom(...HOSTS), start: fc.nat(), length: fc.nat({ max: 60 }) }),
  { minLength: 1, maxLength: 8 },
);
type Seeds = readonly { host: HostId; start: number; length: number }[];
function mutesFrom(all: Seeds, frames: number): MuteDecision[] {
  return all.map(({ host, start, length }, index) => {
    const from = start % frames;
    return mute(`mute-${index}`, host, from, Math.min(frames, from + length + 1));
  });
}

/** Which source frame of each host is heard at each output frame; null where he is silent. */
function heardAt(episode: Episode, timeline: ReturnType<typeof derive>, host: HostId) {
  const at = new Map<number, number>();
  for (const sound of timeline.sounds) {
    const { source, out } = sound;
    if (source.kind !== "host" || source.host !== host) continue;
    const offset = episode.parts.find(({ id }) => id === source.part)!.offset;
    for (const { start, end } of audibleRanges(sound, range(0, timeline.frames)))
      for (let frame = start; frame < end; frame += 1)
        at.set(frame, offset + source.start + frame - out.start);
  }
  return at;
}

test.prop([aScenario, seeds])(
  "silences exactly its host's frames, and moves nothing",
  ({ episode, decisions }, all) => {
    const mutes = mutesFrom(all, episode.frames);
    const plain = derive(episode, decisions);
    const muted = derive(episode, [...decisions, ...mutes]);
    expect(muted.frames).toBe(plain.frames);
    expect(muted.shots).toEqual(plain.shots);
    expect(muted.markers.filter(({ kind }) => kind !== "mute")).toEqual(plain.markers);
    // Each sound is where it was: what looks for a cut's audio finds the same edges.
    const whole = muted.sounds.map((sound) => ({ ...sound, silent: undefined }));
    expect(whole).toEqual(plain.sounds.map((sound) => ({ ...sound, silent: undefined })));
    for (const host of HOSTS) {
      const own = mutes.filter((each) => each.host === host);
      const expected = [...heardAt(episode, plain, host)].filter(
        ([, source]) => !own.some((each) => contains(each.range, source)),
      );
      expect([...heardAt(episode, muted, host)]).toEqual(expected);
    }
  },
);

test.prop([seeds])("a mute joins those of its host that it meets, and only those", (all) => {
  let decisions: MuteDecision[] = [];
  for (const asked of mutesFrom(all, 200)) {
    const before = decisions;
    const { mute: joined, gone } = joinedMute(before, asked);
    decisions = [...before.filter(({ id }) => !gone.includes(id)), joined];
    // What is muted is what was, and what was asked for.
    for (const host of HOSTS)
      expect(mutedRanges(decisions, host)).toEqual(mutedRanges([...before, asked], host));
  }
  // No two of one host are left that could be one.
  for (const host of HOSTS)
    expect(decisions.filter((each) => each.host === host)).toHaveLength(
      mutedRanges(decisions, host).length,
    );
});

describe("a mute", () => {
  const episode = episodeOf([{ frames: 1000 }]);
  const silent = (all: Parameters<typeof derive>[1], host: HostId): Range[] =>
    derive(episode, all).sounds.flatMap((sound) =>
      sound.source.kind === "host" && sound.source.host === host ? (sound.silent ?? []) : [],
    );

  it("across a cut is silent on both sides of the join", () => {
    const all = [show(0, 1000), cut("c", 300, 400), mute("m", "ian", 290, 410)];
    // The opening's picture plays 417 frames first; the cut's join is 300 after it.
    expect(silent(all, "ian")).toEqual([range(707, 717), range(717, 727)]);
    expect(silent(all, "josh")).toEqual([]);
  });

  it("inside a cut is valid, and is nowhere in the show", () => {
    const all = [show(0, 1000), cut("c", 300, 400), mute("m", "ian", 310, 320)];
    expect(silent(all, "ian")).toEqual([]);
    expect(derive(episode, all).markers.map(({ decision }) => decision)).not.toContain("m");
  });

  it("is refused without a frame, past the episode, or of nobody", () => {
    const parse = (value: unknown) => () => parseDecisions([show(0, 1000), value], episode);
    expect(parse(mute("m", "ian", 5, 5))).toThrow('mute "m" has an empty range');
    expect(parse(mute("m", "ian", 5, 1001))).toThrow("reaches past the end of the episode");
    expect(parse({ ...mute("m", "ian", 5, 6), host: "sam" })).toThrow(DecisionError);
    expect(parse(mute("m", "ian", 5, 6))()).toContainEqual(mute("m", "ian", 5, 6));
  });
});
