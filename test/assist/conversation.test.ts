// Goal: keep both clocks aligned and words intact. Method: round trips and overlapping voices.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { compact, conversation, snap } from "../../src/assist/conversation.ts";
import { frameToSeconds, range, secondsToFrame } from "../../src/core/time.ts";
import type { Word } from "../../src/core/types.ts";
import { episode } from "./episode.ts";

function word(text: string, start: number, end: number): Word {
  return { text, start: frameToSeconds(start), end: frameToSeconds(end), confidence: 1 };
}

function voices(josh: Word[], ian: Word[] = []) {
  const source = episode();
  const part = source.parts[0]!;
  const takes = {
    josh: { ...part.takes.josh, words: josh },
    ian: { ...part.takes.ian, words: ian },
  };
  return { ...source, parts: [{ ...part, takes }] };
}

test.prop([fc.integer({ min: 0, max: 2399 })])(
  "compact start times round trip to a frame",
  (at) => {
    const talk = conversation(voices([word("Hi", at, at + 1)]));
    const [id, host, seconds, text] = compact(talk.turns).split(" ");
    expect([id, host, text]).toEqual(["1", "J", "Hi"]);
    expect(secondsToFrame(Number(seconds))).toBe(at);
  },
);

test.prop([fc.integer({ min: 0, max: 200 })])(
  "snap stays within half a second and leaves silence alone",
  (at) => {
    const talk = conversation(voices([word("a", 20, 70), word("b", 90, 130)], [word("c", 65, 80)]));
    const snapped = snap(talk, at);
    expect(Math.abs(at - snapped)).toBeLessThanOrEqual(12);
    if (at <= 20 || (at >= 80 && at <= 90) || at >= 130) expect(snapped).toBe(at);
  },
);

it("prefers a common gap; otherwise uses a single-host boundary, then the original frame", () => {
  const talk = conversation(
    voices([word("first", 10, 30), word("next", 35, 40)], [word("long", 0, 100)]),
  );
  expect(snap(talk, 28)).toBe(30);
  expect(snap(talk, 60)).toBe(60);
  const overlap = conversation(voices([word("a", 10, 30)], [word("b", 0, 40)]));
  expect(snap(overlap, 28)).toBe(40);
  expect(snap(overlap, 27)).toBe(30);
});

it("preserves short first and last words at the recording boundaries", () => {
  const talk = conversation(voices([word("Hi", 0, 5), word("bye", 2395, 2400)]));
  expect(snap(talk, 0)).toBe(0);
  expect(snap(talk, 2400)).toBe(2400);
});

it("does not run a turn through a recording stop even when the words touch", () => {
  const source = voices([word("Hi", 0, 12)]);
  const part = { ...source.parts[0]!, frames: 12 };
  const talk = conversation({
    ...source,
    frames: 24,
    parts: [part, { ...part, id: "two", offset: 12 }],
  });
  expect(compact(talk.turns)).toBe("1 J 0 Hi\n2 J 0.5 Hi");
});

it("merges on the source clock; lists claps and only common silences longer than two seconds", () => {
  const source = voices(
    [word("one", 0, 12), word("two", 13, 30), word("four", 120, 132)],
    [word("three", 78, 100)],
  );
  const part = { ...source.parts[0]!, frames: 192, claps: [110] };
  const talk = conversation({
    ...source,
    frames: 384,
    parts: [part, { ...part, id: "two", offset: 192 }],
  });
  expect(compact(talk.turns)).toBe(
    "1 J 0 one two\n2 I 3.25 three\n3 J 5 four\n4 J 8 one two\n5 I 11.25 three\n6 J 13 four",
  );
  expect(talk.claps).toEqual([110, 302]);
  expect(talk.silences).toEqual([range(132, 192), range(324, 384)]);
});
