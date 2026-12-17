/**
 * A picture that keeps one size and one pixel format from its first frame to
 * its last. The renderer tells ffmpeg not to build its filter graph anew when
 * an input's frames change (`-reinit_filter 0`), so a file that changes
 * either part way through would render wrong with no error: it is refused
 * here instead. Colour tags (range, space, transfer, primaries) may change.
 */
import { run } from "./run.ts";

export interface PictureShape {
  readonly width: number;
  readonly height: number;
  readonly pixelFormat: string;
}

/** One frame as the scan read it. `seconds` is null when ffprobe could not tell its time. */
export interface ScannedFrame {
  readonly seconds: number | null;
  readonly shape: PictureShape;
}

/** The first frame whose shape is not that of the frame before it. */
export interface ShapeChange {
  readonly seconds: number | null;
  readonly from: PictureShape;
  readonly to: PictureShape;
}

/** In these a change of size or pixel format starts at a keyframe, so the keyframes tell all. */
const KEYFRAME_CODECS: ReadonlySet<string> = new Set(["h264", "hevc"]);

const CODEC_DEADLINE_MS = 30_000;
/** The keyframes of an hour-long take were read in 4.9 s. */
const KEYFRAME_SCAN_DEADLINE_MS = 2 * 60_000;
/** Every frame is decoded, as the scan for a share's black stretches does: the same allowance. */
const FRAME_SCAN_DEADLINE_MS = 15 * 60_000;

/** The first picture that is not cover art: the one `mediaOfProbe` measures. */
const PICTURE_STREAM = "V:0";

/** The `ffprobe` arguments that print one line for each frame the check needs of `path`. */
export function scanArgsOf(path: string, codec: string): string[] {
  const args = ["-v", "error", "-select_streams", PICTURE_STREAM];
  if (KEYFRAME_CODECS.has(codec)) args.push("-skip_frame", "nokey");
  args.push("-show_frames", "-show_entries");
  // `side_data=` with nothing named: a frame's side data is left out of its line.
  args.push("frame=best_effort_timestamp_time,width,height,pix_fmt:side_data=");
  // Each value with its key, since ffprobe prints fields in its own order.
  args.push("-of", "compact=p=0:nk=0", path);
  return args;
}

function wholeOf(text: string | undefined): number | null {
  if (text === undefined || !/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function secondsOf(text: string | undefined): number | null {
  if (text === undefined || text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** The frames that the output of an `ffprobe` run with `scanArgsOf` describes, in its order. */
export function framesOfScan(path: string, scan: string): ScannedFrame[] {
  const frames: ScannedFrame[] = [];
  for (const line of scan.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const fields = new Map<string, string>();
    for (const field of line.split("|")) {
      const at = field.indexOf("=");
      if (at > 0) fields.set(field.slice(0, at), field.slice(at + 1));
    }
    const width = wholeOf(fields.get("width"));
    const height = wholeOf(fields.get("height"));
    const pixelFormat = fields.get("pix_fmt");
    if (width === null || height === null || pixelFormat === undefined || pixelFormat === "") {
      throw new Error(
        `${path}: ffprobe described a frame without a size and pixel format: ${line.slice(0, 200)}`,
      );
    }
    frames.push({
      seconds: secondsOf(fields.get("best_effort_timestamp_time")),
      shape: { width, height, pixelFormat },
    });
  }
  if (frames.length === 0) throw new Error(`${path}: no frame of its picture could be read`);
  return frames;
}

/** Where the picture first changes shape, or null when every frame has the shape of the first. */
export function firstChangeOf(frames: readonly ScannedFrame[]): ShapeChange | null {
  for (let index = 1; index < frames.length; index++) {
    const from = frames[index - 1]!.shape;
    const { seconds, shape: to } = frames[index]!;
    const sameSize = from.width === to.width && from.height === to.height;
    if (!sameSize || from.pixelFormat !== to.pixelFormat) return { seconds, from, to };
  }
  return null;
}

/** What the owner is told about a file that changes shape. */
export function refusalOf(path: string, change: ShapeChange): string {
  const { from, to } = change;
  const sizeOf = (shape: PictureShape): string => `${shape.width}x${shape.height}`;
  const resized = sizeOf(from) !== sizeOf(to);
  const reformatted = from.pixelFormat !== to.pixelFormat;
  const what = [resized ? "size" : null, reformatted ? "pixel format" : null]
    .filter((each) => each !== null)
    .join(" and ");
  const shown = (shape: PictureShape): string =>
    [resized ? sizeOf(shape) : null, reformatted ? shape.pixelFormat : null]
      .filter((each) => each !== null)
      .join(" ");
  const when =
    change.seconds === null
      ? "at a time ffprobe could not tell"
      : `at ${change.seconds.toFixed(3)} s`;
  return (
    `${path}: its picture changes ${what} ${when}, from ${shown(from)} to ${shown(to)}. ` +
    "yarpod needs one size and pixel format throughout: re-encode the file and start again."
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The codec of the file's picture. A file without a picture is an error. */
async function pictureCodecOf(path: string): Promise<string> {
  const args = ["-v", "error", "-select_streams", PICTURE_STREAM];
  args.push("-show_entries", "stream=codec_name", "-of", "json", path);
  const { stdout } = await run("ffprobe", args, { deadlineMs: CODEC_DEADLINE_MS });
  let probed: unknown;
  try {
    probed = JSON.parse(stdout);
  } catch {
    throw new Error(`${path}: ffprobe did not answer in JSON`);
  }
  const streams = isRecord(probed) && Array.isArray(probed.streams) ? probed.streams : [];
  const picture: unknown = streams[0];
  if (!isRecord(picture)) throw new Error(`${path}: it has no picture`);
  if (typeof picture.codec_name !== "string" || picture.codec_name === "") {
    throw new Error(`${path}: ffprobe does not know its picture's codec`);
  }
  return picture.codec_name;
}

/**
 * Resolves when the file's picture has one width, one height and one pixel
 * format throughout; rejects, naming the first change, when it has not.
 */
export async function requireSteadyPicture(path: string): Promise<void> {
  const codec = await pictureCodecOf(path);
  const deadlineMs = KEYFRAME_CODECS.has(codec)
    ? KEYFRAME_SCAN_DEADLINE_MS
    : FRAME_SCAN_DEADLINE_MS;
  const { stdout } = await run("ffprobe", scanArgsOf(path, codec), { deadlineMs });
  const change = firstChangeOf(framesOfScan(path, stdout));
  if (change !== null) throw new Error(refusalOf(path, change));
}
