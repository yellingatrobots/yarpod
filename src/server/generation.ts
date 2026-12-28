/**
 * What the server asks of generation, and the real thing behind it: stills
 * through Codex and video through Comfy, on the episode's credits, each kind
 * within generate's limit on how many run at once.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert } from "../core/assert.ts";
import {
  CREDITS_PER_USD,
  Jobs,
  collectVideo,
  fileStill,
  fileVideo,
  generateStills,
  generateVideo,
  loadApiKey,
  loadCatalogue,
  makeComfyClient,
  priceOf,
  scaffold,
  startBakeoff,
  VIDEO_SECONDS,
} from "../generate/index.ts";
import type {
  BakeoffRequest,
  BakeoffWatch,
  ComfyClient,
  CreditLedger,
  Filing,
  JobKind,
  StillAlternate,
  StillsRequest,
  StillsWatch,
  SubmittedVideo,
  VideoOutcome,
  VideoRequest,
  VideoWatch,
} from "../generate/index.ts";
import type { BalanceView, LedgerView, ModelView } from "./api.ts";
import { scaleStill, type ScaleStill } from "./art.ts";
import type { EpisodeCredits } from "./credits.ts";

export interface GenerateDeps {
  models(): ModelView[];
  ledger(): LedgerView;
  /** Asked of Comfy each time; those who ask at once share one answer. */
  balance(): Promise<BalanceView>;
  /** The whole text the image model is handed for a stills request: the owner's prompt in its scaffold. */
  sent(request: Pick<StillsRequest, "kind" | "prompt" | "references" | "title" | "alters">): string;
  /** `watch` is told when the set's turn comes and as each alternate ends. */
  stills(request: StillsRequest, watch?: StillsWatch): Promise<StillAlternate[]>;
  /** A CeilingError when it does not fit under the ceiling; nothing is sent. */
  video(request: VideoRequest, watch?: VideoWatch): Promise<VideoOutcome>;
  /** Pick up a job that Comfy took in an earlier run of the server. Nothing is reserved or sent. */
  collect(submitted: SubmittedVideo): Promise<VideoOutcome>;
  /**
   * Resolves when every model has ended; `watch` is told as each does. A
   * CeilingError when the set does not fit, and nothing is sent.
   */
  bakeoff(request: BakeoffRequest, watch: BakeoffWatch): Promise<void>;
  /** Give back what is reserved for a model's job of an earlier run that was never sent. */
  releaseUnsent(modelId: string, label: string): Promise<void>;
  fileStill(filing: Filing): Promise<string>;
  fileVideo(filing: Filing): Promise<string>;
  /** A picture scaled to fill a size exactly, for a cover or a thumbnail. */
  scaleStill: ScaleStill;
}

export interface GenerationOptions {
  /** The episode's credits. Nothing is sent that is not reserved in it. */
  readonly ledger: CreditLedger & Partial<Pick<EpisodeCredits, "releaseUnsent">>;
  /** Stand-ins, for tests. */
  readonly client?: ComfyClient;
  readonly stills?: Parameters<typeof generateStills>[1];
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Restated from `src/generate/catalogue.ts`, which `index.ts` does not export it from. */
const SEED_MAX = 2147483646;

/** The library's folder for one episode, where the show's own scripts file its assets. */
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
  const { ledger } = options;
  let client: ComfyClient | null = options.client ?? null;
  let asking: Promise<BalanceView> | null = null;

  // The key is read when Comfy is first asked for something, so stills work without one.
  async function comfy(): Promise<ComfyClient> {
    client ??= makeComfyClient(await loadApiKey());
    return client;
  }
  async function videoDeps() {
    return {
      client: await comfy(),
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
          credits10: credits(10),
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

    balance() {
      asking ??= comfy()
        .then((account) => account.balanceCents())
        .then((cents) => ({ credits: Math.floor((cents / 100) * CREDITS_PER_USD) }))
        .finally(() => (asking = null));
      return asking;
    },

    sent: scaffold,

    stills(request, watch) {
      return inTurn("stills", request.name, () => generateStills(request, options.stills, watch));
    },

    video(request, watch) {
      return inTurn("video", request.name, async () =>
        generateVideo(request, await videoDeps(), watch),
      );
    },

    collect(submitted) {
      return inTurn("video", submitted.name, async () =>
        collectVideo(submitted, await videoDeps()),
      );
    },

    async bakeoff(request, watch) {
      const running = await startBakeoff(jobs, request, await videoDeps(), watch);
      await Promise.all(running.map(({ id }) => jobs.settled(id)));
    },

    async releaseUnsent(modelId, label) {
      await ledger.releaseUnsent?.(`${modelId}/${label}`);
    },

    fileStill,
    fileVideo,
    scaleStill,
  };
}
