// Goal: the order of a host's two recordings is found from who talks when, and never guessed.
// Method: made conversations for the rule; episode 31, whose order was read in its words, for the sound.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { firstOf, levelsOf, talkingOf } from "../../src/ingest/order.ts";
import { EP31 } from "../recordings.ts";

/** One value per window, from stretches of `[talks, windows]`. */
const talk = (...stretches: [0 | 1, number][]): Uint8Array =>
  Uint8Array.from(stretches.flatMap(([talks, windows]) => Array<number>(windows).fill(talks)));

describe("firstOf", () => {
  const early = talk([1, 300], [0, 100], [1, 200]);
  const late = talk([0, 150], [1, 50], [0, 100]);
  const other = talk([0, 300], [1, 100], [0, 200], [1, 20], [1, 150], [0, 50], [1, 100]);

  it("puts first the one that leaves the other host his turns, whichever way they are given", () => {
    expect(firstOf([early, late], other)).toBe(0);
    expect(firstOf([late, early], other)).toBe(1);
  });

  it("does not choose when nothing tells them apart", () => {
    expect(firstOf([early, early], other)).toBeNull();
    expect(firstOf([talk([0, 300]), talk([0, 200])], other)).toBeNull();
  });
});

const pt1 = join(EP31, "pt1");
const sound = (host: string, number: number) =>
  join(pt1, `riverside_${host}_raw-audio_yelling_at robots s_${number}.wav`);

describe.skipIf(!existsSync(sound("josh", 9282)))("episode 31 (skipped without its files)", () => {
  it("finds that the long file came first", async () => {
    const levels = [sound("josh", 2561), sound("josh", 9282), sound("foz", 5573)].map(levelsOf);
    const [late, early, other] = (await Promise.all(levels)).map(talkingOf);
    expect(firstOf([late!, early!], other!)).toBe(1);
  }, 60_000);
});
