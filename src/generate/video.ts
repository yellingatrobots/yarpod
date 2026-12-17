/**
 * A still and a motion prompt to a video, on one model: reserve the credits,
 * upload, submit, wait within a deadline, fetch the file. The result says
 * what the model did: accepted, or refused with its words. Everything else
 * that can go wrong is an error.
 */
import { extname, join } from "node:path";
import { assert } from "../core/assert.ts";
import { buildGraph, deadlineSecondsOf, modelOf, priceOf, VIDEO_SECONDS } from "./catalogue.ts";
import type { Catalogue, VideoModel, VideoSeconds } from "./catalogue.ts";
import { ComfyRejection } from "./comfy.ts";
import type { ComfyClient } from "./comfy.ts";
import type { Ledger } from "./ledger.ts";

const POLL_INTERVAL_MS = 5000;
/** This many status checks in a row without an answer and the job is given up on. */
const POLL_FAILURES_MAX = 5;

/** The job was still running at its deadline and was told to stop. */
export class DeadlineError extends Error {}

export interface VideoRequest {
  readonly modelId: string;
  /** The still to animate: a png, jpg or webp. */
  readonly still: string;
  readonly motionPrompt: string;
  readonly seconds: VideoSeconds;
  /** Where the video goes, as `<name>.<ext>`. The file must not exist. */
  readonly outDir: string;
  readonly name: string;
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
  readonly ledger: Ledger;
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
export function reserveVideo(
  model: VideoModel,
  request: VideoRequest,
  deps: Pick<VideoDeps, "ledger" | "catalogue" | "now">,
): { reservation: string; credits: number } {
  const cost = priceOf(deps.catalogue, model, request.seconds, new Date(deps.now()));
  const reservation = deps.ledger.reserve(`${model.id}/${request.name}`, cost.guardCredits);
  return { reservation, credits: cost.guardCredits };
}

/** Tell an abandoned job to stop; the words say whether Comfy took the request. */
async function cancelled(jobId: string, client: ComfyClient): Promise<string> {
  try {
    await client.cancel(jobId);
    return "it was cancelled";
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return `CANCELLING FAILED, cancel job ${jobId} by hand: ${why}`;
  }
}

/**
 * Wait for a job to end. A job that is given up on, at its deadline or
 * because its status cannot be read, is told to stop first, and the error
 * says whether that worked. The deadline is checked before and after each
 * wait, and no wait is longer than what is left of it; the one thing that
 * can run past it is a status check already under way.
 */
async function waitForJob(
  jobId: string,
  model: VideoModel,
  request: VideoRequest,
  deps: VideoDeps,
): Promise<{ refusedWith: string | null }> {
  const deadlineSeconds = deadlineSecondsOf(model, request.seconds);
  const deadline = deps.now() + deadlineSeconds * 1000;
  const pastDeadline = async (): Promise<DeadlineError> =>
    new DeadlineError(
      `${model.name} was still running after ${deadlineSeconds} s; ` +
        `${await cancelled(jobId, deps.client)}. Its credits stay reserved.`,
    );
  let failures = 0;
  // Ends at the deadline at the latest: the clock is read on every turn.
  for (;;) {
    const left = deadline - deps.now();
    if (left <= 0) throw await pastDeadline();
    await deps.sleep(Math.min(POLL_INTERVAL_MS, left));
    if (deps.now() >= deadline) throw await pastDeadline();
    let status;
    try {
      status = await deps.client.status(jobId);
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures < POLL_FAILURES_MAX) continue;
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(
        `lost contact with ${model.name} after ${failures} status checks; ` +
          `${await cancelled(jobId, deps.client)}. Unless the cancel was taken, job ${jobId} ` +
          `may still run and be billed; its credits stay reserved. The last check said: ${why}`,
        { cause: error },
      );
    }
    if (status.state === "succeeded") return { refusedWith: null };
    if (status.state === "failed") {
      const words = (await deps.client.errorOf(jobId)) ?? status.message;
      if (isModelRefusal(words)) return { refusedWith: words };
      throw new Error(`${model.name} failed: ${words}`);
    }
  }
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
): Promise<VideoOutcome> {
  const graph = buildGraph(model, {
    image,
    prompt: request.motionPrompt.trim(),
    seconds: request.seconds,
    seed: deps.seed(),
  });
  let jobId: string;
  try {
    jobId = await deps.client.submit(graph);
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
    deps.ledger.release(reserved.reservation, `rejected at submission with HTTP ${error.status}`);
    if (isModelRefusal(error.body)) {
      return { kind: "refused", modelId: model.id, stage: "submit", words: error.body };
    }
    throw new Error(`${model.name} rejected the submission: ${error.message}`, { cause: error });
  }
  const { refusedWith } = await waitForJob(jobId, model, request, deps);
  if (refusedWith !== null) {
    return { kind: "refused", modelId: model.id, stage: "execution", words: refusedWith };
  }
  const files = await deps.client.outputsOf(jobId, model.saveNode);
  const first = files[0];
  if (first === undefined) {
    throw new Error(`${model.name} finished without a file from its save node`);
  }
  const extension = (extname(first.filename) || ".mp4").toLowerCase();
  const file = join(request.outDir, `${request.name}${extension}`);
  await deps.client.download(first, file);
  return { kind: "accepted", modelId: model.id, file, credits: reserved.credits };
}

/** Upload the still and run the model, on credits that are already reserved. */
export async function runReserved(
  model: VideoModel,
  request: VideoRequest,
  reserved: { readonly reservation: string; readonly credits: number },
  deps: VideoDeps,
): Promise<VideoOutcome> {
  let image: string;
  try {
    image = await deps.client.upload(request.still);
  } catch (error) {
    deps.ledger.release(reserved.reservation, "the still could not be uploaded");
    throw error;
  }
  assert(image !== "", "an uploaded still has a name");
  return animate(model, image, request, reserved, deps);
}

/**
 * Make one video. Refused by the ledger: a CeilingError, and nothing is sent.
 * Refused by the model: a result that says so. Past its deadline: cancelled,
 * and a DeadlineError.
 */
export async function generateVideo(request: VideoRequest, deps: VideoDeps): Promise<VideoOutcome> {
  const model = checkVideoRequest(deps.catalogue, request);
  return runReserved(model, request, reserveVideo(model, request, deps), deps);
}
