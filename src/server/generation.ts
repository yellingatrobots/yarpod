/**
 * What the server asks of generation, and the real thing behind it: stills
 * through Codex and video through Comfy, on the episode's own credit ledger
 * in `<state>/ledger.jsonl`, each kind within generate's limit on how many
 * run at once.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert } from "../core/assert.ts";
import {
  CREDITS_PER_USD,
  Jobs,
  fileStill,
  fileVideo,
  generateStills,
  generateVideo,
  loadApiKey,
  loadCatalogue,
  makeComfyClient,
  openLedger,
  priceOf,
  scaffold,
  startBakeoff,
  VIDEO_SECONDS,
} from "../generate/index.ts";
import type {
  BakeoffRequest,
  ComfyClient,
  Filing,
  JobKind,
  StillAlternate,
  StillsRequest,
  StillsWatch,
  VideoOutcome,
  VideoRequest,
} from "../generate/index.ts";
import type { LedgerView, ModelView } from "./api.ts";
import { scaleStill, type ScaleStill } from "./art.ts";

/** How one model of a bake-off ended: exactly one of `file`, `refused` and `failed` is set. */
export interface BakeoffEntry {
  readonly model: string;
  readonly file: string | null;
  /** The model's words. */
  readonly refused: string | null;
  readonly failed: string | null;
  /** From the bake-off's start to this model's end. */
  readonly elapsedMs: number;
}

export interface GenerateDeps {
  models(): ModelView[];
  ledger(): LedgerView;
  /** The whole text the image model is handed for a stills request: the owner's prompt in its scaffold. */
  sent(request: Pick<StillsRequest, "kind" | "prompt" | "references" | "title">): string;
  /** `watch` is told when the set's turn comes and as each alternate ends. */
  stills(request: StillsRequest, watch?: StillsWatch): Promise<StillAlternate[]>;
  /** A CeilingError when it does not fit under the ceiling; nothing is sent. */
  video(request: VideoRequest): Promise<VideoOutcome>;
  /** One entry per model, in the order given. A CeilingError when the set does not fit. */
  bakeoff(request: BakeoffRequest): Promise<BakeoffEntry[]>;
  fileStill(filing: Filing): Promise<string>;
  fileVideo(filing: Filing): Promise<string>;
  /** A picture scaled to fill a size exactly, for a cover or a thumbnail. */
  scaleStill: ScaleStill;
}

export interface GenerationOptions {
  /** The episode's state folder. */
  readonly stateDir: string;
  readonly ceilingUsd?: number;
  /** Stand-ins, for tests. */
  readonly client?: ComfyClient;
  readonly stills?: Parameters<typeof generateStills>[1];
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Restated from `src/generate/catalogue.ts`, which `index.ts` does not export it from. */
const SEED_MAX = 2147483646;

/** The library's folder for one episode, as generate's filing names it. */
export function assetsDirOf(library: string, episode: number): string {
  assert(
    Number.isInteger(episode) && episode > 0,
    "an episode's number is a positive whole number",
  );
  return join(library, "ASSETS", `episode${String(episode).padStart(2, "0")}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * What each model's file is like, for the picker. The parsed catalogue does
 * not carry it, so it is read from the catalogue's data.
 */
function outputs(): Map<string, string> {
  const url = new URL("../generate/catalogue.json", import.meta.url);
  const data: unknown = JSON.parse(readFileSync(url, "utf8"));
  if (!isRecord(data) || !Array.isArray(data.models))
    throw new Error("the catalogue lists no models");
  const result = new Map<string, string>();
  for (const model of data.models) {
    if (!isRecord(model) || typeof model.id !== "string") continue;
    const resolution = isRecord(model.output) ? model.output.resolution : undefined;
    if (typeof resolution !== "string" || typeof model.audio !== "string") {
      throw new Error(`the catalogue does not say what ${model.id} puts out`);
    }
    result.set(
      model.id,
      `${resolution}, ${model.audio.startsWith("off") ? "silent" : "with sound"}`,
    );
  }
  return result;
}

export function openGeneration(options: GenerationOptions): GenerateDeps {
  const catalogue = loadCatalogue();
  const output = outputs();
  const jobs = new Jobs();
  const ledger = openLedger(join(options.stateDir, "ledger.jsonl"), {
    ceilingUsd: options.ceilingUsd,
  });
  let client: ComfyClient | null = options.client ?? null;

  // The key is read when the first video is asked for, so stills work without one.
  async function videoDeps() {
    client ??= makeComfyClient(await loadApiKey());
    return {
      client,
      ledger,
      catalogue,
      now: () => Date.now(),
      sleep: options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms))),
      seed: () => 1 + Math.floor(Math.random() * SEED_MAX),
    };
  }

  /** Run work as one of generate's jobs, so it waits its turn among its kind. */
  function inTurn<Result>(kind: JobKind, label: string, work: () => Promise<Result>) {
    return new Promise<Result>((resolve, reject) => {
      jobs.add(kind, label, async () => {
        try {
          resolve(await work());
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
        return { refusedWith: null, result: null };
      });
    });
  }

  return {
    models() {
      const now = new Date();
      return catalogue.models.map((model) => {
        const credits = (seconds: (typeof VIDEO_SECONDS)[number]): number | null =>
          model.seconds.includes(seconds) ? priceOf(catalogue, model, seconds, now).credits : null;
        const says = output.get(model.id);
        assert(says !== undefined, `the catalogue's data has ${model.id}`);
        return {
          id: model.id,
          name: model.name,
          provider: model.provider,
          gate: model.gate.kind,
          gateNote: `${model.gate.quote} (${model.gate.url})`,
          credits8: credits(8),
          credits12: credits(12),
          output: says,
        };
      });
    },

    ledger() {
      return {
        creditsPerUsd: CREDITS_PER_USD,
        ceilingCredits: ledger.ceilingCredits,
        reservedCredits: ledger.totalCredits,
      };
    },

    sent: scaffold,

    stills(request, watch) {
      return inTurn("stills", request.name, () => generateStills(request, options.stills, watch));
    },

    video(request) {
      return inTurn("video", request.name, async () => generateVideo(request, await videoDeps()));
    },

    async bakeoff(request) {
      const started = Date.now();
      const running = await startBakeoff(jobs, request, await videoDeps());
      return Promise.all(
        running.map(async (queued, index): Promise<BakeoffEntry> => {
          const job = await jobs.settled(queued.id);
          const model = request.modelIds[index];
          assert(model !== undefined, "a bake-off has one job per model");
          const result: unknown = job.result;
          const file = isRecord(result) && typeof result.file === "string" ? result.file : null;
          const entry = { model, elapsedMs: Date.now() - started };
          if (job.state === "refused") {
            return { ...entry, file: null, refused: job.words ?? "", failed: null };
          }
          if (job.state === "done" && file !== null) {
            return { ...entry, file, refused: null, failed: null };
          }
          const why = job.error ?? "it ended without a file";
          return { ...entry, file: null, refused: null, failed: why };
        }),
      );
    },

    fileStill,
    fileVideo,
    scaleStill,
  };
}
