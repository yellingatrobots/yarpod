// Goal: the defaults are valid starting points, and the clock helpers name the right part.
// Method: examples; the defaults are run through parseDecisions and derive.
import { test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  defaultCover,
  defaultDecisions,
  derive,
  emptySlot,
  outToSource,
  parseDecisions,
  partAt,
  sourceToOut,
} from "../../src/core/index.ts";
import type { Word } from "../../src/core/types.ts";
import { anEpisode, episodeOf, segment, show } from "./scenario.ts";

const word = (start: number): Word => ({ text: "word", start, end: start + 0.2, confidence: 1 });

describe("defaults", () => {
  test.prop([anEpisode])("a new episode plays the whole recording", (episode) => {
    const decisions = defaultDecisions(episode);
    expect(parseDecisions(JSON.parse(JSON.stringify(decisions)), episode)).toEqual(decisions);
    const timeline = derive(episode, decisions);
    expect(timeline.frames).toBe(417 + episode.frames + 295);
    expect(sourceToOut(episode, timeline, 0)).toBe(417);
    expect(outToSource(episode, timeline, 417 + episode.frames - 1)).toBe(episode.frames - 1);
  });

  it("makes a slot with nothing chosen that a segment can hold", () => {
    const episode = episodeOf([{ frames: 1000 }]);
    const decisions = [...defaultDecisions(episode), { ...segment("s", 10), slot: emptySlot() }];
    expect(emptySlot()).toEqual({
      video: null,
      voiceOver: null,
      musicHeadFrames: 149,
      still: null,
      model: null,
      seconds: null,
      stillPrompt: "",
      motionPrompt: "",
    });
    expect(parseDecisions(decisions, episode)).toEqual(decisions);
  });

  it("covers a cut with the host who was talking, then the other", () => {
    // Part 2 starts at frame 1000; the cut at 1240 looks back over frames 1140 to 1240,
    // which is 5.83 to 10 seconds into part 2.
    const episode = episodeOf([
      { frames: 1000, words: { josh: [word(8), word(8.5), word(9)] } },
      { frames: 1000, words: { josh: [word(1), word(2), word(6)], ian: [word(6), word(9.9)] } },
    ]);
    expect(defaultCover(episode, { start: 1240, end: 1300 })).toEqual({
      before: { host: "ian", frames: 100 },
      after: { host: "josh", frames: 100 },
    });
    expect(defaultCover(episode, { start: 240, end: 300 }).before.host).toBe("josh");
  });

  it("puts Josh first when neither host speaks, or both as much", () => {
    const quiet = episodeOf([{ frames: 1000 }]);
    const even = episodeOf([{ frames: 1000, words: { josh: [word(1)], ian: [word(1.5)] } }]);
    for (const [episode, start] of [
      [quiet, 500],
      [quiet, 0],
      [even, 60],
    ] as const) {
      expect(defaultCover(episode, { start, end: start + 10 })).toEqual({
        before: { host: "josh", frames: 100 },
        after: { host: "ian", frames: 100 },
      });
    }
  });
});

describe("clock", () => {
  const episode = episodeOf([{ frames: 1000 }, { frames: 800 }]);

  it("names the part a source frame belongs to", () => {
    expect(partAt(episode, 0)).toEqual({ part: episode.parts[0], frame: 0 });
    expect(partAt(episode, 999)).toEqual({ part: episode.parts[0], frame: 999 });
    expect(partAt(episode, 1000)).toEqual({ part: episode.parts[1], frame: 0 });
    expect(() => partAt(episode, 1800)).toThrow(/past the end/);
  });

  it("has no output frame for what is not in the show, nor a source for the opening", () => {
    const timeline = derive(episode, [show(100, 1700)]);
    expect(sourceToOut(episode, timeline, 99)).toBeNull();
    expect(sourceToOut(episode, timeline, 100)).toBe(417);
    expect(sourceToOut(episode, timeline, 1700)).toBeNull();
    expect(sourceToOut(episode, timeline, 5000)).toBeNull();
    expect(outToSource(episode, timeline, 416)).toBeNull();
    expect(outToSource(episode, timeline, timeline.frames - 1)).toBeNull();
    expect(() => outToSource(episode, timeline, timeline.frames)).toThrow(/past the end/);
  });
});
