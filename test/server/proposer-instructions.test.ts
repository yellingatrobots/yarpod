// Goal: `propose` runs with the instructions it is given in place of the
// standing file's text, which is what lets a replay use the proposer's own
// prompt. Method: assist's stand-in Claude executable; no model is called.
import { expect, it } from "vitest";
import { propose } from "../../src/assist/index.ts";
import { episode } from "../assist/episode.ts";
import { program } from "../assist/program.ts";

function recording() {
  const source = episode();
  const part = source.parts[0]!;
  const josh = {
    ...part.takes.josh,
    words: [{ text: "Welcome!", start: 2, end: 2.5, confidence: 1 }],
  };
  return { ...source, parts: [{ ...part, takes: { ...part.takes, josh } }] };
}

const ANSWER = {
  show: { start: 2, end: 90, turns: [1], reason: "The greeting" },
  coldOpen: [],
  segments: [],
  cuts: [],
};

it("uses the given instructions for that run, and the standing ones without them", async () => {
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify(ANSWER)}}));`,
  );
  const given = await propose(recording(), { instructions: "Cut nothing at all.\n" });
  expect(given.log.prompt.system).toBe("Cut nothing at all.\n");
  const standing = await propose(recording(), {});
  expect(standing.log.prompt.system).toContain("Yelling at Robots");
  expect(given.log.prompt.user).toBe(standing.log.prompt.user);
});

it("refuses empty instructions before launching a model", async () => {
  await expect(propose(recording(), { instructions: " \n" })).rejects.toThrow(/empty instructions/);
});
