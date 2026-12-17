// Goal: a file whose picture changes size or pixel format part way through is refused, with the
// time of the first change and what changed; one whose colour tags alone change is not.
// Method: the reading of ffprobe's frame lines on written lines, with a property on where the
// first change is found; files made by ffmpeg in scratch, each two encodes joined with their
// streams copied; the real recordings, skipped with a message when they are absent.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../../src/ingest/run.ts";
import {
  firstChangeOf,
  framesOfScan,
  refusalOf,
  requireSteadyPicture,
  scanArgsOf,
  type PictureShape,
  type ScannedFrame,
} from "../../src/ingest/steady.ts";

const NEEDS =
  "yarpod needs one size and pixel format throughout: re-encode the file and start again.";

// Few values of each, so that two shapes often differ in one of them alone.
const shape = fc.record({
  width: fc.constantFrom(640, 1280, 1920),
  height: fc.constantFrom(360, 720),
  pixelFormat: fc.constantFrom("yuv420p", "yuv444p", "yuv420p10le", "yuvj420p"),
});

const same = (a: PictureShape, b: PictureShape): boolean =>
  a.width === b.width && a.height === b.height && a.pixelFormat === b.pixelFormat;

/** Frames a second apart, the first at `from` seconds. */
const framesOf = (shapes: readonly PictureShape[], from = 0): ScannedFrame[] =>
  shapes.map((each, index) => ({ seconds: from + index, shape: each }));

describe("firstChangeOf", () => {
  propertyTest.prop([shape, fc.integer({ min: 0, max: 50 })])(
    "finds none in frames of one shape",
    (one, count) => {
      expect(firstChangeOf(framesOf(Array.from({ length: count }, () => one)))).toBeNull();
    },
  );

  propertyTest.prop([
    shape,
    shape,
    fc.integer({ min: 1, max: 30 }),
    fc.array(shape, { maxLength: 10 }),
  ])("finds the first frame that differs from the one before it", (first, other, steady, rest) => {
    fc.pre(!same(first, other));
    const shapes = [...Array.from({ length: steady }, () => first), other, ...rest];
    expect(firstChangeOf(framesOf(shapes))).toEqual({ seconds: steady, from: first, to: other });
  });
});

describe("framesOfScan", () => {
  it("reads a frame from each line, whatever else the line carries", () => {
    const scan = [
      "best_effort_timestamp_time=0.000000|width=1920|height=970|pix_fmt=yuv420p|",
      "best_effort_timestamp_time=883.166667|width=1920|height=970|pix_fmt=yuv420p|color_range=tv",
      "",
    ].join("\n");
    expect(framesOfScan("/x/a.mp4", scan)).toEqual([
      { seconds: 0, shape: { width: 1920, height: 970, pixelFormat: "yuv420p" } },
      { seconds: 883.166667, shape: { width: 1920, height: 970, pixelFormat: "yuv420p" } },
    ]);
  });

  it("keeps a frame whose time ffprobe could not tell", () => {
    const scan = "best_effort_timestamp_time=N/A|width=16|height=8|pix_fmt=gray\n";
    expect(framesOfScan("/x/a.mp4", scan)).toEqual([
      { seconds: null, shape: { width: 16, height: 8, pixelFormat: "gray" } },
    ]);
  });

  it("refuses a line that does not describe a picture, and a scan without frames", () => {
    for (const line of [
      "best_effort_timestamp_time=1.0|width=N/A|height=90|pix_fmt=yuv420p",
      "best_effort_timestamp_time=1.0|width=160|height=0|pix_fmt=yuv420p",
      "best_effort_timestamp_time=1.0|width=160|height=90",
      "best_effort_timestamp_time=1.0|width=160.5|height=90|pix_fmt=yuv420p",
    ]) {
      expect(() => framesOfScan("/x/a.mp4", line), line).toThrow(
        "/x/a.mp4: ffprobe described a frame without a size and pixel format",
      );
    }
    expect(() => framesOfScan("/x/a.mp4", "\n")).toThrow(
      "/x/a.mp4: no frame of its picture could be read",
    );
  });
});

describe("refusalOf", () => {
  const small = { width: 640, height: 360, pixelFormat: "yuv420p" };
  it("names the file, the time, and what changed, from what to what", () => {
    const wide = { ...small, width: 1280, height: 720 };
    const deep = { ...small, pixelFormat: "yuv420p10le" };
    expect(refusalOf("/x/a.mp4", { seconds: 12.5, from: wide, to: small })).toBe(
      `/x/a.mp4: its picture changes size at 12.500 s, from 1280x720 to 640x360. ${NEEDS}`,
    );
    expect(refusalOf("/x/a.mp4", { seconds: 2, from: small, to: deep })).toBe(
      `/x/a.mp4: its picture changes pixel format at 2.000 s, from yuv420p to yuv420p10le. ${NEEDS}`,
    );
    expect(refusalOf("/x/a.mp4", { seconds: 2, from: wide, to: deep })).toBe(
      "/x/a.mp4: its picture changes size and pixel format at 2.000 s, " +
        `from 1280x720 yuv420p to 640x360 yuv420p10le. ${NEEDS}`,
    );
  });

  it("says so when the time is not known", () => {
    const tall = { ...small, height: 480 };
    expect(refusalOf("/x/a.mp4", { seconds: null, from: small, to: tall })).toBe(
      "/x/a.mp4: its picture changes size at a time ffprobe could not tell, " +
        `from 640x360 to 640x480. ${NEEDS}`,
    );
  });
});

describe("scanArgsOf", () => {
  it("reads the keyframes alone of H.264 and HEVC, and every frame of anything else", () => {
    for (const codec of ["h264", "hevc"]) {
      const args = scanArgsOf("/x/a.mp4", codec);
      expect(args.slice(args.indexOf("-skip_frame"), args.indexOf("-skip_frame") + 2)).toEqual([
        "-skip_frame",
        "nokey",
      ]);
      expect(args.at(-1)).toBe("/x/a.mp4");
    }
    for (const codec of ["prores", "mjpeg", "vp9", "av1", ""]) {
      expect(scanArgsOf("/x/a.mov", codec), codec).not.toContain("-skip_frame");
    }
  });
});

// Files made by ffmpeg

async function ffmpeg(...args: string[]): Promise<void> {
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args], { deadlineMs: 60_000 });
}

const SEGMENT_SECONDS = 2;
const H264 = ["-c:v", "libx264", "-preset", "ultrafast"];
const BT601 = ["-colorspace", "bt470bg", "-color_primaries", "bt470bg", "-color_trc", "gamma28"];

let scratch: string;

/** One encode: two seconds of test picture. */
async function segment(name: string, size: string, codec: readonly string[]): Promise<string> {
  const path = join(scratch, name);
  const source = `testsrc=s=${size}:r=24:d=${SEGMENT_SECONDS}`;
  await ffmpeg("-f", "lavfi", "-i", source, ...codec, path);
  return path;
}

/** Two encodes end to end in one file, their streams copied. */
async function joined(name: string, first: string, second: string): Promise<string> {
  const list = join(scratch, `${name}.txt`);
  await writeFile(list, `file '${first}'\nfile '${second}'\n`);
  const path = join(scratch, name);
  await ffmpeg("-f", "concat", "-safe", "0", "-i", list, "-c", "copy", path);
  return path;
}

/** The distinct values a field takes over a file's frames. */
async function valuesOf(path: string, field: string): Promise<string[]> {
  const args = ["-v", "error", "-select_streams", "V:0", "-show_frames"];
  args.push("-show_entries", `frame=${field}:side_data=`, "-of", "csv=p=0", path);
  const { stdout } = await run("ffprobe", args, { deadlineMs: 60_000 });
  // A frame that had side data ends its line with the separator.
  const lines = stdout.split("\n").map((line) => line.replace(/,$/, ""));
  return [...new Set(lines.filter((line) => line !== ""))].toSorted();
}

const made: Record<"steady" | "size" | "format" | "colour" | "motionJpeg", string> = {
  steady: "",
  size: "",
  format: "",
  colour: "",
  motionJpeg: "",
};

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-steady-"));
  const [small, large, full, tagged, jpegSmall, jpegLarge] = await Promise.all([
    segment("small.mp4", "160x90", [...H264, "-pix_fmt", "yuv420p"]),
    segment("large.mp4", "320x180", [...H264, "-pix_fmt", "yuv420p"]),
    segment("full.mp4", "160x90", [...H264, "-pix_fmt", "yuv444p"]),
    segment("tagged.mp4", "160x90", [
      ...H264,
      "-pix_fmt",
      "yuv420p",
      "-color_range",
      "tv",
      ...BT601,
    ]),
    segment("small.mov", "160x90", ["-c:v", "mjpeg", "-pix_fmt", "yuvj420p"]),
    segment("large.mov", "320x180", ["-c:v", "mjpeg", "-pix_fmt", "yuvj420p"]),
  ]);
  [made.steady, made.size, made.format, made.colour, made.motionJpeg] = await Promise.all([
    joined("steady.mp4", small!, small!),
    joined("size.mp4", small!, large!),
    joined("format.mp4", small!, full!),
    joined("colour.mp4", small!, tagged!),
    joined("jpeg.mov", jpegSmall!, jpegLarge!),
  ]);
}, 120_000);

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("requireSteadyPicture on made files", () => {
  it("passes a file of one size and pixel format", async () => {
    expect(await valuesOf(made.steady, "width,height,pix_fmt")).toEqual(["160,90,yuv420p"]);
    await requireSteadyPicture(made.steady);
  });

  it("refuses a change of size, with its time and the two sizes", async () => {
    await expect(requireSteadyPicture(made.size)).rejects.toThrow(
      `${made.size}: its picture changes size at 2.000 s, from 160x90 to 320x180. ${NEEDS}`,
    );
  });

  it("refuses a change of pixel format, with its time and the two formats", async () => {
    await expect(requireSteadyPicture(made.format)).rejects.toThrow(
      `${made.format}: its picture changes pixel format at 2.000 s, ` +
        `from yuv420p to yuv444p. ${NEEDS}`,
    );
  });

  it("passes a change of colour tags alone", async () => {
    // The file does change them: otherwise this would show nothing.
    expect(await valuesOf(made.colour, "color_space")).toEqual(["bt470bg", "unknown"]);
    expect(await valuesOf(made.colour, "width,height,pix_fmt")).toEqual(["160,90,yuv420p"]);
    await requireSteadyPicture(made.colour);
  });

  it("refuses a change of size in a codec it reads every frame of", async () => {
    await expect(requireSteadyPicture(made.motionJpeg)).rejects.toThrow(
      `${made.motionJpeg}: its picture changes size at 2.000 s, from 160x90 to 320x180. ${NEEDS}`,
    );
  });

  it("refuses a file without a picture", async () => {
    const sound = join(scratch, "sound.wav");
    await ffmpeg("-f", "lavfi", "-i", "sine=f=440:r=48000:d=1", sound);
    await expect(requireSteadyPicture(sound)).rejects.toThrow(`${sound}: it has no picture`);
  });
});

// The real recordings. Their folders are open in running servers: the files are read, the
// folders are not loaded.

const research = join(homedir(), ".cache/yarpod/research");
const ep30 = join(research, "rawtest/ep30/pt1");
const ep29 = join(research, "ep29-prep");

/** Null when everything is there, else what is not. */
function absent(...paths: string[]): string | null {
  const missing = paths.filter((path) => !existsSync(path));
  if (missing.length === 0) return null;
  const message = `SKIPPED, media absent: ${missing.join(", ")}`;
  console.warn(message);
  return message;
}

async function expectSteady(paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    const started = performance.now();
    await requireSteadyPicture(path);
    console.info(`steady: ${path} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  }
}

const ep30Absent = absent(join(ep30, "josh.mp4"), join(ep30, "screenshare1.mp4"));
describe.skipIf(ep30Absent !== null)(`episode 30, part 1${ep30Absent ?? ""}`, () => {
  it("passes its takes and its shares, the share whose colour tags change included", async () => {
    const pictures = (await readdir(ep30)).filter((name) => name.endsWith(".mp4"));
    expect(pictures).toContain("screenshare1.mp4");
    expect(pictures.length).toBeGreaterThanOrEqual(4);
    await expectSteady(pictures.map((name) => join(ep30, name)));
  }, 120_000);
});

const ep30Prep = join(ep30, "yarpod/prep");
const ep30PrepAbsent = absent(
  join(ep30Prep, "josh_prepped.mov"),
  join(ep30Prep, "ian_prepped.mov"),
);
describe.skipIf(ep30PrepAbsent !== null)(`episode 30, prepared${ep30PrepAbsent ?? ""}`, () => {
  it("passes its prepared takes", async () => {
    await expectSteady([join(ep30Prep, "josh_prepped.mov"), join(ep30Prep, "ian_prepped.mov")]);
  }, 120_000);
});

const ep29Absent = absent(join(ep29, "josh_prepped.mov"), join(ep29, "ian_prepped.mov"));
describe.skipIf(ep29Absent !== null)(`episode 29, prepared${ep29Absent ?? ""}`, () => {
  it("passes its prepared takes", async () => {
    await expectSteady([join(ep29, "josh_prepped.mov"), join(ep29, "ian_prepped.mov")]);
  }, 120_000);
});
