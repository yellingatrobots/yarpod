// Goal: a lesson is drafted from the corrections, the notes and the standing instructions, is
// refused when it is about one episode, and reaches the instruction file only on --accept.
// Method: a Claude executable stand-in on PATH; scratch folders for the state and the file.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { appendFile, mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  correctionsOf,
  draftLesson,
  propose,
  readState,
  replay,
  type Correction,
} from "../../src/assist/index.ts";
import { parseDecisions } from "../../src/core/index.ts";
import { main } from "../../src/assist/main.ts";
import type { Decision, Episode } from "../../src/core/types.ts";
import { episode } from "./episode.ts";
import { EDGES_STAY, program } from "./program.ts";

const standing = "# Editing\n\nBe sparing with cuts.\nKeep the jokes.\n";
const corrections: Correction[] = [
  {
    kind: "removed",
    decision: "cut",
    id: "cut-1",
    text: "removed the certain cut of 36:03 to 36:21 (the doorbell)",
  },
];
const notes = ["the cold open should start at the second 'nope'"];

function answering(instructions: string, reasons: string[]) {
  const answer = JSON.stringify({ structured_output: { instructions, reasons } });
  return program("claude", `console.log(${JSON.stringify(answer)});`);
}

it("sends the corrections, the notes and the instructions, and computes the diff itself", async () => {
  const edited = standing.replace("Keep the jokes.", "Keep the jokes, and a doorbell gag.");
  const args = await answering(edited, ["He restored a cut interruption that was a joke."]);
  const lesson = await draftLesson(corrections, notes, standing);
  const { args: sent, input: prompt, system } = await args.last();
  expect(prompt).toContain("1. removed the certain cut of 36:03 to 36:21 (the doorbell)");
  expect(prompt).toContain("1. the cold open should start at the second 'nope'");
  expect(prompt).toContain(standing.trimEnd());
  expect(system).toContain("never about one episode");
  expect(sent.join(" ")).not.toContain("doorbell");
  expect(sent.slice(0, 5)).toEqual(["-p", "--model", "fable", "--effort", "high"]);
  expect(lesson.instructions).toBe(edited);
  expect(lesson.reasons).toEqual(["He restored a cut interruption that was a joke."]);
  expect(lesson.diff).toBe(
    [
      "--- proposer.md",
      "+++ proposer.md (proposed)",
      "@@ -1,4 +1,4 @@",
      " # Editing",
      " ",
      " Be sparing with cuts.",
      "-Keep the jokes.",
      "+Keep the jokes, and a doorbell gag.",
      "",
    ].join("\n"),
  );
  expect(lesson.log).toMatchObject({ runner: "claude", model: "fable", prompt: { user: prompt } });
});

it.each([
  ["a timecode in the file", "Keep the doorbell at 36:03.", "A joke.", /timecode \(36:03\)/],
  ["a timecode in a reason", "Keep doorbell gags.", "See 36:03:12.", /timecode \(36:03:12\)/],
  ["an episode number in the file", "As in episode 29, keep gags.", "A joke.", /episode number/],
  ["an episode number in a reason", "Keep doorbell gags.", "Seen in ep29.", /episode number/],
  ["an edit without a reason", "Keep doorbell gags.", " ", /without a reason/],
  [
    "a blank reason beyond the display limit",
    "Keep doorbell gags.",
    " ".repeat(600),
    /without a reason/,
  ],
])("refuses %s", async (_name, line, reason, message) => {
  await answering(`${standing}${line}\n`, [reason]);
  await expect(draftLesson(corrections, notes, standing)).rejects.toThrow(message);
});

it("shows and saves only plain lesson text, retaining the line breaks", async () => {
  await answering(`${standing}\u001b[1A\u001b[2KKeep\u0000 gags.\u202e\n`, [
    "\u0007" + "x".repeat(2000),
  ]);
  const lesson = await draftLesson(corrections, [], standing);
  expect(lesson.instructions).toBe(`${standing}Keep gags.\n`);
  expect(lesson.diff).toContain("\n+Keep gags.\n");
  expect(lesson.reasons[0]).toMatch(/^x+…$/u);
  expect(lesson.reasons[0]!.length).toBeLessThanOrEqual(512);
});

it("refuses an oversized instruction file rather than installing part of it", async () => {
  await answering("x".repeat(20000), ["A joke."]);
  await expect(draftLesson(corrections, [], standing)).rejects.toThrow(/too long/i);
});

it("does not hold a lesson responsible for what the instructions already said", async () => {
  const old = `${standing}Episode 1 set the format; a share under 0:04 is ignored.\n`;
  await answering(`${old}Keep doorbell gags.\n`, ["A joke."]);
  const lesson = await draftLesson(corrections, [], old);
  expect(lesson.diff).toContain("+Keep doorbell gags.");
});

it("returns no diff for an unchanged file", async () => {
  await answering(standing, ["One correction; it reads as a one-off."]);
  const lesson = await draftLesson(corrections, [], standing);
  expect(lesson.diff).toBe("");
  expect(lesson.reasons).toHaveLength(1);
});

it("asks no model when there is nothing to learn from", async () => {
  const args = await answering(standing, []);
  await expect(draftLesson([], [], standing)).rejects.toThrow(/nothing to learn/);
  await expect(args()).rejects.toThrow(/ENOENT/);
});

function talking(frames = 2400): Episode {
  const source = episode(frames);
  const part = source.parts[0]!;
  const josh = {
    ...part.takes.josh,
    words: [
      { text: "Welcome!", start: 2, end: 2.5, confidence: 1 },
      { text: "Stocks.", start: 40, end: 41, confidence: 1 },
    ],
  };
  return { ...source, parts: [{ ...part, takes: { ...part.takes, josh }, claps: [24] }] };
}

const draft = {
  show: { start: 2, end: 90, turns: [1], reason: "Greeting" },
  coldOpen: [],
  segments: [],
  cuts: [{ start: 50, end: 60, certainty: "certain", turns: [2], reason: "Dead air" }],
};

it("replays other instructions with the proposer's own prompt and scores both sides", async () => {
  const recording = talking();
  const args = await program(
    "claude",
    `const answer = ${JSON.stringify(draft)};
     if (system !== 'Other instructions.') {
       answer.show.end -= 1;
       answer.cuts = [];
     }
     console.log(JSON.stringify({structured_output:answer}));`,
    EDGES_STAY,
  );
  const proposal = await propose(recording, { instructions: "Other instructions." });
  const proposerCall = await args.last();
  const accepted = proposal.decisions.filter((d) => d.kind !== "cut");

  // The server can pass a proposal made with a note and obsolete instructions.
  const result = await replay(recording, accepted, "Other instructions.", {
    proposed: proposal.decisions,
  });
  const calls = (await args.calls()).slice(1);
  expect(calls).toHaveLength(2);
  const current = await readFile("src/assist/instructions/proposer.md", "utf8");
  expect(new Set(calls.map((call) => call.system))).toEqual(
    new Set([current, "Other instructions."]),
  );
  for (const call of calls) {
    expect(call.input).toBe(proposerCall.input);
    expect(call.input).toBe(proposal.log.prompt.user);
    expect(call.input).not.toContain("Owner's note");
    expect(call.args.slice(0, -1)).toEqual(proposerCall.args.slice(0, -1));
  }
  expect(result.before.cuts).toEqual({ matched: 0, missing: 0, extra: 0 });
  expect(result.before.showEndFrames).toBe(-24);
  expect(result.after.showEndFrames).toBe(0);
  expect(result.after.cuts).toEqual({ matched: 0, missing: 0, extra: 1 });
  // A boundary that lands within the score's tolerance is not listed as a change.
  expect(result.changes).toEqual([
    "added a cut of 00:50 to 01:00 (10.0 s) (the proposer's reason: Dead air); now cut: nothing",
  ]);

  // Identical instructions with this deterministic stand-in must score alike.
  const both = await replay(recording, proposal.decisions, current);
  expect(both.before).toEqual(both.after);
  expect(both.changes).toEqual([]);
});

async function scratchEpisode(dir: string, current: Decision[], proposed: Decision[]) {
  const state = join(dir, "yarpod");
  await mkdir(join(state, "proposals"), { recursive: true });
  const time = "2026-12-16T22:13:01.821Z";
  const put = (decisions: Decision[]) => decisions.map((decision) => ({ op: "put", decision }));
  const gone = proposed.filter(({ id }) => !current.some((decision) => decision.id === id));
  const events = [
    { time, type: "episode-started", from: "defaults", revision: 0, decisions: [] },
    { time, type: "change", revision: 1, ops: put(proposed) },
    {
      time,
      type: "change",
      revision: 2,
      ops: [...gone.map(({ id }) => ({ op: "remove", id })), ...put(current)],
    },
  ];
  await writeFile(
    join(state, "events.jsonl"),
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  const log = {
    runner: "claude",
    prompt: { user: "Episode 29.\nOwner's note: keep the gags\nReturn JSON only." },
  };
  await writeFile(join(state, "proposals", "1.json"), JSON.stringify({ decisions: proposed, log }));
}

it("uses the last application event even when a newer unapplied proposal has identical ids", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-events-"));
  const recording = { ...talking(), dir: dir.path };
  const first: Decision[] = [
    {
      kind: "show",
      id: "show",
      origin: "proposer",
      range: { start: 48, end: 2160 },
      reason: "Greeting",
    },
    {
      kind: "cut",
      id: "cut-960",
      origin: "proposer",
      range: { start: 960, end: 1200 },
      reason: "Pause",
      certainty: "certain",
      audio: defaultCutAudio(),
      cover: null,
    },
  ];
  await scratchEpisode(dir.path, first, first);
  const state = join(dir.path, "yarpod");
  const events = join(state, "events.jsonl");
  const second = [first[0], { ...first[1], range: { start: 960, end: 1444 } }];
  await writeFile(join(state, "proposals", "2.json"), JSON.stringify({ decisions: second }));
  const applied = (proposal: number) =>
    appendFile(events, `${JSON.stringify({ type: "proposal-applied", proposal, revision: 2 })}\n`);
  await applied(2);
  await applied(1);
  await appendFile(events, '{"type":"proposer","proposal":2}\n');
  const read = () => readState(state, recording, parseDecisions);
  expect(correctionsOf(await read(), recording)).toEqual([]);
  await answering(standing, ["No change."]);
  const path = join(dir.path, "proposer.md");
  await writeFile(path, standing);
  const shown = await main(["learn", dir.path], { loadEpisode: async () => recording }, path);
  expect(shown).not.toMatch(/guess|moved the end/i);
  await applied(3);
  await expect(read().then((state) => correctionsOf(state, recording))).rejects.toThrow(
    /proposal 3/i,
  );
  await applied(1.5);
  await expect(read()).rejects.toThrow(/events.jsonl line .*proposal/);
});

it("counts no change that an older yarpod wrote and refused", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-refused-"));
  const state = join(dir.path, "yarpod");
  await mkdir(join(state, "proposals"), { recursive: true });
  const recording = { ...talking(), dir: dir.path };
  const show = (reason: string): Decision => ({
    kind: "show",
    id: "show",
    origin: "user",
    reason,
    range: { start: 0, end: 2400 },
  });
  const change = (revision: number, id: string) => ({
    type: "change",
    revision,
    ops: [{ op: "put", decision: { ...show(id), id } }],
  });
  const events = [
    change(1, "first"),
    // Written twice: the first of the two could not be saved.
    change(2, "refused"),
    change(2, "second"),
    // Written, refused, and the server stopped.
    change(3, "refused-last"),
    { type: "episode-started", revision: 2, decisions: [show("as it was")] },
    change(3, "show"),
  ];
  await writeFile(
    join(state, "events.jsonl"),
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  const { changes, decisions } = await readState(state, recording, parseDecisions);
  expect(changes.map(({ put }) => put)).toEqual([["first"], ["second"], ["show"]]);
  expect(decisions).toEqual([{ ...show("show"), id: "show" }]);
});

it("reads what was applied, and what was proposed, from the log alone", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-log-alone-"));
  const recording = { ...talking(), dir: dir.path };
  const state = join(dir.path, "yarpod");
  await mkdir(state);
  const show: Decision = {
    kind: "show",
    id: "show",
    origin: "proposer",
    reason: "",
    range: { start: 0, end: 2400 },
  };
  const made = (n: number) => ({
    type: "proposal-made",
    n,
    note: ` note ${n} `,
    runner: "codex",
    createdAt: "",
    decisions: [show],
  });
  const put = [{ op: "put", decision: show }];
  const events = [
    { type: "episode-started", revision: 0, decisions: [show] },
    made(1),
    made(2),
    { type: "change", revision: 1, proposal: 1, carried: {}, ops: put },
    { type: "proposal-applied", proposal: 1, revision: 1 },
    // The server stopped before it wrote that this one was applied.
    { type: "change", revision: 2, proposal: 2, carried: {}, ops: put },
  ];
  await writeFile(
    join(state, "events.jsonl"),
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  const read = await readState(state, recording, parseDecisions);
  expect(read.applied).toBe(2);
  // One that the owner undid is no longer what he corrects.
  const log = join(state, "events.jsonl");
  const undone = { type: "change", revision: 3, undoes: 2, carried: {}, ops: put };
  await appendFile(log, `${JSON.stringify(undone)}\n`);
  expect((await readState(state, recording, parseDecisions)).applied).toBe(1);
  const redone = { type: "change", revision: 4, redoes: 2, carried: {}, ops: put };
  await appendFile(log, `${JSON.stringify(redone)}\n`);
  expect((await readState(state, recording, parseDecisions)).applied).toBe(2);
  expect(read.proposals.map(({ n, note }) => [n, note])).toEqual([
    [1, "note 1"],
    [2, "note 2"],
  ]);
});

it("accepts only the saved draft against its original base without calling a model", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-accept-"));
  const recording = { ...talking(), dir: dir.path };
  const show: Decision = {
    kind: "show",
    id: "show",
    origin: "proposer",
    reason: "Hi",
    range: { start: 0, end: 2400 },
  };
  await scratchEpisode(dir.path, [show], [show]);
  const path = join(dir.path, "proposer.md");
  await writeFile(path, standing);
  const edited = `${standing}Keep the pauses.\n`;
  const calls = await answering(edited, ["Timing."]);
  const shown = await main(["learn", dir.path], { loadEpisode: async () => recording }, path);
  expect(shown).toContain("+Keep the pauses.");
  const draftPath = /^Draft: (.+)$/m.exec(shown)?.[1];
  if (!draftPath) throw new Error("Learn did not print the draft path");
  expect(await readFile(draftPath, "utf8")).toBe(edited);
  expect(await readFile(path, "utf8")).toBe(standing);
  const unexpected = await answering("Never shown.", ["Different answer."]);
  const accept = () => main(["learn", "--accept", draftPath], undefined, path);
  await writeFile(path, "Independent edit.\n");
  await expect(accept()).rejects.toThrow(/instructions.*changed/i);
  expect(await readFile(path, "utf8")).toBe("Independent edit.\n");
  await writeFile(path, standing);
  await writeFile(draftPath, "Different draft.\n");
  await expect(accept()).rejects.toThrow(/draft.*changed/i);
  expect(await readFile(path, "utf8")).toBe(standing);
  await writeFile(draftPath, edited);
  expect(await accept()).toContain(`Wrote ${path}`);
  expect(await readFile(path, "utf8")).toBe(edited);
  expect(await calls.calls()).toHaveLength(1);
  await expect(unexpected()).rejects.toThrow(/ENOENT/);
});

it("learn labels id guesses, prints corrections, reasons and diff, and replays without a note", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-learn-"));
  const recording = { ...talking(), dir: dir.path };
  const args = await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify(draft)}}));`,
    EDGES_STAY,
  );
  const { decisions: proposed } = await propose(recording, {});
  await args();
  await scratchEpisode(
    dir.path,
    proposed.filter((d) => d.kind !== "cut"),
    proposed,
  );
  const path = join(dir.path, "proposer.md");
  await writeFile(path, standing);
  const edited = `${standing}Dead air between jokes stays.\n`;
  // One stand-in for both calls: the schema it is handed says which answer is wanted.
  const lesson = { instructions: edited, reasons: ["He restored a silence."] };
  const sent = await program(
    "claude",
    `const proposer = args[args.indexOf("--json-schema") + 1].includes("coldOpen");
console.log(JSON.stringify({structured_output: proposer ? ${JSON.stringify(draft)} : ${JSON.stringify(lesson)}}));`,
    EDGES_STAY,
  );
  const dependencies = { loadEpisode: async () => recording };

  const shown = await main(["learn", dir.path], dependencies, path);
  expect(shown).toContain("- removed the certain cut of 00:50 to 01:00");
  expect(shown).toContain("- keep the gags");
  expect(shown).toContain("- He restored a silence.");
  expect(shown).toContain("+Dead air between jokes stays.");
  expect(shown).toMatch(/guess.*ids/i);
  expect(shown).toContain("learn --accept");
  expect((await sent.last()).input).toContain("1. keep the gags");
  expect(await readFile(path, "utf8")).toBe(standing);

  const replayed = await main(["learn", dir.path, "--replay", dir.path], dependencies, path);
  expect(replayed).toContain("Replay on episode 29 (claude)");
  expect(replayed).toContain("before:\n    cuts: 0 matched, 0 missing, 1 extra");
  expect(replayed).toContain("after:\n    cuts: 0 matched, 0 missing, 1 extra");
  expect(replayed).toContain("the starting point would change:\n  - none");
  const runs = (await sent.calls()).slice(2);
  expect(runs).toHaveLength(2);
  expect(new Set(runs.map((run) => run.system))).toEqual(new Set([standing, edited]));
  for (const run of runs) expect(run.input).not.toContain("keep the gags");
  expect(await readFile(path, "utf8")).toBe(standing);
  await expect(main(["learn", dir.path, "--accept"], dependencies, path)).rejects.toThrow(
    /accept/i,
  );
  await expect(main(["propose", dir.path, "--accept", path], dependencies, path)).rejects.toThrow(
    /belong to learn/,
  );
});
