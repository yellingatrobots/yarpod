/**
 * The video models the show can use on Comfy Cloud: for each its graph, the
 * lengths it accepts, what it costs and its gate. `catalogue.json` is the
 * data; this file turns it into typed values and computes prices and graphs.
 */
import { readFileSync } from "node:fs";
import { assert } from "../core/assert.ts";

export const GATE_KINDS = [
  "none",
  "anti-deception",
  "needs-permission",
  "blocks-real-people",
  "bans-parody",
  "unknown",
] as const;
export type GateKind = (typeof GATE_KINDS)[number];

/** What a provider says about real people, in its own words. */
export interface Gate {
  readonly kind: GateKind;
  /** The sentence the kind rests on, verbatim. */
  readonly quote: string;
  /** Where the sentence was read. */
  readonly url: string;
}

export const VIDEO_SECONDS = [8, 12] as const;
export type VideoSeconds = (typeof VIDEO_SECONDS)[number];

interface PricePhase {
  /** The rate applies while the date is before this; the last phase has none. */
  readonly before: Date | null;
  readonly usdPerSecond: number;
}

export type Price =
  | {
      readonly kind: "per_second";
      readonly phases: readonly PricePhase[];
      readonly usdFlat: number;
      readonly multiplier: number;
      /** The model may run this long whatever was asked; the ledger counts it. */
      readonly guardSeconds: number;
    }
  | {
      readonly kind: "tokens";
      readonly tokensPerFrame: number;
      readonly framesPerSecond: number;
      readonly framesExtra: number;
      readonly usdPer1kTokens: number;
    }
  | {
      readonly kind: "stepped";
      readonly unitsPerSecond: number;
      readonly unitsPerStep: number;
      readonly usdPerStep: number;
    }
  | {
      readonly kind: "gpu_time";
      readonly creditsPerGpuSecond: number;
      /** GPU seconds allowed per video length; the job is cancelled at it. */
      readonly gpuSecondsBudget: Readonly<Record<string, number>>;
    };

export type GraphValue =
  string | number | boolean | readonly GraphValue[] | { readonly [key: string]: GraphValue };

/** A Comfy workflow in API format: node id to node. */
export type Graph = Readonly<Record<string, GraphNode>>;
export interface GraphNode {
  readonly class_type: string;
  readonly inputs: Readonly<Record<string, GraphValue>>;
}

export interface VideoModel {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  /** The lengths the show uses that this model accepts. */
  readonly seconds: readonly VideoSeconds[];
  readonly gate: Gate;
  readonly price: Price;
  /** The price in words, for the picker. */
  readonly priceFormula: string;
  /** The node whose output is the video. */
  readonly saveNode: string;
  /** With `$IMAGE`, `$PROMPT`, `$DURATION`, `$DURATION_STRING` and `$SEED` to fill in. */
  readonly graph: Graph;
  /** Wraps the motion prompt for a model that takes its length in words. */
  readonly promptTemplate: string | null;
}

export interface Catalogue {
  readonly creditsPerUsd: number;
  readonly models: readonly VideoModel[];
}

/** Smallest maximum among the catalogue's seed inputs. */
export const SEED_MAX = 2147483646;

const PLACEHOLDER = /^\$[A-Z_]+$/;

type Fields = Readonly<Record<string, unknown>>;

function fail(where: string, problem: string): never {
  throw new Error(`catalogue: ${where} ${problem}`);
}

function fieldsOf(value: unknown, where: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(where, "is not an object");
  }
  return value as Fields;
}

function textOf(value: unknown, where: string): string {
  if (typeof value !== "string" || value === "") return fail(where, "is not text");
  return value;
}

function positiveOf(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return fail(where, "is not a positive number");
  }
  return value;
}

function optionalNumberOf(value: unknown, otherwise: number, where: string): number {
  if (value === undefined) return otherwise;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fail(where, "is not a number");
  }
  return value;
}

function parsePhases(price: Fields, where: string): PricePhase[] {
  if (price.phases === undefined) {
    return [
      { before: null, usdPerSecond: positiveOf(price.usd_per_second, `${where}.usd_per_second`) },
    ];
  }
  if (!Array.isArray(price.phases) || price.phases.length === 0) {
    return fail(`${where}.phases`, "is not a list of phases");
  }
  const phases = price.phases.map((entry: unknown, index): PricePhase => {
    const phase = fieldsOf(entry, `${where}.phases[${index}]`);
    const before = phase.before === undefined ? null : new Date(textOf(phase.before, "before"));
    if (before !== null && Number.isNaN(before.getTime())) {
      return fail(`${where}.phases[${index}].before`, "is not a date");
    }
    return { before, usdPerSecond: positiveOf(phase.usd_per_second, `${where}.usd_per_second`) };
  });
  if (phases.at(-1)?.before !== null) fail(`${where}.phases`, "has no open-ended last phase");
  return phases;
}

function parsePrice(value: unknown, where: string): Price {
  const price = fieldsOf(value, where);
  switch (price.kind) {
    case "per_second":
      return {
        kind: "per_second",
        phases: parsePhases(price, where),
        usdFlat: optionalNumberOf(price.usd_flat, 0, `${where}.usd_flat`),
        multiplier: optionalNumberOf(price.multiplier, 1, `${where}.multiplier`),
        guardSeconds: optionalNumberOf(price.guard_seconds, 0, `${where}.guard_seconds`),
      };
    case "tokens":
      return {
        kind: "tokens",
        tokensPerFrame: positiveOf(price.tokens_per_frame, `${where}.tokens_per_frame`),
        framesPerSecond: positiveOf(price.frames_per_second, `${where}.frames_per_second`),
        framesExtra: optionalNumberOf(price.frames_extra, 0, `${where}.frames_extra`),
        usdPer1kTokens: positiveOf(price.usd_per_1k_tokens, `${where}.usd_per_1k_tokens`),
      };
    case "stepped":
      return {
        kind: "stepped",
        unitsPerSecond: positiveOf(price.units_per_second, `${where}.units_per_second`),
        unitsPerStep: positiveOf(price.units_per_step, `${where}.units_per_step`),
        usdPerStep: positiveOf(price.usd_per_step, `${where}.usd_per_step`),
      };
    case "gpu_time": {
      const budget = fieldsOf(price.gpu_seconds_budget, `${where}.gpu_seconds_budget`);
      const gpuSecondsBudget: Record<string, number> = {};
      for (const [seconds, allowed] of Object.entries(budget)) {
        gpuSecondsBudget[seconds] = positiveOf(allowed, `${where}.gpu_seconds_budget.${seconds}`);
      }
      return {
        kind: "gpu_time",
        creditsPerGpuSecond: positiveOf(price.credits_per_gpu_second, `${where}.credits_per_gpu`),
        gpuSecondsBudget,
      };
    }
    default:
      return fail(`${where}.kind`, `is not a known price kind: ${String(price.kind)}`);
  }
}

function parseGate(value: unknown, where: string): Gate {
  const gate = fieldsOf(value, where);
  const kind = GATE_KINDS.find((known) => known === gate.kind);
  if (kind === undefined) return fail(`${where}.kind`, `is not a known gate: ${String(gate.kind)}`);
  return {
    kind,
    quote: textOf(gate.quote, `${where}.quote`),
    url: textOf(gate.url, `${where}.url`),
  };
}

function parseGraphValue(value: unknown, where: string): GraphValue {
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => parseGraphValue(item, `${where}[${index}]`));
  }
  const fields = fieldsOf(value, where);
  const parsed: Record<string, GraphValue> = {};
  for (const [key, item] of Object.entries(fields)) {
    parsed[key] = parseGraphValue(item, `${where}.${key}`);
  }
  return parsed;
}

function parseGraph(value: unknown, where: string): Graph {
  const graph: Record<string, GraphNode> = {};
  for (const [id, entry] of Object.entries(fieldsOf(value, where))) {
    const node = fieldsOf(entry, `${where}.${id}`);
    const inputs: Record<string, GraphValue> = {};
    for (const [name, input] of Object.entries(fieldsOf(node.inputs, `${where}.${id}.inputs`))) {
      inputs[name] = parseGraphValue(input, `${where}.${id}.inputs.${name}`);
    }
    graph[id] = { class_type: textOf(node.class_type, `${where}.${id}.class_type`), inputs };
  }
  return graph;
}

function parseModel(value: unknown, index: number): VideoModel {
  const model = fieldsOf(value, `models[${index}]`);
  const id = textOf(model.id, `models[${index}].id`);
  const where = `model ${id}`;
  if (!Array.isArray(model.durations)) return fail(`${where}.durations`, "is not a list");
  const seconds = model.durations.map((entry: unknown): VideoSeconds => {
    const known = VIDEO_SECONDS.find((candidate) => candidate === entry);
    return known ?? fail(`${where}.durations`, `holds ${String(entry)}, not 8 or 12`);
  });
  if (seconds.length === 0) fail(`${where}.durations`, "is empty");
  const price = parsePrice(model.price, `${where}.price`);
  const graph = parseGraph(model.graph, `${where}.graph`);
  const saveNode = textOf(model.save_node, `${where}.save_node`);
  if (graph[saveNode]?.class_type !== "SaveVideo") fail(`${where}.save_node`, "is not a SaveVideo");
  if (price.kind === "gpu_time") {
    for (const length of seconds) {
      if (price.gpuSecondsBudget[String(length)] === undefined) {
        fail(`${where}.price.gpu_seconds_budget`, `has no budget for ${length} s`);
      }
    }
  }
  return {
    id,
    name: textOf(model.name, `${where}.name`),
    provider: textOf(model.provider, `${where}.provider`),
    seconds,
    gate: parseGate(model.gate, `${where}.gate`),
    price,
    priceFormula: textOf(fieldsOf(model.price, `${where}.price`).formula, `${where}.formula`),
    saveNode,
    graph,
    promptTemplate:
      model.prompt_template === undefined
        ? null
        : textOf(model.prompt_template, `${where}.prompt_template`),
  };
}

/** Untrusted JSON to a catalogue, or an Error naming what is wrong. */
export function parseCatalogue(value: unknown): Catalogue {
  const catalogue = fieldsOf(value, "the file");
  if (!Array.isArray(catalogue.models)) return fail("models", "is not a list");
  const models = catalogue.models.map(parseModel);
  const ids = new Set(models.map((model) => model.id));
  if (ids.size !== models.length) fail("models", "lists an id twice");
  return { creditsPerUsd: positiveOf(catalogue.credits_per_usd, "credits_per_usd"), models };
}

/** The catalogue that ships with yarpod. */
export function loadCatalogue(): Catalogue {
  const text = readFileSync(new URL("./catalogue.json", import.meta.url), "utf8");
  return parseCatalogue(JSON.parse(text));
}

/** The model with this id, or an Error that lists the ids there are. */
export function modelOf(catalogue: Catalogue, id: string): VideoModel {
  const model = catalogue.models.find((candidate) => candidate.id === id);
  if (model === undefined) {
    const known = catalogue.models.map((candidate) => candidate.id).join(", ");
    throw new Error(`unknown video model "${id}". Known: ${known}`);
  }
  return model;
}

function priceUsd(price: Exclude<Price, { kind: "gpu_time" }>, seconds: number, now: Date): number {
  switch (price.kind) {
    case "per_second": {
      const phase = price.phases.find((entry) => entry.before === null || now < entry.before);
      assert(phase !== undefined, "a price phase applies: the last one is open-ended");
      return (phase.usdPerSecond * seconds + price.usdFlat) * price.multiplier;
    }
    case "tokens": {
      const frames = price.framesPerSecond * seconds + price.framesExtra;
      return (Math.floor(price.tokensPerFrame * frames) / 1000) * price.usdPer1kTokens;
    }
    case "stepped":
      return Math.ceil((price.unitsPerSecond * seconds) / price.unitsPerStep) * price.usdPerStep;
  }
}

/** Up to the next hundredth of a credit, so an estimate is never under. */
function roundUp(credits: number): number {
  return Math.ceil(credits * 100 - 1e-6) / 100;
}

export interface Cost {
  /** What the video is expected to cost. */
  readonly credits: number;
  /** What the ledger reserves: never less than `credits`. */
  readonly guardCredits: number;
  readonly usd: number;
}

/** What a video of this length costs on this model on this date. */
export function priceOf(
  catalogue: Catalogue,
  model: VideoModel,
  seconds: VideoSeconds,
  now: Date,
): Cost {
  assert(model.seconds.includes(seconds), `${model.id} accepts ${seconds} s`);
  const price = model.price;
  let credits: number;
  let guard: number;
  if (price.kind === "gpu_time") {
    const budget = price.gpuSecondsBudget[String(seconds)];
    assert(budget !== undefined, "parseModel checked the budget for every length");
    credits = price.creditsPerGpuSecond * budget;
    guard = credits;
  } else {
    credits = priceUsd(price, seconds, now) * catalogue.creditsPerUsd;
    const guardSeconds = price.kind === "per_second" ? price.guardSeconds : 0;
    guard = priceUsd(price, Math.max(seconds, guardSeconds), now) * catalogue.creditsPerUsd;
  }
  assert(Number.isFinite(credits) && credits > 0, "a price is a positive number");
  assert(guard >= credits, "the guard is never under the estimate");
  return {
    credits: roundUp(credits),
    guardCredits: roundUp(guard),
    usd: roundUp(credits) / catalogue.creditsPerUsd,
  };
}

/** How long a job on this model may run before it is cancelled, in seconds. */
export function deadlineSecondsOf(model: VideoModel, seconds: VideoSeconds): number {
  if (model.price.kind !== "gpu_time") return JOB_DEADLINE_SECONDS;
  const budget = model.price.gpuSecondsBudget[String(seconds)];
  assert(budget !== undefined, "parseModel checked the budget for every length");
  return budget;
}

/** The bake-off's measured ceiling for a partner-node job. */
const JOB_DEADLINE_SECONDS = 1800;

export interface GraphInputs {
  /** The name Comfy gave the uploaded still. */
  readonly image: string;
  readonly prompt: string;
  readonly seconds: VideoSeconds;
  readonly seed: number;
}

function substitute(value: GraphValue, values: Readonly<Record<string, GraphValue>>): GraphValue {
  if (typeof value === "string") {
    if (!PLACEHOLDER.test(value)) return value;
    const filled = values[value];
    assert(filled !== undefined, `the graph's placeholder ${value} is known`);
    return filled;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item: GraphValue) => substitute(item, values));
  const filled: Record<string, GraphValue> = {};
  for (const [key, item] of Object.entries(value)) filled[key] = substitute(item, values);
  return filled;
}

/** The model's graph with the still, the prompt, the length and the seed filled in. */
export function buildGraph(model: VideoModel, inputs: GraphInputs): Graph {
  assert(model.seconds.includes(inputs.seconds), `${model.id} accepts ${inputs.seconds} s`);
  assert(Number.isInteger(inputs.seed), "the seed is a whole number");
  assert(inputs.seed >= 1 && inputs.seed <= SEED_MAX, "the seed is within every model's range");
  assert(inputs.prompt.trim() !== "", "the motion prompt is not empty");
  const prompt =
    model.promptTemplate === null
      ? inputs.prompt
      : model.promptTemplate
          .replace("{duration}", String(inputs.seconds))
          .replace("{prompt}", () => inputs.prompt);
  const values = {
    $IMAGE: inputs.image,
    $PROMPT: prompt,
    $DURATION: inputs.seconds,
    $DURATION_STRING: String(inputs.seconds),
    $SEED: inputs.seed,
  };
  const graph: Record<string, GraphNode> = {};
  for (const [id, node] of Object.entries(model.graph)) {
    const inputsFilled: Record<string, GraphValue> = {};
    for (const [name, value] of Object.entries(node.inputs)) {
      inputsFilled[name] = substitute(value, values);
    }
    graph[id] = { class_type: node.class_type, inputs: inputsFilled };
  }
  return graph;
}
