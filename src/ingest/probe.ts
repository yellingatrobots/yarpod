/** `ffprobe` to `Media`. */
import type { Media } from "../core/types.ts";
import { FRAME_RATE, isFrame, type Frame } from "../core/time.ts";
import { run } from "./run.ts";

/**
 * What a file is to the episode, which decides how it is measured.
 * `take`: a host's recording. Its frame numbers are positions on the part
 * clock, so anything but 24 fps constant is an error, and it is only as long
 * as it has both picture and sound for.
 * `share`: a screen share. On the part clock too, and as long as its picture.
 * `asset`: the show's stock clips, which the renderer conforms; `frames` is
 * the picture's own frame count at whatever rate it has.
 */
export type MediaRole = "take" | "share" | "asset";

const PROBE_DEADLINE_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberIn(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The whole frames a sound stream lasts, from its length in ticks of its time
 * base: exact, where ffprobe's `duration` is that product rounded to a
 * microsecond, which can fall a hair short of a frame the sound does fill.
 * Null when the stream does not state its length this way.
 */
function soundFramesOf(audio: Record<string, unknown>): Frame | null {
  const ticks = audio.duration_ts;
  if (typeof ticks !== "number" || !Number.isSafeInteger(ticks) || ticks < 0) return null;
  const base = typeof audio.time_base === "string" ? /^(\d+)\/(\d+)$/.exec(audio.time_base) : null;
  if (base === null) return null;
  const numerator = BigInt(base[1]!);
  const denominator = BigInt(base[2]!);
  if (numerator === 0n || denominator === 0n) return null;
  // Whole numbers throughout, and a division that rounds down.
  const frames = Number((BigInt(ticks) * numerator * BigInt(FRAME_RATE)) / denominator);
  return Number.isSafeInteger(frames) && isFrame(frames) ? frames : null;
}

/** The `Media` that `ffprobe -of json -show_streams -show_format` output describes. */
export function mediaOfProbe(path: string, probed: unknown, role: MediaRole): Media {
  if (!isRecord(probed) || !Array.isArray(probed.streams)) {
    throw new Error(`${path}: ffprobe reported no streams`);
  }
  const streams = probed.streams.filter(isRecord);
  const format = isRecord(probed.format) ? probed.format : {};
  const video = streams.find(
    (s) =>
      s.codec_type === "video" && !(isRecord(s.disposition) && s.disposition.attached_pic === 1),
  );
  const audio = streams.find((s) => s.codec_type === "audio");
  if (video === undefined && audio === undefined) {
    throw new Error(`${path}: neither picture nor sound`);
  }

  if (video === undefined) {
    return { path, frames: soundAloneFramesOf(path, audio!, format), ...NO_PICTURE };
  }

  if (role !== "asset") {
    const wanted = `${FRAME_RATE}/1`;
    if (video.r_frame_rate !== wanted || video.avg_frame_rate !== wanted) {
      throw new Error(
        `${path}: its picture is not ${FRAME_RATE} fps constant ` +
          `(frame rate ${String(video.r_frame_rate)}, average ${String(video.avg_frame_rate)})`,
      );
    }
  }
  const pictureFrames = numberIn(video, "nb_frames");
  if (pictureFrames === null || !isFrame(pictureFrames)) {
    throw new Error(`${path}: its picture has no frame count`);
  }
  let frames = pictureFrames;
  if (role === "take" && audio !== undefined) {
    // A take's sound can stop a few samples short of its last picture frame,
    // and a frame is usable only with both.
    const soundFrames = soundFramesOf(audio);
    if (soundFrames === null) {
      throw new Error(
        `${path}: its sound has no exact length ` +
          `(duration_ts ${String(audio.duration_ts)}, time_base ${String(audio.time_base)})`,
      );
    }
    frames = Math.min(pictureFrames, soundFrames);
  }
  const width = numberIn(video, "width");
  const height = numberIn(video, "height");
  if (width === null || height === null || width <= 0 || height <= 0) {
    throw new Error(`${path}: its picture has no size`);
  }
  return { path, frames, width, height, hasVideo: true, hasAudio: audio !== undefined };
}

const NO_PICTURE = { width: 0, height: 0, hasVideo: false, hasAudio: true } as const;

/**
 * The whole frames a file of sound alone lasts. Exact when the stream states
 * its length in ticks; a container that does not (Matroska) leaves only the
 * seconds ffprobe prints, to a microsecond.
 */
function soundAloneFramesOf(
  path: string,
  audio: Record<string, unknown>,
  format: Record<string, unknown>,
): Frame {
  const exact = soundFramesOf(audio);
  if (exact !== null) return exact;
  const seconds = numberIn(audio, "duration") ?? numberIn(format, "duration");
  if (seconds === null || seconds < 0) throw new Error(`${path}: its sound has no length`);
  return Math.floor(seconds * FRAME_RATE + 1e-9);
}

export async function probe(path: string, role: MediaRole): Promise<Media> {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", path],
    { deadlineMs: PROBE_DEADLINE_MS },
  );
  let probed: unknown;
  try {
    probed = JSON.parse(stdout);
  } catch {
    throw new Error(`${path}: ffprobe did not answer in JSON`);
  }
  return mediaOfProbe(path, probed, role);
}
