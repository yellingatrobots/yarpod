// Goal: a setup sees just the words on air. Compare the selected turns to a frame-by-frame edit.
// Where a cut has audio of its own, on air is what each host is heard saying: compare the
// selected words to the frames derive plays of his audio.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { setupFor } from "../../src/assist/index.ts";
import { main } from "../../src/assist/main.ts";
import { segmentTurns } from "../../src/assist/setup.ts";
import { derive, emptySlot, parseDecisions } from "../../src/core/index.ts";
import { contains, frameToSeconds, range } from "../../src/core/time.ts";
import type { Frame } from "../../src/core/time.ts";
import { HOSTS } from "../../src/core/types.ts";
import type { CutDecision, Decision, Episode, HostId, Word } from "../../src/core/types.ts";
import { fitCutAudio } from "../core/scenario.ts";
import { episode } from "./episode.ts";
import { program } from "./program.ts";

const base = { origin: "user", reason: "not part of the transcript" } as const;
function segment(at: number): Decision {
  const [title, slot, audio] = ["private title", emptySlot(), defaultCutAudio()];
  return { ...base, id: `s${at}`, kind: "segment", stop: at, at, title, slot, audio };
}
function show(end: number): Decision {
  return { ...base, id: "show", kind: "show", range: range(0, end) };
}
function cut(
  start: number,
  end: number,
  audio: CutDecision["audio"] = defaultCutAudio(),
): Decision {
  return {
    ...base,
    id: `c${start}`,
    kind: "cut",
    range: range(start, end),
    cover: null,
    certainty: "judgment",
    audio,
  };
}
function word(text: string, start: number, end: number): Word {
  return { text, start: frameToSeconds(start), end: frameToSeconds(end), confidence: 1 };
}
/** One part of `frames` frames. A word may be timed past it: a take can run on after the part. */
function voices(words: Word[], replies: Word[] = [], frames = 2400): Episode {
  const source = episode();
  const part = source.parts[0]!;
  const josh = { ...part.takes.josh, words };
  const ian = { ...part.takes.ian, words: replies };
  return { ...source, frames, parts: [{ ...part, frames, takes: { josh, ian } }] };
}

test.prop([fc.array(fc.constantFrom("cut", "segment", "keep"), { maxLength: 60 })])(
  "every on-air frame belongs to just the segment in force, regardless of decision order",
  (edits) => {
    const frames = ["segment", ...edits];
    const source = voices([...frames, "off air"].map((_, i) => word(String(i), i, i + 1)));
    const decisions = [show(frames.length)];
    const expected = new Map<string, string[]>();
    let current: string[] = [];
    for (const [at, edit] of frames.entries()) {
      if (edit === "segment") {
        const decision = segment(at);
        decisions.unshift(decision);
        current = [];
        expected.set(decision.id, current);
      }
      if (edit === "cut") decisions.unshift(cut(at, at + 1));
      else current.push(String(at));
    }
    const parsed = parseDecisions(decisions, source);
    for (const [id, words] of expected) {
      const turns = segmentTurns(source, parsed, id);
      expect(turns.flatMap((turn) => turn.words.map((word) => word.text))).toEqual(words);
    }
  },
);

/**
 * The words one host is heard saying whole in a segment: every frame of the word is in his
 * sounds, at output frames that follow each other, from the segment's mark to the next.
 */
function heardWhole(
  source: Episode,
  decisions: readonly Decision[],
  id: string,
  host: HostId,
): string[] {
  const timeline = derive(source, decisions);
  const marks = timeline.markers.filter((marker) => marker.kind === "segment");
  const from = marks.find((marker) => marker.decision === id)!.out;
  const until = Math.min(
    timeline.frames,
    ...marks.filter((marker) => marker.out > from).map((marker) => marker.out),
  );
  const at = new Map<Frame, Frame>();
  for (const sound of timeline.sounds) {
    if (sound.source.kind !== "host" || sound.source.host !== host) continue;
    for (let out = Math.max(sound.out.start, from); out < Math.min(sound.out.end, until); out++) {
      at.set(sound.source.start + (out - sound.out.start), out);
    }
  }
  const whole: string[] = [];
  for (const { text, start, end } of source.parts[0]!.takes[host].words) {
    const first = Math.round(start * 24);
    const last = Math.round(end * 24) - 1;
    const out = at.get(first);
    if (out === undefined) continue;
    let heard = true;
    for (let frame = first; frame <= last; frame++) heard &&= at.get(frame) === out + frame - first;
    if (heard) whole.push(text);
  }
  return whole;
}

const anOffset = fc.integer({ min: -15, max: 15 });
const aHostAudio = fc.record({ in: anOffset, out: anOffset });
const aCut = fc.record({
  // Not at 0: the first segment is there.
  start: fc.integer({ min: 1, max: 239 }),
  frames: fc.integer({ min: 1, max: 12 }),
  josh: aHostAudio,
  ian: aHostAudio,
});

test.prop([fc.array(aCut, { maxLength: 8 }), fc.integer({ min: 1, max: 239 })])(
  "each host's words are the ones he is heard saying whole, wherever his audio is cut",
  (seeds, second) => {
    // Josh's words are three frames each; Ian's start a frame later, so they end elsewhere.
    // The part is Josh's 240 frames. Ian's take runs on: his i79 starts in the part and ends
    // past it, and the words after it are said past it.
    const source = voices(
      Array.from({ length: 80 }, (_, i) => word(`j${i}`, 3 * i, 3 * i + 3)),
      Array.from({ length: 85 }, (_, i) => word(`i${i}`, 3 * i + 1, 3 * i + 4)),
      240,
    );
    const cuts: CutDecision[] = [];
    for (const seed of seeds.toSorted((a, b) => a.start - b.start)) {
      const end = seed.start + seed.frames;
      if (end > 240 || seed.start < (cuts.at(-1)?.range.end ?? 0)) continue;
      const audio = {
        josh: fitCutAudio(seed.josh, seed.frames),
        ian: fitCutAudio(seed.ian, seed.frames),
      };
      cuts.push(cut(seed.start, end, audio) as CutDecision);
    }
    const inCut = cuts.some((made) => contains(made.range, second));
    const decisions = parseDecisions(
      [show(240), segment(0), ...(inCut ? [] : [segment(second)]), ...cuts],
      source,
    );
    for (const made of decisions) {
      if (made.kind !== "segment") continue;
      const turns = segmentTurns(source, decisions, made.id);
      for (const host of HOSTS) {
        const said = turns
          .filter((turn) => turn.host === host)
          .flatMap((turn) => turn.words)
          .toSorted((a, b) => a.range.start - b.range.start)
          .map((word) => word.text);
        expect(said).toEqual(heardWhole(source, decisions, made.id, host));
      }
    }
  },
);

const recording = voices(
  [word("before", 0, 3), word("Hello", 3, 5), word("private", 5, 9), word("again", 9, 12)],
  [word("Yes!", 4, 5), word("gone", 6, 8), word("after", 12, 14)],
);
const edit = [segment(12), show(20), cut(6, 8), segment(3)];
const answer = { topic: "Greetings", bullets: ["Josh: Hello", "Ian: Yes!", "Josh: again"] };

it("splits a turn around a cut, omits split words and sends only the kept dialogue", async () => {
  const args = await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify(answer)}}))`,
  );
  const result = await setupFor(recording, edit, "s3", { runner: "claude" });
  const system = await readFile("src/assist/instructions/setup.md", "utf8");
  const user = "1 J 0.13 Hello\n2 I 0.17 Yes!\n3 J 0.38 again";
  expect(await args.last()).toMatchObject({ system, input: user });
  expect((await args()).join(" ")).not.toContain(user);
  expect(result).toMatchObject({ ...answer, log: { runner: "claude", prompt: { system, user } } });
});

it("orders an interjection before the trimmed turn and recomputes both ranges", () => {
  const source = voices([word("off-air", 0, 4), word("back", 9, 12)], [word("first", 5, 6)]);
  const turns = segmentTurns(source, [segment(4), show(12)], "s4");
  expect(turns).toEqual([
    { host: "ian", range: range(5, 6), words: [{ text: "first", range: range(5, 6) }] },
    { host: "josh", range: range(9, 12), words: [{ text: "back", range: range(9, 12) }] },
  ]);
});

it("leaves out the words a host's audio comes in after, and keeps the other host's", () => {
  const source = voices([word("Josh", 502, 510)], [word("Ian", 502, 510), word("later", 512, 520)]);
  const audio = { josh: { in: 0, out: 0 }, ian: { in: 0, out: 12 } };
  const turns = segmentTurns(source, [show(1000), segment(0), cut(400, 500, audio)], "s0");
  expect(turns.map((turn) => [turn.host, ...turn.words.map(({ text }) => text)])).toEqual([
    ["josh", "Josh"],
    ["ian", "later"],
  ]);
});

it("keeps the words a host's audio brings back: run on over the join, come in before it", () => {
  const source = voices(
    [word("on", 398, 404), word("off", 404, 408)],
    [word("lost", 494, 498), word("in", 497, 502)],
  );
  const audio = { josh: { in: 6, out: 6 }, ian: { in: -5, out: -3 } };
  const turns = segmentTurns(source, [show(1000), segment(0), cut(400, 500, audio)], "s0");
  // In the order they are heard: "in" from output 814, three frames before the join, "on" from 815.
  expect(turns.map((turn) => [turn.host, ...turn.words.map(({ text }) => text)])).toEqual([
    ["ian", "in"],
    ["josh", "on"],
  ]);
});

it("leaves out a word timed past the end of its part, though all the part has of it is heard", () => {
  // The part is Josh's 1000 frames. Ian's take runs on, and so do his words.
  const source = voices(
    [word("Josh", 100, 104)],
    [word("ends", 996, 1000), word("over", 998, 1003), word("after", 1020, 1025)],
    1000,
  );
  // Ian comes in four frames before the cut's Out: frames 996 to 999 of his are heard.
  const audio = { josh: { in: 0, out: 0 }, ian: { in: -4, out: -4 } };
  const turns = segmentTurns(source, [show(1000), segment(0), cut(990, 1000, audio)], "s0");
  expect(turns.map((turn) => [turn.host, ...turn.words.map(({ text }) => text)])).toEqual([
    ["josh", "Josh"],
    ["ian", "ends"],
  ]);
});

it("rejects a missing segment and an empty stretch before calling a model", async () => {
  await program("claude", "process.exit(1)");
  await expect(setupFor(recording, edit, "show")).rejects.toThrow(/segment.*show/i);
  await expect(setupFor(episode(), edit, "s3")).rejects.toThrow(/transcript/i);
});

it.each([
  { bullets: [] },
  { bullets: ["1", "2"] },
  { bullets: ["1", "2", "3", "4", "5", "6"] },
  { bullets: ["1", "2", " "] },
  { bullets: ["1", "2", " ".repeat(600)] },
])("rejects an invalid bullet list: $bullets", async ({ bullets }) => {
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify({ ...answer, bullets })}}))`,
  );
  await expect(setupFor(recording, edit, "s3", { runner: "claude" })).rejects.toThrow(/bullet/i);
});

it("bounds topic and bullet text and removes controls before returning the setup", async () => {
  await program(
    "claude",
    `const line = '\\x1b[2K\\x07' + 'x'.repeat(1000);
    console.log(JSON.stringify({structured_output:{topic:line, bullets:[line, 'two', 'three']}}))`,
  );
  const result = await setupFor(recording, edit, "s3");
  expect(result.topic).toMatch(/^x+…$/u);
  expect(result.topic.length).toBeLessThanOrEqual(512);
  expect(result.bullets[0]).toBe(result.topic);
});

it("rejects a blank topic", async () => {
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify({ ...answer, topic: " " })}}))`,
  );
  await expect(setupFor(recording, edit, "s3", { runner: "claude" })).rejects.toThrow(/topic/i);
});

it("the CLI reads the saved decisions, not a fresh proposal", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-setup-"));
  await mkdir(join(dir.path, "yarpod"));
  const path = join(dir.path, "yarpod", "decisions.json");
  const saved = JSON.stringify({ revision: 3, decisions: edit });
  await writeFile(path, saved);
  await program(
    "codex",
    `fs.writeFileSync(args[args.indexOf('-o')+1], '${JSON.stringify(answer)}')`,
  );
  const output = await main(["setup", dir.path, "s3", "--runner", "codex"], {
    loadEpisode: async (folder) => ({ ...recording, dir: folder }),
  });
  expect(output).toBe("Greetings\n- Josh: Hello\n- Ian: Yes!\n- Josh: again");
  expect(await readFile(path, "utf8")).toBe(saved);
});
