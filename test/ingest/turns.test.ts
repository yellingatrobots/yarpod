// Goal: turns hold every word once, in order, and an interjection does not split a turn.
// Method: properties over arbitrary transcripts in one or two parts, then the cases by hand.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { Episode, HostId, Media, Part, Word } from "../../src/core/types.ts";
import { turnsOf } from "../../src/ingest/turns.ts";

const media: Media = {
  path: "/x.mov",
  frames: 0,
  width: 1280,
  height: 720,
  hasVideo: true,
  hasAudio: true,
};

function episodeOf(parts: { frames: number; josh: Word[]; ian: Word[] }[]): Episode {
  let offset = 0;
  const made: Part[] = parts.map((part, index) => {
    const take = (host: HostId, words: Word[]) => ({ host, media, words, bleeps: [], away: [] });
    const result: Part = {
      id: `pt${index + 1}`,
      offset,
      frames: part.frames,
      takes: { josh: take("josh", part.josh), ian: take("ian", part.ian) },
      shares: [],
      claps: [],
    };
    offset += part.frames;
    return result;
  });
  return {
    number: 1,
    dir: "/episode",
    frames: offset,
    parts: made,
    assets: { opening: media, codingOpening: null, closing: media, transitionMusic: media },
  };
}

/** Words as a recogniser gives them: in order, by gaps and lengths in seconds. */
function wordsOf(steps: readonly (readonly [number, number])[], name: string): Word[] {
  let at = 0;
  return steps.map(([gap, length], index) => {
    const start = at + gap;
    at = start + length;
    return { text: `${name}${index}`, start, end: at, confidence: 1 };
  });
}

const steps = fc.array(
  fc.tuple(
    fc.oneof(
      fc.double({ min: 0, max: 0.4, noNaN: true }),
      fc.double({ min: 0, max: 6, noNaN: true }),
    ),
    fc.double({ min: 0, max: 0.8, noNaN: true }),
  ),
  { maxLength: 60 },
);
const part = fc.record({
  frames: fc.integer({ min: 0, max: 24 * 120 }),
  josh: steps.map((s) => wordsOf(s, "j")),
  ian: steps.map((s) => wordsOf(s, "i")),
});
const episode = fc.array(part, { minLength: 1, maxLength: 2 }).map(episodeOf);

describe("turnsOf", () => {
  test.prop([episode])("every word is in exactly one turn, in its host's order", (ep) => {
    const turns = turnsOf(ep);
    for (const host of ["josh", "ian"] as const) {
      const told = turns.filter((turn) => turn.host === host).flatMap((turn) => turn.words);
      const said = ep.parts.flatMap((p) => (p.frames === 0 ? [] : p.takes[host].words));
      expect(told.map((word) => word.text)).toEqual(said.map((word) => word.text));
    }
  });

  test.prop([episode])("turns are in time order, overall and so per host", (ep) => {
    const turns = turnsOf(ep);
    for (const [index, turn] of turns.entries()) {
      expect(turn.words.length).toBeGreaterThan(0);
      expect(turn.range.start).toBe(turn.words[0]!.range.start);
      expect(turn.range.end).toBe(Math.max(...turn.words.map((word) => word.range.end)));
      for (const [at, word] of turn.words.entries()) {
        expect(word.range.end).toBeGreaterThan(word.range.start);
        if (at > 0)
          expect(word.range.start).toBeGreaterThanOrEqual(turn.words[at - 1]!.range.start);
      }
      if (index > 0) expect(turn.range.start).toBeGreaterThanOrEqual(turns[index - 1]!.range.start);
    }
  });

  test.prop([episode])("a turn stays inside one part", (ep) => {
    for (const turn of turnsOf(ep)) {
      const inside = ep.parts.filter(
        (p) => turn.range.start >= p.offset && turn.range.end <= p.offset + p.frames,
      );
      expect(inside.length).toBeGreaterThan(0);
    }
  });

  test.prop([episode])(
    "leaving out the words timed past their part takes just those, and moves no other",
    (ep) => {
      const held = turnsOf(ep);
      const whole = turnsOf(ep, { pastPart: "left-out" });
      for (const host of ["josh", "ian"] as const) {
        const told = held.filter((turn) => turn.host === host).flatMap((turn) => turn.words);
        const inside = ep.parts.flatMap((p) =>
          p.frames === 0
            ? []
            : p.takes[host].words.map(
                ({ start, end }) =>
                  Math.round(start * 24) < p.frames && Math.round(end * 24) <= p.frames,
              ),
        );
        expect(inside).toHaveLength(told.length);
        expect(whole.filter((turn) => turn.host === host).flatMap((turn) => turn.words)).toEqual(
          told.filter((_, index) => inside[index]),
        );
      }
    },
  );

  const word = (text: string, start: number, end: number): Word => ({
    text,
    start,
    end,
    confidence: 1,
  });

  it("ends a turn when the other host starts and this one has stopped", () => {
    const ep = episodeOf([
      {
        frames: 240,
        josh: [word("how", 0, 0.5), word("so", 0.5, 1), word("right", 6, 6.5)],
        ian: [word("well", 1.5, 2), word("like", 2, 2.5), word("this", 2.5, 3), word("see", 3, 4)],
      },
    ]);
    expect(turnsOf(ep).map((turn) => [turn.host, turn.words.map((w) => w.text).join(" ")])).toEqual(
      [
        ["josh", "how so"],
        ["ian", "well like this see"],
        ["josh", "right"],
      ],
    );
  });

  it("makes an interjection its own one-word turns and does not split the longer turn", () => {
    const ep = episodeOf([
      {
        frames: 240,
        josh: [word("one", 0, 1), word("two", 1, 2), word("three", 2.5, 3), word("four", 3, 4)],
        ian: [word("yeah", 2, 2.2), word("sure", 2.2, 2.4)],
      },
    ]);
    const turns = turnsOf(ep);
    expect(turns.map((turn) => [turn.host, turn.words.map((w) => w.text).join(" ")])).toEqual([
      ["josh", "one two three four"],
      ["ian", "yeah"],
      ["ian", "sure"],
    ]);
    expect(turns[0]!.range).toEqual({ start: 0, end: 96 });
    expect(turns[1]!.range).toEqual({ start: 48, end: 53 });
  });

  it("puts words on the source clock: a second part starts at its offset", () => {
    const ep = episodeOf([
      { frames: 100, josh: [word("a", 0, 1)], ian: [] },
      { frames: 100, josh: [word("b", 1, 2)], ian: [word("late", 50, 51)] },
    ]);
    const turns = turnsOf(ep);
    expect(turns.map((turn) => turn.range)).toEqual([
      { start: 0, end: 24 },
      { start: 124, end: 148 },
      // Spoken after the part's shortest take ended: held to its last frame.
      { start: 199, end: 200 },
    ]);
  });

  it("leaves out, when asked, a word that ends or is said past the end of its part", () => {
    const ep = episodeOf([
      {
        frames: 100,
        josh: [word("ends", 4, 100 / 24), word("over", 4.1, 101 / 24)],
        ian: [word("after", 50, 51)],
      },
      { frames: 100, josh: [], ian: [word("next", 0, 1)] },
    ]);
    const texts = (turns: ReturnType<typeof turnsOf>) =>
      turns.map((turn) => [turn.host, turn.words.map((w) => w.text).join(" ")]);
    expect(texts(turnsOf(ep, { pastPart: "left-out" }))).toEqual([
      ["josh", "ends"],
      ["ian", "next"],
    ]);
    expect(texts(turnsOf(ep, { pastPart: "held" }))).toEqual(texts(turnsOf(ep)));
    expect(texts(turnsOf(ep))).toEqual([
      ["josh", "ends over"],
      ["ian", "after"],
      ["ian", "next"],
    ]);
  });
});
