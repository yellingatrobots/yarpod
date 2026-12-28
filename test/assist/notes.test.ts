// Goal: the notes are asked for with only what is heard in the finished show, at its times; the
// owner's segments are chapters at their own places whatever the model says; and the name of what
// is heard changes with the words and with nothing else.
import { readFile } from "node:fs/promises";
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { heardKey, writeNotes } from "../../src/assist/index.ts";
import { defaultCutAudio, derive, emptySlot } from "../../src/core/index.ts";
import { frameToSeconds, range } from "../../src/core/time.ts";
import type { Decision, Episode, Word } from "../../src/core/types.ts";
import { episode } from "./episode.ts";
import { program } from "./program.ts";

const base = { origin: "user", reason: "" } as const;
const FRAMES = 24 * 600;
const show: Decision = { ...base, id: "show", kind: "show", range: range(0, FRAMES) };
const segment = (at: number, title: string): Decision => ({
  ...base,
  id: `s${at}`,
  kind: "segment",
  stop: at,
  at,
  title,
  slot: emptySlot(),
  audio: defaultCutAudio(),
});
const cut = (start: number, end: number): Decision => ({
  ...base,
  id: `c${start}`,
  kind: "cut",
  range: range(start, end),
  cover: null,
  certainty: "certain",
  audio: defaultCutAudio(),
});
/** A word that lasts a second, at a second of the recording. */
const word = (text: string, second: number): Word => {
  const start = second * 24;
  return {
    text,
    start: frameToSeconds(start),
    end: frameToSeconds(start + 24),
    confidence: 1,
  };
};
function voices(josh: Word[], ian: Word[] = []): Episode {
  const source = episode(FRAMES);
  const part = source.parts[0]!;
  const takes = {
    josh: { ...part.takes.josh, words: josh },
    ian: { ...part.takes.ian, words: ian },
  };
  return { ...source, frames: FRAMES, parts: [{ ...part, frames: FRAMES, takes }] };
}
const answering = (answer: object) =>
  program("claude", `console.log(JSON.stringify({structured_output: ${JSON.stringify(answer)}}))`);

const recording = voices(
  [word("Hello", 1), word("secret", 60), word("Nix", 200), word("bye", 500)],
  [word("Rust", 350)],
);
const edit = [show, cut(24 * 50, 24 * 80), segment(24 * 190, "Nicks")];

it("sends the words on air at the times of the show, and places what comes back", async () => {
  const args = await answering({
    text: "They talk.\n\nThen they stop.",
    opening: "Hello",
    segments: ["Nix"],
    others: [
      { line: 3, title: "Rust" },
      { line: 2, title: "Nix again, at its segment" },
      { line: 99, title: "Nowhere" },
      { line: 0, title: "Nowhere" },
    ],
  });
  const result = await writeNotes(recording, edit);
  const { system, input } = await args.last();
  expect(system).toBe(await readFile("src/assist/instructions/notes.md", "utf8"));
  expect(input).not.toContain("secret");
  expect(input).toMatch(/Segments \(1\):\n1 \d:\d\d Nicks\n\nTranscript:\n1 \d+:\d\d J Hello\n2 /);
  expect(result).toMatchObject({
    summary: "They talk.\n\nThen they stop.",
    chapters: [
      { title: "Hello", segment: null, at: 24 },
      { title: "Nix", segment: `s${24 * 190}`, at: 24 * 190 },
      { title: "Rust", segment: null, at: 24 * 350 },
    ],
    heard: heardKey(recording, derive(recording, edit)),
    log: { runner: "claude" },
  });
});

it("keeps the owner's title where the model gives none", async () => {
  await answering({ text: "x", opening: "Hello", segments: [" "], others: [] });
  const { chapters } = await writeNotes(recording, edit);
  expect(chapters.map(({ title }) => title)).toEqual(["Hello", "Nicks"]);
});

it("refuses an answer without a summary or with another number of segments, and no transcript", async () => {
  await answering({ text: " ", opening: "Hello", segments: ["Nix"], others: [] });
  await expect(writeNotes(recording, edit)).rejects.toThrow(/empty summary/i);
  await answering({ text: "x", opening: "Hello", segments: [], others: [] });
  await expect(writeNotes(recording, edit)).rejects.toThrow(/name 0 segments, and there are 1/);
  await expect(writeNotes(voices([]), edit)).rejects.toThrow(/no transcript/i);
});

it("never sends what a host is muted for, and knows when he is muted afterwards", async () => {
  const muted: Decision = {
    ...base,
    id: "m",
    kind: "mute",
    host: "josh",
    // In the middle of a word is enough: it is not heard whole.
    range: range(24 * 200 + 10, 24 * 200 + 14),
  };
  const args = await answering({ text: "x", opening: "Hello", segments: ["Nix"], others: [] });
  await writeNotes(recording, [...edit, muted]);
  const { input } = await args.last();
  expect(input).not.toMatch(/ J Nix/);
  expect(input).toMatch(/ I Rust/);
  const key = (decisions: Decision[]) => heardKey(recording, derive(recording, decisions));
  expect(key([...edit, muted])).not.toBe(key(edit));
});

test.prop([fc.integer({ min: 0, max: 599 }), fc.integer({ min: 1, max: 40 })])(
  "a cut changes the name of what is heard exactly when it takes a word away",
  (start, seconds) => {
    const end = Math.min(600, start + seconds);
    const key = (decisions: Decision[]) => heardKey(recording, derive(recording, decisions));
    const takes = [1, 60, 200, 350, 500].some((at) => start < at + 1 && at < end);
    expect(key([show, cut(start * 24, end * 24)]) !== key([show])).toBe(takes);
  },
);
