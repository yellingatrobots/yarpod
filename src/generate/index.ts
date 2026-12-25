/** Generation, as the server calls it: stills, videos, bake-offs, and what they cost. */
export { startBakeoff } from "./bakeoff.ts";
export type { BakeoffEnd, BakeoffRequest, BakeoffWatch } from "./bakeoff.ts";
export { VIDEO_SECONDS, type VideoSeconds } from "../core/rules.ts";
export { GATE_KINDS, loadCatalogue, modelOf, priceOf } from "./catalogue.ts";
export type { Catalogue, Cost, Gate, GateKind, VideoModel } from "./catalogue.ts";
export { ComfyRejection, loadApiKey, makeComfyClient } from "./comfy.ts";
export type { ComfyClient } from "./comfy.ts";
export { fileStill, fileVideo } from "./filing.ts";
export type { Filing } from "./filing.ts";
export { JOB_LIMITS, Jobs } from "./jobs.ts";
export type { Job, JobEnd, JobKind, JobListener, JobState } from "./jobs.ts";
export { CEILING_USD_DEFAULT, CeilingError, CREDITS_PER_USD, Ledger } from "./ledger.ts";
export type { CreditLedger } from "./ledger.ts";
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

export { stillDirections } from "./variety.ts";
