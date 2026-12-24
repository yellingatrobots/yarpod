// Goal: every catalogue entry builds a graph Comfy can take, at the length
// asked for, and prices as its provider's formula says.
// Method: build each model's graph for each length it accepts and look for
// what was put in; prices against figures worked out by hand from the badges.
import { describe, expect, it } from "vitest";
import {
  buildGraph,
  deadlineSecondsOf,
  GATE_KINDS,
  loadCatalogue,
  modelOf,
  parseCatalogue,
  priceOf,
} from "../../src/generate/catalogue.ts";
import type { GraphValue } from "../../src/generate/catalogue.ts";
import { STILL_ROUTES, stillRouteOf } from "../../src/generate/routes.ts";

const catalogue = loadCatalogue();
const NOW = new Date("2026-12-16T12:00:00.000Z");
const PROMPT = "The hand sets him down in the big chair; he straightens his $JACKET.";

function leaves(value: GraphValue): (string | number | boolean)[] {
  if (typeof value !== "object") return [value];
  if (Array.isArray(value)) return value.flatMap((item: GraphValue) => leaves(item));
  return Object.values(value).flatMap(leaves);
}

describe("the catalogue", () => {
  it("holds the 19 models, each with a gate, its sentence and its source", () => {
    expect(catalogue.models).toHaveLength(19);
    expect(catalogue.creditsPerUsd).toBe(211);
    for (const model of catalogue.models) {
      expect(GATE_KINDS).toContain(model.gate.kind);
      expect(model.gate.quote.length).toBeGreaterThan(10);
      expect(model.gate.url).toMatch(/^https:\/\//);
    }
    const kinds = new Set(catalogue.models.map((model) => model.gate.kind));
    expect([...kinds].sort()).toEqual(
      ["anti-deception", "bans-parody", "blocks-real-people", "needs-permission", "unknown"].sort(),
    );
  });

  const cases = catalogue.models.flatMap((model) =>
    model.seconds.map((seconds) => ({ id: model.id, seconds })),
  );

  it.each(cases)("builds $id at $seconds s with nothing left to fill in", ({ id, seconds }) => {
    const model = modelOf(catalogue, id);
    const graph = buildGraph(model, { image: "still.png", prompt: PROMPT, seconds, seed: 77 });
    const values = Object.values(graph).flatMap((node) =>
      Object.values(node.inputs).flatMap(leaves),
    );
    const texts = values.filter((value) => typeof value === "string");
    // The only `$` left is the one in the owner's own prompt.
    expect(texts.filter((text) => text.includes("$") && !text.includes(PROMPT))).toEqual([]);
    expect(texts.filter((text) => text.includes(PROMPT))).toHaveLength(1);
    expect(texts).toContain("still.png");
    expect(values).toContain(77);
    // The length is there as a number, as text, or in the prompt of a model that takes it in words.
    const stated =
      values.includes(seconds) ||
      texts.includes(String(seconds)) ||
      texts.some((text) => text.includes(`${seconds}-second`));
    expect(stated).toBe(true);
    expect(graph[model.saveNode]?.class_type).toBe("SaveVideo");
    expect(graph).not.toBe(model.graph);
  });

  it("prices by each kind of formula", () => {
    const price = (id: string, seconds: 8 | 10 | 12, now = NOW) =>
      priceOf(catalogue, modelOf(catalogue, id), seconds, now);
    // floor(900 * (24 * 8 + 1)) / 1000 * 0.015301 * 211, the figure of report 17.
    expect(price("seedance-2-5", 8).credits).toBe(560.8);
    // 0.2002 * 12 * 211
    expect(price("wan-3-0-prime", 12).credits).toBe(506.91);
    // (0.14 * 8 + 0.01) * 1.43 * 211
    expect(price("grok-imagine-video-1-5", 8).credits).toBe(340.96);
    // 0.35178 * 10 * 211; 0.266 credits * 750 GPU seconds.
    expect(price("kling-4-5-preview", 10).credits).toBe(742.26);
    expect(price("minimax-h3-open", 10).credits).toBe(199.5);
    // ceil(27 * 8 / 50) * 0.0572 * 211
    expect(price("creatify-boreal-h3", 8).credits).toBe(60.35);
    // 0.266 credits * 600 GPU seconds
    expect(price("minimax-h3-open", 8)).toMatchObject({ credits: 159.6, guardCredits: 159.6 });
    // Its length is only asked for in words: the guard counts the 15 s maximum.
    const omni = price("gemini-omni-flash-1-2", 8);
    expect(omni.credits).toBe(167.79);
    expect(omni.guardCredits).toBe(314.61);
    // A price that changes on a date.
    expect(price("flux-3-1-quality", 8).credits).toBe(144.84);
    expect(price("flux-3-1-quality", 8, new Date("2027-02-01T00:00:00Z")).credits).toBe(289.67);
    for (const model of catalogue.models) {
      for (const seconds of model.seconds) {
        const cost = priceOf(catalogue, model, seconds, NOW);
        expect(cost.guardCredits).toBeGreaterThanOrEqual(cost.credits);
        expect(cost.usd).toBeCloseTo(cost.credits / 211, 10);
      }
    }
  });

  it("offers every length but where the model has another list", () => {
    const lengths = Object.fromEntries(catalogue.models.map(({ id, seconds }) => [id, seconds]));
    expect(lengths["veo-3-1-generate"]).toEqual([8]);
    expect(lengths["ltx-2-5-pro"]).toEqual([8, 10]);
    delete lengths["veo-3-1-generate"];
    delete lengths["ltx-2-5-pro"];
    for (const seconds of Object.values(lengths)) expect(seconds).toEqual([8, 10, 12]);
  });

  it("gives a GPU-billed model its budget as its deadline, and the others half an hour", () => {
    expect(deadlineSecondsOf(modelOf(catalogue, "minimax-h3-open"), 12)).toBe(900);
    expect(deadlineSecondsOf(modelOf(catalogue, "seedance-2-5"), 12)).toBe(1800);
  });

  it("names the ids there are when asked for one there is not", () => {
    expect(() => modelOf(catalogue, "sora")).toThrow(
      /unknown video model "sora". Known: .*seedance-2-5/,
    );
  });

  it("rejects a catalogue that is wrong, naming what", () => {
    expect(() => parseCatalogue({ credits_per_usd: 211 })).toThrow(/models is not a list/);
    expect(() => parseCatalogue({ credits_per_usd: 211, models: [{ id: "x" }] })).toThrow(
      /model x.durations is not a list/,
    );
  });
});

describe("the still routes", () => {
  it("start with Codex, always, and show a gate for every route", () => {
    expect(STILL_ROUTES[0]).toMatchObject({ id: "codex", via: "codex", implemented: true });
    expect(STILL_ROUTES.slice(1).every((route) => route.via === "comfy")).toBe(true);
    for (const route of STILL_ROUTES) expect(GATE_KINDS).toContain(route.gate.kind);
    expect(stillRouteOf("codex").id).toBe("codex");
  });

  it("say so when a route that is not built is chosen", () => {
    expect(() => stillRouteOf("comfy-flux-2-pro")).toThrow(/FLUX.2 Pro is listed but not built/);
    expect(() => stillRouteOf("dall-e")).toThrow(/unknown still route/);
  });
});
