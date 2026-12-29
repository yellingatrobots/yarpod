// Goal: the second look moves the edges of the cuts and nothing else. Method: a Claude stand-in that gives
// the proposal first and the edges second, and the public `propose`.
import { expect, it } from "vitest";
import { propose } from "../../src/assist/index.ts";
import type { CutDecision } from "../../src/core/types.ts";
import { episode } from "./episode.ts";
import { program } from "./program.ts";

const spoken = [
  ["Welcome.", 2, 3],
  ["That", 20, 20.5],
  ["works.", 20.6, 21],
  ["So,", 24, 24.5],
  ["the", 25, 25.3],
  ["Doorbell!", 30, 31],
  ["Anyway,", 40, 41],
  ["it", 41.2, 41.5],
  ["runs.", 41.6, 42],
] as const;
const recording = () => {
  const source = episode();
  const part = source.parts[0]!;
  const words = spoken.map(([text, start, end]) => ({ text, start, end, confidence: 1 }));
  return {
    ...source,
    parts: [{ ...part, takes: { ...part.takes, josh: { ...part.takes.josh, words } } }],
  };
};
const cut = { start: 30, end: 40, certainty: "certain", turns: [2], reason: "Doorbell" };
const draft = {
  show: { start: 2, end: 90, turns: [1], reason: "Greeting" },
  coldOpen: [],
  segments: [],
  cuts: [cut],
};
const claude = (first: object, second: object) =>
  program(
    "claude",
    `const edges = system.includes('exact edges');
console.log(JSON.stringify({structured_output: edges ? ${JSON.stringify(second)} : ${JSON.stringify(first)}}));`,
  );
const cutsOf = async () => {
  const { decisions, log } = await propose(recording(), {});
  return { cuts: decisions.filter((d): d is CutDecision => d.kind === "cut"), log };
};

it("starts the cut where the second look says, and tells it when each sentence is said", async () => {
  const run = await claude(draft, { cuts: [{ cut: 1, start: 21, end: 40, reason: "“So, the”" }] });
  const { cuts, log } = await cutsOf();
  expect(cuts.map((c) => c.range)).toEqual([{ start: 21 * 24, end: 40 * 24 }]);
  expect(cuts[0]).toMatchObject({ certainty: "certain", reason: "Doorbell" });
  expect(log.edges!.prompt.user).toContain("20.0-21.0 J: That works.");
  expect(log.edges!.prompt.user).toContain("40.0-42.0 J: Anyway, it runs.");
  expect(await run.calls()).toHaveLength(2);
});

it("keeps the proposer's edges where the second look gives none that can be used", async () => {
  for (const answer of [
    [],
    [{ cut: 1, start: 40, end: 30, reason: "" }],
    [{ cut: 7, start: 1, end: 2, reason: "" }],
  ]) {
    await claude(draft, { cuts: answer });
    expect((await cutsOf()).cuts.map((c) => c.range)).toEqual([{ start: 30 * 24, end: 40 * 24 }]);
  }
});

it("asks nothing more about a proposal without cuts", async () => {
  const run = await claude({ ...draft, cuts: [] }, {});
  const { log } = await cutsOf();
  expect(log.edges).toBeNull();
  expect(await run.calls()).toHaveLength(1);
});
