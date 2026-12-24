/**
 * The bake-off: one still and one motion prompt through any set of models
 * the owner ticks, each as its own job, through the same code as a single
 * video. All of it is reserved before any of it is sent: when the set does
 * not fit under the ceiling, nothing is uploaded or submitted.
 */
import type { VideoSeconds } from "../core/rules.ts";
import type { Job, Jobs } from "./jobs.ts";
import { animate, checkVideoRequest, reserveVideo } from "./video.ts";
import type { VideoDeps, VideoOutcome, VideoRequest } from "./video.ts";

export interface BakeoffRequest {
  /** The models to run, each once. */
  readonly modelIds: readonly string[];
  readonly still: string;
  readonly motionPrompt: string;
  readonly seconds: VideoSeconds;
  /** Where the videos go, as `<name>_<model id>.<ext>`. */
  readonly outDir: string;
  readonly name: string;
  /** What each reservation is known by, after its model's id. */
  readonly label?: string;
}

/** How one model of a bake-off ended. A VideoOverError says that nothing is left to fetch. */
export type BakeoffEnd = VideoOutcome | { readonly kind: "failed"; readonly error: Error };

/** Told as each model moves, so that each can be picked up again. */
export interface BakeoffWatch {
  /** The next thing that happens is that a model's job is sent. When this rejects it is not. */
  readonly submitting: (modelId: string) => Promise<void>;
  /** Comfy took a model's job. The wait for it starts when this resolves. */
  readonly submitted: (modelId: string, comfyJob: string, credits: number) => Promise<void>;
  readonly ended: (modelId: string, end: BakeoffEnd) => Promise<void>;
}

/**
 * Start a bake-off. Returns one job per model, in the order given; each ends
 * as done (accepted), refused (with the model's words) or failed.
 */
export async function startBakeoff(
  jobs: Jobs,
  request: BakeoffRequest,
  deps: VideoDeps,
  watch?: BakeoffWatch,
): Promise<Job[]> {
  if (request.modelIds.length === 0) throw new Error("a bake-off needs at least one model");
  if (new Set(request.modelIds).size !== request.modelIds.length) {
    throw new Error("a bake-off runs each model once; one is listed twice");
  }
  const entries = request.modelIds.map((modelId) => {
    const one: VideoRequest = { ...request, modelId, name: `${request.name}_${modelId}` };
    return { one, model: checkVideoRequest(deps.catalogue, one) };
  });

  const reserved: { reservation: string; credits: number }[] = [];
  const releaseAll = async (reason: string): Promise<void> => {
    for (const { reservation } of reserved) await deps.ledger.release(reservation, reason);
  };
  try {
    for (const { one, model } of entries) reserved.push(await reserveVideo(model, one, deps));
  } catch (error) {
    await releaseAll("the bake-off did not fit under the ceiling");
    throw error;
  }

  let image: string;
  try {
    image = await deps.client.upload(request.still);
  } catch (error) {
    await releaseAll("the still could not be uploaded");
    throw error;
  }

  return entries.map(({ one, model }, index) => {
    const reservation = reserved[index];
    if (reservation === undefined) throw new Error("a bake-off entry has no reservation");
    return jobs.add("video", model.name, async () => {
      let outcome: VideoOutcome;
      try {
        outcome = await animate(model, image, one, reservation, deps, {
          submitting: async () => watch?.submitting(model.id),
          submitted: async (comfyJob, credits) => watch?.submitted(model.id, comfyJob, credits),
        });
      } catch (thrown) {
        const error = thrown instanceof Error ? thrown : new Error(String(thrown));
        await watch?.ended(model.id, { kind: "failed", error });
        throw error;
      }
      await watch?.ended(model.id, outcome);
      return { refusedWith: outcome.kind === "refused" ? outcome.words : null, result: outcome };
    });
  });
}
