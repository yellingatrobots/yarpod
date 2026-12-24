/**
 * A still and a motion prompt to a video, on one model: reserve the credits,
 * upload, submit, wait within a deadline, fetch the file. The result says
 * what the model did: accepted, or refused with its words. Everything else
 * that can go wrong is an error.
 */
import { extname, join } from "node:path";
import { assert } from "../core/assert.ts";
import { VIDEO_SECONDS, type VideoSeconds } from "../core/rules.ts";
import { buildGraph, deadlineSecondsOf, modelOf, priceOf } from "./catalogue.ts";
import type { Catalogue, VideoModel } from "./catalogue.ts";
import { ComfyRejection } from "./comfy.ts";
import type { ComfyClient } from "./comfy.ts";
import type { CreditLedger } from "./ledger.ts";

const POLL_INTERVAL_MS = 5000;
/** This many status checks in a row without an answer and the job is given up on. */
const POLL_FAILURES_MAX = 5;

/**
 * A job that Comfy took is over and gave no video: the model failed, or the
 * job was given up on and Comfy took the request to stop it. Any other error
 * after a job was taken leaves one that may still end with a video, which can
 * be fetched by its id.
 */
export class VideoOverError extends Error {}

/** Comfy took a job that nothing has written down, and it may still end with a video. */
export class UnrecordedJobError extends Error {
  readonly comfyJob: string;
  readonly credits: number;
  constructor(message: string, comfyJob: string, credits: number) {
    super(message);
    this.comfyJob = comfyJob;
    this.credits = credits;
  }
}

/** The job was still running at its deadline and was told to stop. */
export class DeadlineError extends VideoOverError {}

export interface VideoRequest {
  readonly modelId: string;
  /** The still to animate: a png, jpg or webp. */
  readonly still: string;
  readonly motionPrompt: string;
  readonly seconds: VideoSeconds;
  /** Where the video goes, as `<name>.<ext>`. The file must not exist. */
  readonly outDir: string;
  readonly name: string;
  /** What its reservation is known by, after the model's id. Its name when left out. */
  readonly label?: string;
}

export type VideoOutcome =
  | {
      readonly kind: "accepted";
      readonly modelId: string;
      readonly file: string;
      /** What the ledger holds for it. */
      readonly credits: number;
    }
  | {
      readonly kind: "refused";
      readonly modelId: string;
      /** Before the model ran, or while it did. */
      readonly stage: "submit" | "execution";
      /** What the provider said, verbatim. */
      readonly words: string;
    };

export interface VideoDeps {
  readonly client: ComfyClient;
  readonly ledger: CreditLedger;
  readonly catalogue: Catalogue;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** A noise seed from 1 to SEED_MAX. */
  readonly seed: () => number;
}

const MODERATION =
  /sensitive|polic(y|ies)|moderat|safety|prohibit|not allowed|not permitted|real[- ]?(person|people|human)|celebrit|public figure|likeness|copyright|flagged|blocked|nsfw|violat|inappropriate|harmful/i;

/**
 * Whether a provider's failure text says it would not make the video, as
 * against could not. Read from refusals met so far; a text it misses is
 * reported as a failure with the same words, so nothing is lost.
 */
export function isModelRefusal(text: string): boolean {
  return MODERATION.test(text);
}

/** What a request needs before anything is sent; throws on a request that cannot run. */
export function checkVideoRequest(catalogue: Catalogue, request: VideoRequest): VideoModel {
  const model = modelOf(catalogue, request.modelId);
  if (!VIDEO_SECONDS.includes(request.seconds)) {
    throw new Error(`a video is 8 or 12 seconds, not ${String(request.seconds)}`);
  }
  if (!model.seconds.includes(request.seconds)) {
    throw new Error(`${model.name} does not make ${request.seconds} s videos`);
  }
  if (request.motionPrompt.trim() === "") throw new Error("the motion prompt is empty");
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(request.name)) {
    throw new Error(`a name is letters, digits, _ and -: "${request.name}"`);
  }
  return model;
}

/** Reserve what one request may cost. Throws a CeilingError before anything is sent. */
export async function reserveVideo(
  model: VideoModel,
  request: VideoRequest,
  deps: Pick<VideoDeps, "ledger" | "catalogue" | "now">,
): Promise<{ reservation: string; credits: number }> {
  const cost = priceOf(deps.catalogue, model, request.seconds, new Date(deps.now()));
  const reservation = await deps.ledger.reserve(
    `${model.id}/${request.label ?? request.name}`,
    cost.guardCredits,
  );
  return { reservation, credits: cost.guardCredits };
}

/** After a cancel that Comfy took, the job is asked about this often before it is left open. */
const CANCEL_CHECKS_MAX = 3;

/**
 * Tell a job to stop, and find out what became of it: it can have ended with
 * a video just before, and that is paid for. `unknown` when Comfy does not
 * say: the job may still end with a video.
 */
async function giveUp(
  jobId: string,
  deps: Pick<VideoDeps, "client" | "sleep">,
): Promise<{ readonly end: "succeeded" | "stopped" | "unknown"; readonly words: string }> {
  const say = (error: unknown) => (error instanceof Error ? error.message : String(error));
  try {
    await deps.client.cancel(jobId);
  } catch (error) {
    const words = `CANCELLING FAILED, cancel job ${jobId} by hand: ${say(error)}`;
    return { end: "unknown", words };
  }
  let last = "it still runs";
  for (let check = 1; check <= CANCEL_CHECKS_MAX; check += 1) {
    try {
      const { state } = await deps.client.status(jobId);
      if (state === "succeeded") return { end: "succeeded", words: "it had ended with a video" };
      if (state === "failed") return { end: "stopped", words: "it was cancelled" };
    } catch (error) {
      last = say(error);
    }
    if (check < CANCEL_CHECKS_MAX) await deps.sleep(POLL_INTERVAL_MS);
  }
  const words = `it was told to stop, and Comfy does not say that job ${jobId} did: ${last}`;
  return { end: "unknown", words };
}

/**
 * Wait for a job to end. A job that is given up on, at its deadline or
 * because its status cannot be read, is told to stop. The error says what
 * became of it, and is a VideoOverError only when Comfy says that it stopped.
 * The deadline is checked before and after each wait, and no wait is longer
 * than what is left of it; what can run past it is a status check already
 * under way, and the checks after a cancel.
 */
async function waitForJob(
  jobId: string,
  model: VideoModel,
  seconds: VideoSeconds,
  deps: Pick<VideoDeps, "client" | "now" | "sleep">,
): Promise<{ refusedWith: string | null }> {
  const deadlineSeconds = deadlineSecondsOf(model, seconds);
  const deadline = deps.now() + deadlineSeconds * 1000;
  /** Give up on the job: null when it had a video after all, else the error to end with. */
  async function abandon(why: string, Over: typeof VideoOverError): Promise<Error | null> {
    const { end, words } = await giveUp(jobId, deps);
    if (end === "succeeded") return null;
    const message = `${why}; ${words}. Its credits stay reserved.`;
    return end === "stopped" ? new Over(message) : new Error(message);
  }
  let failures = 0;
  // Ends at the deadline at the latest: the clock is read on every turn.
  for (;;) {
    const left = deadline - deps.now();
    if (left > 0) await deps.sleep(Math.min(POLL_INTERVAL_MS, left));
    if (deps.now() >= deadline) {
      const why = `${model.name} was still running after ${deadlineSeconds} s`;
      const error = await abandon(why, DeadlineError);
      if (error === null) return { refusedWith: null };
      throw error;
    }
    let status;
    try {
      status = await deps.client.status(jobId);
      failures = 0;
    } catch (thrown) {
      failures += 1;
      if (failures < POLL_FAILURES_MAX) continue;
      const said = thrown instanceof Error ? thrown.message : String(thrown);
      const why =
        `lost contact with ${model.name} after ${failures} status checks, ` +
        `the last of which said: ${said}`;
      const error = await abandon(why, VideoOverError);
      if (error === null) return { refusedWith: null };
      throw error;
    }
    if (status.state === "succeeded") return { refusedWith: null };
    if (status.state === "failed") {
      const words = (await deps.client.errorOf(jobId)) ?? status.message;
      if (isModelRefusal(words)) return { refusedWith: words };
      throw new VideoOverError(`${model.name} failed: ${words}`);
    }
  }
}

/** Told as a video moves, so that it can be picked up again by who asked for it. */
export interface VideoWatch {
  /**
   * The next thing that happens is that the job is sent. When this rejects
   * nothing is sent. Without it a stop leaves open whether anything was.
   */
  readonly submitting?: () => Promise<void>;
  /**
   * Comfy took the job. The wait for it starts when this resolves. When it
   * rejects the job is told to stop, since nothing would know of it after a
   * restart; an UnrecordedJobError names it when it may still give a video.
   */
  readonly submitted?: (comfyJob: string, credits: number) => Promise<void>;
}

/** A job that Comfy took, from the run that submitted it or from an earlier one. */
export interface SubmittedVideo {
  readonly comfyJob: string;
  readonly modelId: string;
  readonly seconds: VideoSeconds;
  readonly credits: number;
  /** Where the video goes, as `<name>.<ext>`. The file must not exist. */
  readonly outDir: string;
  readonly name: string;
}

/**
 * Wait for a job that Comfy took and fetch its video. For a job of an earlier
 * run the deadline counts from now: it may have ended long ago, and the first
 * status check says so.
 */
export async function collectVideo(
  submitted: SubmittedVideo,
  deps: Pick<VideoDeps, "client" | "catalogue" | "now" | "sleep">,
): Promise<VideoOutcome> {
  const { comfyJob, credits } = submitted;
  const model = modelOf(deps.catalogue, submitted.modelId);
  const { refusedWith } = await waitForJob(comfyJob, model, submitted.seconds, deps);
  if (refusedWith !== null) {
    return { kind: "refused", modelId: model.id, stage: "execution", words: refusedWith };
  }
  const files = await deps.client.outputsOf(comfyJob, model.saveNode);
  const first = files[0];
  if (first === undefined) {
    throw new VideoOverError(`${model.name} finished without a file from its save node`);
  }
  const extension = (extname(first.filename) || ".mp4").toLowerCase();
  const file = join(submitted.outDir, `${submitted.name}${extension}`);
  await deps.client.download(first, file);
  return { kind: "accepted", modelId: model.id, file, credits };
}

/**
 * Run one model on a still that is already uploaded and credits that are
 * already reserved. `generateVideo` and the bake-off both end up here.
 */
export async function animate(
  model: VideoModel,
  image: string,
  request: VideoRequest,
  reserved: { readonly reservation: string; readonly credits: number },
  deps: VideoDeps,
  watch: VideoWatch = {},
): Promise<VideoOutcome> {
  const graph = buildGraph(model, {
    image,
    prompt: request.motionPrompt.trim(),
    seconds: request.seconds,
    seed: deps.seed(),
  });
  try {
    await watch.submitting?.();
  } catch (error) {
    await deps.ledger.release(reserved.reservation, "nothing was sent");
    throw error;
  }
  let comfyJob: string;
  try {
    comfyJob = await deps.client.submit(graph);
  } catch (error) {
    if (!(error instanceof ComfyRejection)) {
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(
        `submitting to ${model.name} got no clear refusal, so a job may be running and be ` +
          `billed; its credits stay reserved. What came back: ${why}`,
        { cause: error },
      );
    }
    // Only a clear no is certain to have cost nothing.
    await deps.ledger.release(
      reserved.reservation,
      `rejected at submission with HTTP ${error.status}`,
    );
    if (isModelRefusal(error.body)) {
      return { kind: "refused", modelId: model.id, stage: "submit", words: error.body };
    }
    throw new Error(`${model.name} rejected the submission: ${error.message}`, { cause: error });
  }
  const { credits } = reserved;
  try {
    await watch.submitted?.(comfyJob, credits);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const { end, words } = await giveUp(comfyJob, deps);
    const message =
      `${model.name} took the job, which could not be written down: ${why}; ${words}. ` +
      "Its credits stay reserved.";
    if (end === "stopped") throw new VideoOverError(message, { cause: error });
    throw new UnrecordedJobError(message, comfyJob, credits);
  }
  const { outDir, name, seconds } = request;
  return collectVideo({ comfyJob, modelId: model.id, seconds, credits, outDir, name }, deps);
}

/** Upload the still and run the model, on credits that are already reserved. */
export async function runReserved(
  model: VideoModel,
  request: VideoRequest,
  reserved: { readonly reservation: string; readonly credits: number },
  deps: VideoDeps,
  watch: VideoWatch = {},
): Promise<VideoOutcome> {
  let image: string;
  try {
    image = await deps.client.upload(request.still);
  } catch (error) {
    await deps.ledger.release(reserved.reservation, "the still could not be uploaded");
    throw error;
  }
  assert(image !== "", "an uploaded still has a name");
  return animate(model, image, request, reserved, deps, watch);
}

/**
 * Make one video. Refused by the ledger: a CeilingError, and nothing is sent.
 * Refused by the model: a result that says so. Past its deadline: cancelled,
 * and a DeadlineError.
 */
export async function generateVideo(
  request: VideoRequest,
  deps: VideoDeps,
  watch: VideoWatch = {},
): Promise<VideoOutcome> {
  const model = checkVideoRequest(deps.catalogue, request);
  return runReserved(model, request, await reserveVideo(model, request, deps), deps, watch);
}
