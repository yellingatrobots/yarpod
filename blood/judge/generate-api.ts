// Only direct imports by the unchanged generation tests are redirected here.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { drawnFrom, RANDOM, VARIETY_PARTS } from "../../src/core/variety.ts";
import type { Catalogue, VideoModel } from "../../src/generate/catalogue.ts";
import type { LedgerEntry } from "../../src/generate/ledger.ts";
import type { StillAlternate, StillsOptions, StillsWatch } from "../../src/generate/stills.ts";
import type { VarietyRequest } from "../../src/generate/variety.ts";
import { invokeAsync, response } from "./run.ts";

import { CeilingError } from "./generate-fixture.ts";
export * from "./generate-fixture.ts";
export const keyFromDotenv = (text: string) => call("generateDotenv", { text });
function call(op: string, fields: object = {}) {
  const r = response({ op, ...fields });
  if (r.error === "CeilingError") throw new CeilingError(r.message);
  if (r.error) throw new Error(r.message);
  return r.ok;
}
export const loadCatalogue = (): Catalogue => call("generateLoad");
export const parseCatalogue = (data: unknown) => call("generateCatalogue", { data });
export const modelOf = (catalogue: Catalogue, id: string) =>
  call("generateModelOf", { catalogue, id });
export const priceOf = (catalogue: Catalogue, model: VideoModel, seconds: number, now: Date) =>
  call("generatePrice", { catalogue, model, seconds, now });
export const deadlineSecondsOf = (model: VideoModel, seconds: number) =>
  call("generateDeadline", { model, seconds });
export const buildGraph = (model: VideoModel, inputs: unknown) =>
  call("generateGraph", { model, inputs });
export const nextFreeStem = (files: string[], stem: string, from = 1) =>
  call("generateStem", { files, stem, from });
export const fileStill = (request: object) => invokeAsync({ op: "generateFile", ...request });
export const fileVideo = (request: object) =>
  invokeAsync({ op: "generateFile", ...request, video: true });
export const readEntries = (path: string) => call("generateEntries", { path });

// Replay the ledger through Blood. Only publish the new projection after the
// test's record callback accepts the entry.
export class Ledger {
  entries: LedgerEntry[];
  ceilingCredits: number;
  totalCredits = 0;
  remainingCredits = 0;
  record: (entry: LedgerEntry) => void;
  constructor(ceiling: number, entries: LedgerEntry[] = [], record = (_: LedgerEntry) => {}) {
    this.entries = [...entries];
    this.ceilingCredits = ceiling;
    this.record = record;
    this.apply([]);
  }
  apply(commands: object[]) {
    const r = call("generateLedger", {
      ceiling: this.ceilingCredits,
      entries: this.entries,
      commands,
    });
    for (const entry of r.records) {
      this.record(entry);
      this.entries.push(entry);
    }
    this.totalCredits = r.total;
    this.remainingCredits = r.remaining;
    return r.records[0]?.id;
  }
  commit(entry: LedgerEntry) {
    this.record(entry);
    this.entries.push(entry);
    this.apply([]);
  }
  reserve(label: string, credits: number) {
    return this.apply([{ label, credits }]);
  }
  release(id: string, reason: string) {
    this.apply([{ id, reason }]);
  }
}

export const { kinds: STILL_KINDS, framing: SATIRE_FRAMING } = call("generateConstants");
export const scaffold = (request: object) => call("generatePrompt", { request }).sent;
export const codexInstructions = (request: string, refs: string[]) =>
  call("generateInstructions", { request, refs });
export const codexArguments = (instructions: string, work: string, last: string) =>
  call("generateArguments", { instructions, work, last });
export const isRefusal = (words: string) => call("generateRefusal", { words });
export function stillDirections({ random = Math.random, ...request }: VarietyRequest) {
  const chances: number[] = [];
  const n = request.count - Number(request.firstAsWritten === true);
  for (const part of VARIETY_PARTS) {
    if (request.variety[part] !== RANDOM) continue;
    const pool = drawnFrom(part, request.kind === "cover");
    for (let left = n; left > 0; left -= pool.length) for (const _ of pool) chances.push(random());
  }
  return call("generateDraw", { request, chances });
}

export async function generateStills(
  request: object,
  options: StillsOptions = {},
  watch: StillsWatch = {},
) {
  const child = spawn(new URL("../out/yarpod", import.meta.url).pathname, [], {
    env: options.environment ?? process.env,
    timeout: 30000,
    killSignal: "SIGKILL",
  });
  const ended = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.stdin.once("error", reject);
    child.once("close", resolve);
  });
  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (part) => {
    errors += part;
  });
  const { codex = "codex", codexHome, deadlineMs = 25000 } = options;
  child.stdin.end(
    JSON.stringify({ op: "generateStills", request, codex, codexHome, deadlineMs, stream: true }),
  );
  let result: StillAlternate[] | undefined;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const r = JSON.parse(line);
      if (r.error) throw new Error(r.message);
      if (r.started) watch.started?.();
      else if (r.alternate) watch.settled?.(r.index, r.alternate);
      else result = r.ok;
    }
  } finally {
    if (!result) child.kill();
    await ended;
  }
  if (!result || (await ended) !== 0) throw new Error(`stills worker failed: ${errors}`);
  return result;
}
