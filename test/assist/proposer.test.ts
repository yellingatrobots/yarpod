// Goal: exercise the public API without a model call. Method: a Claude executable and a parser stand-in.
import { expect, it } from "vitest";
import { propose } from "../../src/assist/index.ts";
import { episode } from "./episode.ts";
import { EDGES_STAY, program } from "./program.ts";

it("uses the standing instructions and note, then validates and logs the repaired set", async () => {
  const source = episode();
  const part = source.parts[0]!;
  const josh = {
    ...part.takes.josh,
    words: [{ text: "Welcome!", start: 2, end: 2.5, confidence: 1 }],
  };
  const recording = {
    ...source,
    parts: [{ ...part, takes: { ...part.takes, josh }, claps: [24] }],
  };
  const draft = {
    show: { start: 2.1, end: 90, turns: [1], reason: "Fresh\ngreeting" },
    coldOpen: [],
    segments: [],
    cuts: [{ start: 3, end: 5, certainty: "certain", turns: [2], reason: "Bad citation" }],
  };
  const args = await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify(draft)}}));`,
    EDGES_STAY,
  );
  let parsed = false;
  const { decisions, log } = await propose(recording, {
    note: "Keep the jokes.",
    parseDecisions(value, episode) {
      parsed = true;
      expect(episode).toBe(recording);
      expect(value).toMatchObject([
        { kind: "show", range: { start: 48, end: 2160 }, reason: "Fresh greeting" },
      ]);
      if (!Array.isArray(value)) throw new Error("not an array");
      return value;
    },
  });
  expect(parsed).toBe(true);
  expect(decisions).toHaveLength(1);
  expect(log.prompt.system).toContain("Yelling at Robots");
  expect(log.prompt.user).toContain("Keep the jokes.");
  expect(log.prompt.user).toContain("1 J 2 Welcome!");
  expect(log.prompt.user).toContain("Claps (s): 1");
  expect(log.prompt.user).toContain("2.5–100");
  expect(log.model).toBe("fable");
  expect(JSON.parse(log.raw)).toEqual({
    ...draft,
    show: { ...draft.show, reason: "Fresh greeting" },
  });
  expect(log.dropped).toHaveLength(1);
  expect((await args()).slice(0, 5)).toEqual(["-p", "--model", "fable", "--effort", "high"]);
});

it("logs clamped fields and scrubs model text even in the saved answer", async () => {
  const source = episode();
  const part = source.parts[0]!;
  const josh = { ...part.takes.josh, words: [{ text: "Hi", start: 2, end: 3, confidence: 1 }] };
  const draft = {
    show: { start: 2, end: 100.05, turns: [1], reason: "Hi\u001b[2K\u0000" + "!".repeat(2000) },
    coldOpen: [],
    segments: [],
    cuts: [],
  };
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output: ${JSON.stringify(draft)}}))`,
  );
  const { log, decisions } = await propose(
    { ...source, parts: [{ ...part, takes: { ...part.takes, josh } }] },
    {},
  );
  expect(log.clamped).toEqual([expect.stringContaining("show.end")]);
  expect(log.dropped).toEqual([]);
  expect(JSON.parse(log.raw).show.reason).toBe(decisions[0]!.reason);
  expect(decisions[0]!.reason).toMatch(/^Hi!+…$/u);
});

it("refuses an empty transcript before launching a model", async () => {
  await expect(propose(episode(), {})).rejects.toThrow(/transcript/);
});
