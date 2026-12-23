// Goal: the Learn routes of `docs/design/api.md`: the job's result has the
// stated shape and its draft is kept under the number that names it; Learn
// compares with the proposal the event log says was applied; accepting writes
// exactly the named draft and nothing else, and a draft that does not exist
// is 404.
// Method: real HTTP with stand-ins for assist's Learn functions that record
// what they are given, over a real state folder and a real instructions file.
import { chmod, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { EpisodeState, Score } from "../../src/assist/index.ts";
import type { LearnDeps } from "../../src/server/learn.ts";
import { scoreText, stateWithApplied } from "../../src/server/learn.ts";
import {
  PROPOSED,
  cut,
  getJson,
  jobEnd,
  postJson,
  show,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const STANDING = "# The proposer\n\nCut the chatter.\n";
const SCORE: Score = {
  cuts: { matched: 1, missing: 2, extra: 0 },
  segments: { matched: 0, missing: 0, extra: 3 },
  showStartFrames: -12,
  showEndFrames: 48,
  coldOpen: "none",
};

/** Two proposals on file; the later one is not the one that was applied. */
const STATE: EpisodeState = {
  decisions: [show(0, 50)],
  changes: [],
  proposals: [
    { n: 1, note: "Tighter.", runner: "codex", decisions: PROPOSED },
    { n: 2, note: "", runner: "claude", decisions: [show(0, 70), cut("other", 1, 2)] },
  ],
};

interface Rig {
  readonly harness: Harness;
  readonly instructionsPath: string;
  readonly seen: {
    states: EpisodeState[];
    drafts: { corrections: string[]; notes: string[]; instructions: string; runner?: string }[];
    replays: { instructions: string; runner?: string; proposed?: unknown }[];
  };
}

/** A server whose proposal 1 was applied, over stand-ins for assist's Learn. */
async function rig(
  diff = "--- proposer.md\n+++ proposer.md (proposed)\n",
  /** What a draft waits for before it is given. */
  gate: Promise<void> = Promise.resolve(),
): Promise<Rig> {
  const instructionsPath = join(await tempDir("instructions"), "proposer.md");
  await writeFile(instructionsPath, STANDING);
  const seen: Rig["seen"] = { states: [], drafts: [], replays: [] };
  const learn: LearnDeps = {
    instructionsPath,
    // As the log says once the proposal was applied.
    readState: async () => ({ ...STATE, applied: 1 }),
    correctionsOf: (state) => {
      seen.states.push(state);
      return [{ kind: "removed", decision: "cut", id: "proposed-cut", text: "removed a cut" }];
    },
    notesOf: (state) => state.proposals.flatMap(({ note }) => (note ? [note] : [])),
    draftLesson: async (corrections, notes, instructions, options) => {
      seen.drafts.push({
        corrections: corrections.map(({ text }) => text),
        notes: [...notes],
        instructions,
        ...options,
      });
      await gate;
      const rule = `Rule ${seen.drafts.length}.\n`;
      return {
        instructions: diff === "" ? instructions : instructions + rule,
        diff,
        reasons: ["He restores such cuts."],
        log: { secret: true },
      };
    },
    replay: async (_episode, _accepted, instructions, options) => {
      seen.replays.push({ instructions, ...options });
      return { before: SCORE, after: { ...SCORE, showEndFrames: 0 }, changes: ["a cut is gone"] };
    },
  };
  const harness = await startServer({ overrides: { learn } });
  open.push(harness);
  const proposed = await postJson(`${harness.url}/api/starting-point`, { runner: "codex" });
  expect((await jobEnd(harness, proposed.body.job)).result).toEqual({ proposal: 1 });
  const applied = await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 0 });
  expect(applied.status).toBe(200);
  return { harness, instructionsPath, seen };
}

async function learnOnce(harness: Harness, body: unknown): Promise<any> {
  const started = await postJson(`${harness.url}/api/learn`, body);
  expect(started.status).toBe(200);
  return jobEnd(harness, started.body.job);
}

const lessonsDir = (harness: Harness) => join(harness.stateDir, "lessons");

describe("Learn", () => {
  it("drafts a lesson, keeps it under its number and changes no instructions", async () => {
    const { harness, instructionsPath, seen } = await rig();
    const job = await learnOnce(harness, { runner: "codex", replay: true });
    expect(job).toMatchObject({ job: "learn-1", kind: "learn", state: "done" });
    expect(job.result).toEqual({
      corrections: ["removed a cut"],
      reasons: ["He restores such cuts."],
      diff: "--- proposer.md\n+++ proposer.md (proposed)\n",
      lesson: "1",
      replay: {
        before:
          "cuts: 1 matched, 2 missing, 0 extra\nsegments: 0 matched, 0 missing, 3 extra\n" +
          "show: start -0.50 s, end +2.00 s\ncold open: none",
        after:
          "cuts: 1 matched, 2 missing, 0 extra\nsegments: 0 matched, 0 missing, 3 extra\n" +
          "show: start -0.50 s, end +0.00 s\ncold open: none",
        changes: ["a cut is gone"],
      },
    });

    // The corrections are against proposal 1, which the log says was applied.
    expect(seen.states).toEqual([
      {
        decisions: STATE.decisions,
        changes: [{ revision: 1, put: PROPOSED.map((decision) => decision.id) }],
        proposals: [STATE.proposals[0]],
      },
    ]);
    expect(seen.drafts).toEqual([
      {
        corrections: ["removed a cut"],
        notes: ["Tighter."],
        instructions: STANDING,
        runner: "codex",
      },
    ]);
    // The same runner made proposal 1, so it stands for the standing instructions.
    expect(seen.replays).toEqual([
      { instructions: `${STANDING}Rule 1.\n`, runner: "codex", proposed: PROPOSED },
    ]);

    expect(await readFile(join(lessonsDir(harness), "1.md"), "utf8")).toBe(`${STANDING}Rule 1.\n`);
    expect(await readFile(instructionsPath, "utf8")).toBe(STANDING);
  });

  it("replays only when asked, and names no draft when no edit is proposed", async () => {
    const { harness, seen } = await rig("");
    const job = await learnOnce(harness, {});
    expect(job.result).toEqual({
      corrections: ["removed a cut"],
      reasons: ["He restores such cuts."],
      diff: "",
      lesson: "",
    });
    expect(seen.replays).toEqual([]);
    await expect(readdir(lessonsDir(harness))).rejects.toThrow("ENOENT");
    expect((await postJson(`${harness.url}/api/learn/accept`, { lesson: "" })).status).toBe(404);
  });

  it("refuses a body that is not a Learn request", async () => {
    const { harness } = await rig();
    expect((await postJson(`${harness.url}/api/learn`, { runner: "gemini" })).status).toBe(400);
    expect((await postJson(`${harness.url}/api/learn`, { replay: "yes" })).status).toBe(400);
    expect((await postJson(`${harness.url}/api/learn/accept`, { lesson: 1 })).status).toBe(400);
  });

  it("accepts exactly the named draft and writes nothing else", async () => {
    const { harness, instructionsPath } = await rig();
    expect((await learnOnce(harness, {})).result.lesson).toBe("1");
    expect((await learnOnce(harness, {})).result.lesson).toBe("2");
    const drafts = await readdir(lessonsDir(harness));
    const eventsPath = join(harness.stateDir, "events.jsonl");
    const eventsBefore = (await readFile(eventsPath, "utf8")).trim().split("\n");
    const stateBefore = (await getJson(`${harness.url}/api/state`)).body;

    const accepted = await postJson(`${harness.url}/api/learn/accept`, { lesson: "2" });
    expect(accepted).toEqual({ status: 200, body: { accepted: true } });
    expect(await readFile(instructionsPath, "utf8")).toBe(`${STANDING}Rule 2.\n`);
    expect(await readFile(join(lessonsDir(harness), "2.md"), "utf8")).toBe(`${STANDING}Rule 2.\n`);

    // Nothing beside the instructions, no draft touched, the decisions as they were.
    expect(await readdir(dirname(instructionsPath))).toEqual(["proposer.md"]);
    expect(await readdir(lessonsDir(harness))).toEqual(drafts);
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(stateBefore);
    const events = (await readFile(eventsPath, "utf8")).trim().split("\n");
    expect(events.slice(0, -1)).toEqual(eventsBefore);
    expect(JSON.parse(events.at(-1)!)).toMatchObject({ type: "lesson-accepted", lesson: 2 });

    // Draft 1 was made from instructions that are no longer standing.
    const stale = await postJson(`${harness.url}/api/learn/accept`, { lesson: "1" });
    expect(stale.status).toBe(409);
    expect(await readFile(instructionsPath, "utf8")).toBe(`${STANDING}Rule 2.\n`);
  });

  it("says how to accept when the instructions cannot be written", async () => {
    // As when yarpod runs from a built copy: its sources are read-only.
    const { harness, instructionsPath } = await rig();
    expect((await learnOnce(harness, {})).result.lesson).toBe("1");
    await chmod(dirname(instructionsPath), 0o555);
    try {
      const refused = await postJson(`${harness.url}/api/learn/accept`, { lesson: "1" });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toContain(instructionsPath);
      expect(refused.body.error).toContain(join(lessonsDir(harness), "1.md"));
      expect(refused.body.error).toContain("pnpm start");
    } finally {
      await chmod(dirname(instructionsPath), 0o755);
    }
    expect(await readFile(instructionsPath, "utf8")).toBe(STANDING);
  });

  it("keeps a lesson waiting until it is accepted or dismissed", async () => {
    const { harness } = await rig();
    const waiting = async () => ((await getJson(`${harness.url}/api/learn`)).body as any).job;
    expect(await waiting()).toBeNull();
    const first = await learnOnce(harness, {});
    expect(await waiting()).toMatchObject({ job: first.job, state: "done", result: first.result });
    const dismiss = (job: string) => postJson(`${harness.url}/api/learn/dismiss`, { job });
    expect((await dismiss(first.job)).body).toEqual({ job: null });
    expect(await waiting()).toBeNull();
    const second = await learnOnce(harness, {});
    expect((await waiting()).job).toBe(second.job);
    // A page that still shows the first one closes that one, not this.
    expect((await dismiss(first.job)).body).toMatchObject({ job: { job: second.job } });
    expect((await waiting()).job).toBe(second.job);
    expect((await postJson(`${harness.url}/api/learn/dismiss`, {})).status).toBe(400);
    // Nor can that page accept it: this one was made from the same instructions.
    const older = { lesson: first.result.lesson };
    expect((await postJson(`${harness.url}/api/learn/accept`, older)).status).toBe(409);
    // The draft is in the log: its file is for the owner to read.
    await rm(lessonsDir(harness), { recursive: true });
    const { lesson } = second.result;
    expect((await postJson(`${harness.url}/api/learn/accept`, { lesson })).status).toBe(200);
    expect(await waiting()).toBeNull();
  });

  it("gives a draft a number that no draft ever had, though the files of older ones are gone", async () => {
    const { harness } = await rig();
    expect((await learnOnce(harness, {})).result.lesson).toBe("1");
    await rm(lessonsDir(harness), { recursive: true });
    expect((await learnOnce(harness, {})).result.lesson).toBe("2");
  });

  it("answers 404 for a draft that does not exist, and writes nothing", async () => {
    const { harness, instructionsPath } = await rig();
    expect((await learnOnce(harness, {})).result.lesson).toBe("1");
    const eventsPath = join(harness.stateDir, "events.jsonl");
    const eventsBefore = await readFile(eventsPath, "utf8");
    for (const lesson of ["7", "01", "1.md", "../lessons/1", "../proposals/1"]) {
      const refused = await postJson(`${harness.url}/api/learn/accept`, { lesson });
      expect(refused.status, lesson).toBe(404);
    }
    expect(await readFile(instructionsPath, "utf8")).toBe(STANDING);
    expect(await readFile(eventsPath, "utf8")).toBe(eventsBefore);
  });

  it("runs one Learn job at a time", async () => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const { harness } = await rig(undefined, gate);
    const first = await postJson(`${harness.url}/api/learn`, {});
    const second = await postJson(`${harness.url}/api/learn`, {});
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    // A lesson accepted now would change what the one that runs drafts from.
    const accepted = await postJson(`${harness.url}/api/learn/accept`, { lesson: "1" });
    expect(accepted.status).toBe(409);
    release();
    expect((await jobEnd(harness, first.body.job)).state).toBe("done");
    expect((await postJson(`${harness.url}/api/learn`, {})).status).toBe(200);
  });
});

describe("Learn's reading of the state", () => {
  it("stops when the applied proposal is not kept", () => {
    expect(() => stateWithApplied(STATE, 9)).toThrow("no such proposal is kept");
  });

  it("writes a cold open's score as its two ends", () => {
    const text = scoreText({ ...SCORE, coldOpen: { startFrames: 24, endFrames: -6 } });
    expect(text.split("\n").at(-1)).toBe("cold open: start +1.00 s, end -0.25 s");
  });
});
