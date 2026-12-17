// Goal: a setup sees just the words on air. Compare the selected turns to a frame-by-frame edit.
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { setupFor } from "../../src/assist/index.ts";
import { main } from "../../src/assist/main.ts";
import { segmentTurns } from "../../src/assist/setup.ts";
import { emptySlot, parseDecisions } from "../../src/core/index.ts";
import { frameToSeconds, range } from "../../src/core/time.ts";
import type { Decision, Word } from "../../src/core/types.ts";
import { episode } from "./episode.ts";
import { program } from "./program.ts";

const base = { origin: "user", reason: "not part of the transcript" } as const;
function segment(at: number): Decision {
  return { ...base, id: `s${at}`, kind: "segment", at, title: "private title", slot: emptySlot() };
}
function show(end: number): Decision {
  return { ...base, id: "show", kind: "show", range: range(0, end) };
}
function cut(start: number, end: number): Decision {
  return {
    ...base,
    id: `c${start}`,
    kind: "cut",
    range: range(start, end),
    cover: null,
    certainty: "judgment",
  };
}
function word(text: string, start: number, end: number): Word {
  return { text, start: frameToSeconds(start), end: frameToSeconds(end), confidence: 1 };
}
function voices(words: Word[], replies: Word[] = []) {
  const source = episode();
  const part = source.parts[0]!;
  const josh = { ...part.takes.josh, words };
  const ian = { ...part.takes.ian, words: replies };
  return { ...source, parts: [{ ...part, takes: { josh, ian } }] };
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
