// Goal: `filePeaksOf` gives one loudness value per frame of any sound file
// ffmpeg reads, from the file's first frame to its last: a WAV, an AIFF as
// the music is, and the sound of an MP4 as the opening's and closing's is.
// Method: ffmpeg makes each in scratch from one known signal: 30 frames of
// silence, then 42 frames of a tone at half scale. The values are compared
// with the signal, not with another measurement.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FILE_FRAMES_PER_PEAK, filePeaksOf } from "../../src/ingest/index.ts";

const SILENT_FRAMES = 30;
const FRAMES = 72;
/** 48 kHz samples of silence: 2000 a frame. */
const SILENT_SAMPLES = SILENT_FRAMES * 2000;
const SIGNAL = `0.5*gte(n,${SILENT_SAMPLES})*sin(2*PI*440*t)`;

const FILES = [
  { name: "a WAV", file: "line.wav", codec: ["-c:a", "pcm_s24le"], picture: false, exact: true },
  { name: "an AIFF", file: "music.aif", codec: ["-c:a", "pcm_s16be"], picture: false, exact: true },
  // AAC is lossy and its encoder smears a sudden start over its neighbours.
  {
    name: "the sound of an MP4",
    file: "credits.mp4",
    codec: ["-c:a", "aac", "-b:a", "192k"],
    picture: true,
    exact: false,
  },
] as const;

let dir = "";

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "yarpod-file-peaks-"));
  for (const { file, codec, picture } of FILES) {
    const args = ["-nostdin", "-v", "error", "-xerror"];
    args.push("-f", "lavfi", "-i", `aevalsrc='${SIGNAL}':s=48000:d=${FRAMES / 24}`);
    if (picture)
      args.push("-f", "lavfi", "-i", `color=s=32x32:r=24:d=${FRAMES / 24}`, "-c:v", "libx264");
    execFileSync("ffmpeg", [...args, ...codec, join(dir, file)], { timeout: 60_000 });
  }
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("the peaks of a file", () => {
  for (const { name, file, exact } of FILES) {
    it(`measures ${name}: silence, then a tone at half scale`, async () => {
      const { framesPerPeak, peaks } = await filePeaksOf(join(dir, file));
      expect(framesPerPeak).toBe(FILE_FRAMES_PER_PEAK);
      expect(framesPerPeak).toBe(1);
      if (exact) expect(peaks).toHaveLength(FRAMES);
      // AAC pads its last packet: a frame more at most.
      else expect(peaks.length - FRAMES).toBeOneOf([0, 1, 2]);
      // The frame before the tone and the tone's first hold what the resampler rings.
      const quiet = peaks.slice(0, SILENT_FRAMES - 1);
      const loud = peaks.slice(SILENT_FRAMES + 1, FRAMES - 1);
      expect(Math.max(...quiet)).toBeLessThan(exact ? 0.001 : 0.02);
      for (const level of loud) expect(Math.abs(level - 0.5)).toBeLessThan(exact ? 0.01 : 0.05);
      for (const level of peaks) expect(level * 1000).toBe(Math.round(level * 1000));
    });
  }

  it("fails for a file with no sound, and for no file", async () => {
    const silent = join(dir, "silent.mp4");
    execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=s=32x32:r=24:d=1",
        "-c:v",
        "libx264",
        silent,
      ],
      { timeout: 60_000 },
    );
    await expect(filePeaksOf(silent)).rejects.toThrow();
    await expect(filePeaksOf(join(dir, "nothing.wav"))).rejects.toThrow();
  });
});
