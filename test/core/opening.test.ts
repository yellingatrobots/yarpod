// Goal: a coding episode opens on its own credits, with its name on their sign.
import { describe, expect, it } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { parseDecisions, parseEpisode } from "../../src/core/parse.ts";
import { coldOpen, episodeOf, opening, show } from "./scenario.ts";

const episode = episodeOf([{ frames: 3000 }]);
const { codingOpening } = episode.assets;

describe("the opening", () => {
  it("plays the coding credits for as long as episode 9 did, their sound on under the show", () => {
    const decisions = [coldOpen(0, 100), show(100, 3000), opening("coding", "Big Pickling")];
    const { shots, sounds, markers, frames } = derive(episode, decisions);
    expect(shots[1]).toEqual({
      out: { start: 100, end: 747 },
      decision: "opening",
      source: {
        kind: "clip",
        media: codingOpening,
        start: 0,
        sign: { text: "Big Pickling", range: { start: 466, end: 636 } },
      },
    });
    expect(sounds.find(({ role }) => role === "opening")).toMatchObject({
      out: { start: 100, end: 887 },
      decision: "opening",
    });
    expect(markers).toContainEqual({ decision: "opening", kind: "opening", out: 100 });
    expect(frames).toBe(100 + 647 + 2900 + 295);
  });

  it("leaves the sign empty without a name, and the show's own credits without a sign", () => {
    for (const chosen of [opening("coding"), opening("show", "Kept")]) {
      const [first] = derive(episode, [show(0, 3000), chosen]).shots;
      expect(first!.source).not.toHaveProperty("sign");
    }
  });

  it("is the same show when the show's own credits are chosen", () => {
    const plain = derive(episode, [show(0, 3000)]);
    const chosen = derive(episode, [show(0, 3000), opening("show", "Kept")]);
    expect(chosen.frames).toBe(plain.frames);
    expect(chosen.shots.map(({ out, source }) => [out, source])).toEqual(
      plain.shots.map(({ out, source }) => [out, source]),
    );
  });

  it.each([
    ["other credits", { ...opening("show"), credits: "none" }, /credits is not one of/],
    ["a name of two lines", opening("coding", "a\nb"), /title has a control character/],
    ["a name past the sign", opening("coding", "x".repeat(81)), /longer than 80 characters/],
  ])("refuses %s", (_name, chosen, message) => {
    expect(() => parseDecisions([show(0, 3000), chosen], episode)).toThrow(message);
  });

  it("is there once, under any name that is free", () => {
    const two = [show(0, 3000), opening("show", "", "one"), opening("coding", "", "two")];
    expect(() => parseDecisions(two, episode)).toThrow(/more than one opening/);
    expect(parseDecisions(two.slice(0, 2), episode)).toHaveLength(2);
  });

  it("is refused where the library has no coding credits, and only then", () => {
    const { codingOpening: _, ...assets } = episode.assets;
    const without = parseEpisode(JSON.parse(JSON.stringify({ ...episode, assets })));
    expect(without.assets.codingOpening).toBeNull();
    expect(() => parseDecisions([show(0, 3000), opening("coding")], without)).toThrow(
      /no hackers_opening_sequence\.mp4/,
    );
    expect(parseDecisions([show(0, 3000), opening("show")], without)).toHaveLength(2);
  });
});
