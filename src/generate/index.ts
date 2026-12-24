/**
 * Generation, as the server calls it: one `Generator` per episode, holding
 * the episode's credit ledger and its jobs. Starting something returns a job
 * at once; the work goes on while the owner keeps watching.
 */
import { join } from "node:path";
import { startBakeoff } from "./bakeoff.ts";
import type { BakeoffRequest } from "./bakeoff.ts";
import { loadCatalogue, priceOf, SEED_MAX } from "./catalogue.ts";
import { VIDEO_SECONDS, type VideoSeconds } from "../core/rules.ts";
import type { Catalogue, Cost, Gate } from "./catalogue.ts";
import { loadApiKey, makeComfyClient } from "./comfy.ts";
import type { ComfyClient } from "./comfy.ts";
import { Jobs } from "./jobs.ts";
import type { Job } from "./jobs.ts";
import { openLedger } from "./ledger.ts";
import type { Ledger } from "./ledger.ts";
import { stillRouteOf, STILL_ROUTE_FIRST } from "./routes.ts";
import { generateStills } from "./stills.ts";
import type { StillsOptions, StillsRequest } from "./stills.ts";
import { checkVideoRequest, reserveVideo, runReserved } from "./video.ts";
import type { VideoDeps, VideoRequest } from "./video.ts";

export { startBakeoff } from "./bakeoff.ts";
export type { BakeoffEnd, BakeoffRequest, BakeoffWatch } from "./bakeoff.ts";
export { VIDEO_SECONDS, type VideoSeconds };
export { GATE_KINDS, loadCatalogue, modelOf, priceOf } from "./catalogue.ts";
export type { Catalogue, Cost, Gate, GateKind, VideoModel } from "./catalogue.ts";
export { ComfyRejection, loadApiKey, makeComfyClient } from "./comfy.ts";
export type { ComfyClient } from "./comfy.ts";
export { fileStill, fileVideo } from "./filing.ts";
export type { Filing } from "./filing.ts";
export { JOB_LIMITS, Jobs } from "./jobs.ts";
export type { Job, JobEnd, JobKind, JobListener, JobState } from "./jobs.ts";
export {
  CEILING_USD_DEFAULT,
  CeilingError,
  CREDITS_PER_USD,
  Ledger,
  openLedger,
} from "./ledger.ts";
export type { CreditLedger } from "./ledger.ts";
export { STILL_ROUTES, stillRouteOf } from "./routes.ts";
export type { StillRoute } from "./routes.ts";
export { generateStills, scaffold, STILL_KINDS } from "./stills.ts";
export type { StillAlternate, StillKind, StillsRequest, StillsWatch } from "./stills.ts";
export {
  collectVideo,
  DeadlineError,
  generateVideo,
  UnrecordedJobError,
  VideoOverError,
} from "./video.ts";
export type { SubmittedVideo, VideoDeps, VideoOutcome, VideoRequest, VideoWatch } from "./video.ts";

/** One row of a model picker: the model, its gate, and what each length costs. */
export interface ModelChoice {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly gate: Gate;
  readonly priceFormula: string;
  /** The lengths this model makes, each with its price today. */
  readonly costs: readonly (Cost & { readonly seconds: VideoSeconds })[];
}

export interface GeneratorOptions {
  /** The episode folder; the ledger is `<dir>/yarpod/credits.jsonl`. */
  readonly episodeDir: string;
  readonly ceilingUsd?: number;
  /** Stand-ins, for tests. */
  readonly client?: ComfyClient;
  readonly stills?: StillsOptions;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface Generator {
  readonly jobs: Jobs;
  readonly ledger: Ledger;
  readonly catalogue: Catalogue;
  /** The video models for a picker, each with its gate. */
  models(): ModelChoice[];
  /** Start a set of alternates on a still route. Only the first route, Codex, is built. */
  startStills(request: StillsRequest, routeId?: string): Job;
  /** Start one video. A CeilingError when it does not fit; nothing is sent. */
  startVideo(request: VideoRequest): Promise<Job>;
  /** Start a bake-off: one job per model. A CeilingError when the set does not fit. */
  startBakeoff(request: BakeoffRequest): Promise<Job[]>;
}

/** Generation for one episode. */
export function openGenerator(options: GeneratorOptions): Generator {
  const catalogue = loadCatalogue();
  const jobs = new Jobs();
  const ledger = openLedger(join(options.episodeDir, "yarpod", "credits.jsonl"), {
    ceilingUsd: options.ceilingUsd,
  });
  let client: ComfyClient | null = options.client ?? null;

  // The key is read when the first video is asked for, so stills work without one.
  async function videoDeps(): Promise<VideoDeps> {
    client ??= makeComfyClient(await loadApiKey());
    return {
      client,
      ledger,
      catalogue,
      now: () => Date.now(),
      sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      seed: () => 1 + Math.floor(Math.random() * SEED_MAX),
    };
  }

  return {
    jobs,
    ledger,
    catalogue,

    models() {
      const now = new Date();
      return catalogue.models.map((model) => ({
        id: model.id,
        name: model.name,
        provider: model.provider,
        gate: model.gate,
        priceFormula: model.priceFormula,
        costs: model.seconds.map((seconds) => ({
          seconds,
          ...priceOf(catalogue, model, seconds, now),
        })),
      }));
    },

    startStills(request, routeId = STILL_ROUTE_FIRST) {
      const route = stillRouteOf(routeId);
      return jobs.add("stills", `${request.kind} still via ${route.name}`, async () => {
        const alternates = await generateStills(request, options.stills);
        // The set is refused only when no alternate came back as a picture
        // and at least one was refused; each alternate says its own end.
        const refusal = alternates.find((alternate) => alternate.kind === "refused");
        const anyImage = alternates.some((alternate) => alternate.kind === "image");
        const refusedWith = !anyImage && refusal !== undefined ? refusal.words : null;
        if (!anyImage && refusal === undefined) {
          const errors = alternates.map((alternate) =>
            alternate.kind === "failed" ? alternate.error : "",
          );
          throw new Error(`no still was made: ${errors.join("; ")}`);
        }
        return { refusedWith, result: alternates };
      });
    },

    async startVideo(request) {
      const deps = await videoDeps();
      // Reserved here and not in the job, so the owner is told at once when
      // it does not fit.
      const model = checkVideoRequest(catalogue, request);
      const reserved = await reserveVideo(model, request, deps);
      return jobs.add("video", model.name, async () => {
        const outcome = await runReserved(model, request, reserved, deps);
        return { refusedWith: outcome.kind === "refused" ? outcome.words : null, result: outcome };
      });
    },

    async startBakeoff(request) {
      return startBakeoff(jobs, request, await videoDeps());
    },
  };
}
export { stillDirections } from "./variety.ts";
