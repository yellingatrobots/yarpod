// Goal: the defaults are a valid starting point.
// Method: the defaults of any episode are run through parseDecisions and derive.
import { test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import { defaultDecisions, derive, parseDecisions } from "../../src/core/index.ts";
import { outToSource, sourceToOut } from "./clock.ts";
import { anEpisode } from "./scenario.ts";

describe("defaults", () => {
  test.prop([anEpisode])("a new episode plays the whole recording", (episode) => {
    const decisions = defaultDecisions(episode);
    expect(parseDecisions(JSON.parse(JSON.stringify(decisions)), episode)).toEqual(decisions);
    const timeline = derive(episode, decisions);
    expect(timeline.frames).toBe(417 + episode.frames + 295);
    expect(sourceToOut(episode, timeline, 0)).toBe(417);
    expect(outToSource(episode, timeline, 417 + episode.frames - 1)).toBe(episode.frames - 1);
  });
});
