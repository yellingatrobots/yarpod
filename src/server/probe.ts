/**
 * `ffprobe` to the `Media` of a generated video. Its length is measured on
 * the timeline's clock: the picture's duration times 24, rounded down,
 * whatever the file's own frame rate. The renderer conforms the picture to
 * 24 frames a second, so that is how many frames it gets out of the file.
 * A video whose picture changes size or pixel format part way through is
 * refused, as ingest refuses a recording that does.
 */
import { execFile } from "node:child_process";
import { FRAME_RATE } from "../core/time.ts";
import type { Media } from "../core/types.ts";
import { requireSteadyPicture } from "../ingest/index.ts";

const PROBE_DEADLINE_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wholeIn(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * How many whole timeline frames a stream lasts, from its `duration_ts` in
 * ticks of its `time_base`; null when ffprobe gave no usable length.
 */
function timelineFramesOf(stream: Record<string, unknown>): number | null {
  const ticks = stream.duration_ts;
  if (typeof ticks !== "number" || !Number.isInteger(ticks) || ticks < 0) return null;
  const base =
    typeof stream.time_base === "string" ? /^(\d+)\/(\d+)$/.exec(stream.time_base) : null;
  if (base === null) return null;
  const numerator = Number(base[1]);
  const denominator = Number(base[2]);
  if (denominator === 0) return null;
  return Math.floor((ticks * numerator * FRAME_RATE) / denominator);
}

/** The `Media` that `ffprobe -of json -show_streams` output describes, for a file with a picture. */
export function videoOfProbe(path: string, probed: unknown): Media {
  if (!isRecord(probed) || !Array.isArray(probed.streams)) {
    throw new Error(`${path}: ffprobe reported no streams`);
  }
  const streams = probed.streams.filter(isRecord);
  const video = streams.find((stream) => stream.codec_type === "video");
  if (video === undefined) throw new Error(`${path}: it has no picture`);
  const frames = timelineFramesOf(video);
  if (frames === null) throw new Error(`${path}: its picture has no length`);
  if (frames < 1) throw new Error(`${path}: its picture is shorter than one frame`);
  const width = wholeIn(video, "width");
  const height = wholeIn(video, "height");
  if (width === null || height === null) throw new Error(`${path}: its picture has no size`);
  const hasAudio = streams.some((stream) => stream.codec_type === "audio");
  return { path, frames, width, height, hasVideo: true, hasAudio };
}

export async function probeVideo(path: string): Promise<Media> {
  const media = await measureVideo(path);
  await requireSteadyPicture(path);
  return media;
}

function measureVideo(path: string): Promise<Media> {
  return new Promise((resolve, reject) => {
    execFile(
      "ffprobe",
      ["-v", "error", "-show_streams", "-of", "json", path],
      { timeout: PROBE_DEADLINE_MS, killSignal: "SIGKILL" },
      (error, stdout, stderr) => {
        if (error !== null) {
          reject(new Error(`ffprobe ${path}: ${stderr.trim() || error.message}`));
          return;
        }
        try {
          resolve(videoOfProbe(path, JSON.parse(stdout)));
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error(String(cause)));
        }
      },
    );
  });
}
