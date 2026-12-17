// Goal: a real model drafts a lesson about the show from real corrections on episode 29.
// Method: opt-in. YARPOD_LEARN_STATE names a scratch copy of the episode's state folder with
// corrections made by hand; one model call, and two more with YARPOD_LEARN_REPLAY=1
// for a fresh comparison of standing and drafted instructions.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { correctionsOf, draftLesson, notesOf, readState, replay } from "../../src/assist/index.ts";
import { scoreLines } from "../../src/assist/learn.ts";
import { routes } from "../../src/assist/routes.ts";
import { parseDecisions } from "../../src/core/index.ts";
import { episode29, episode29Dir } from "./episode.ts";

it(
  "episode 29: a lesson from hand-made corrections",
  { timeout: routes.learn.deadlineMs + routes.proposer.deadlineMs + 10000 },
  async ({ skip }) => {
    if (process.env.YARPOD_LIVE_ASSIST !== "1") {
      skip("Set YARPOD_LIVE_ASSIST=1 to authorize model calls");
    }
    const dir = process.env.YARPOD_LEARN_STATE;
    if (!dir || !existsSync(dir) || !existsSync(episode29Dir)) {
      console.warn(
        "Skipping live Learn: set YARPOD_LEARN_STATE to a corrected copy of a state folder",
      );
      skip("No corrected state folder, or episode 29 is not prepared");
      return;
    }
    const episode = await episode29();
    const state = await readState(dir, episode, parseDecisions);
    const corrections = correctionsOf(state, episode);
    const notes = notesOf(state);
    expect(corrections.length + notes.length).toBeGreaterThan(0);
    const instructions = await readFile(
      new URL("../../src/assist/instructions/proposer.md", import.meta.url),
      "utf8",
    );
    const runner = process.env.YARPOD_LEARN_RUNNER === "codex" ? "codex" : "claude";
    const lesson = await draftLesson(corrections, notes, instructions, { runner });
    console.log(
      [
        "Corrections",
        ...corrections.map(({ text }) => `- ${text}`),
        "Notes",
        ...notes.map((note) => `- ${note}`),
        "Reasons",
        ...lesson.reasons.map((reason) => `- ${reason}`),
        lesson.diff || "(no edit proposed)",
      ].join("\n"),
    );
    expect(lesson.reasons.length).toBeGreaterThan(0);
    expect(lesson.instructions).toContain("# Editing Yelling at Robots");
    if (process.env.YARPOD_LEARN_REPLAY !== "1" || !lesson.diff) return;
    const result = await replay(episode, state.decisions, lesson.instructions, { runner });
    console.log(
      [
        "Replay, before",
        ...scoreLines(result.before),
        "Replay, after",
        ...scoreLines(result.after),
        "The starting point would change",
        ...result.changes.map((change) => `- ${change}`),
      ].join("\n"),
    );
    expect(result.before.cuts.missing).toBeGreaterThan(0);
  },
);
