// Goal: preview and export play the same edit on exact frame and sample clocks.
// Method: count decoded frames with ffprobe and compare pixels and PCM with the takes.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { CHUNK_FRAMES } from "../../src/core/rules.ts";
import { range, SAMPLES_PER_FRAME } from "../../src/core/time.ts";
import type { Timeline } from "../../src/core/types.ts";
import { renderChunk, renderFinal, renderStill } from "../../src/render/index.ts";
import { edit, insert, prepared, preparedShare, raw, share, shareStarts } from "./fixtures.ts";

const library = process.env.YELLING_AT_ROBOTS_LIBRARY ?? "/home/jshlyd/sbox/yellingatrobots";
const episode = prepared({ dir: join(homedir(), ".cache/yarpod/research/ep29-prep"), library });
const clip = insert(library);
const timeline = edit(episode, clip);
const { josh, ian } = episode.parts[0]!.takes;
const missing = [
  josh.media,
  ian.media,
  episode.assets.opening,
  episode.assets.transitionMusic,
  clip,
].find((media) => !existsSync(media.path));
const timeout = 120_000;

async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-render-"));
  onTestFinished(() => rm(dir, { recursive: true }));
  return dir;
}

function probe(path: string) {
  const lines = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_frames",
      "-show_entries",
      "frame=media_type,key_frame,pts,nb_samples:stream=codec_name,channels,sample_rate,width,height,avg_frame_rate,bits_per_raw_sample",
      "-of",
      "compact",
      path,
    ],
    { encoding: "utf8", timeout: 30_000 },
  ).split("\n");
  const video = lines.filter((line) => line.startsWith("frame|media_type=video"));
  const audio = lines.filter((line) => line.startsWith("frame|media_type=audio"));
  const streams = lines.filter((line) => line.startsWith("stream|"));
  return { video, audio, streams };
}

function checkPicture(result: ReturnType<typeof probe>, frames: number) {
  expect(result.streams.join(" ")).toContain(
    "codec_name=h264|width=1280|height=720|avg_frame_rate=24/1",
  );
  expect(result.video).toHaveLength(frames);
  expect(result.video[0]).toMatch(/key_frame=1\|pts=0\b/);
}

function checkSound(result: ReturnType<typeof probe>, frames: number, codec = "flac") {
  expect(result.streams.join(" ")).toContain(`codec_name=${codec}|sample_rate=48000|channels=2`);
  let samples = 0;
  for (const packet of result.audio) {
    const match = /pts=(\d+)\|nb_samples=(\d+)/.exec(packet);
    expect(Number(match?.[1])).toBe(samples);
    samples += Number(match?.[2]);
  }
  expect(samples).toBe(frames * SAMPLES_PER_FRAME);
}

function decode(path: string, args: string[], seek?: number) {
  const offset = seek === undefined ? [] : ["-ss", String(seek)];
  return execFileSync(
    "ffmpeg",
    ["-v", "error", "-xerror", ...offset, "-i", path, ...args, "pipe:1"],
    { timeout: 30_000, maxBuffer: timeline.frames * SAMPLES_PER_FRAME * 4 },
  );
}

function checkCrops(path: string) {
  const gray = ["-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo"];
  const pair = decode(path, gray);
  expect(pair).toHaveLength(1280 * 720);
  for (const [i, take] of [josh, ian].entries()) {
    const source = decode(take.media.path, gray, 600);
    let error = 0;
    for (let y = 0; y < 720; y++) {
      for (let x = 0; x < 640; x++) {
        const pixel = y * 1280 + x;
        error += (pair[pixel + i * 640]! - source[pixel + 320]!) ** 2;
      }
    }
    // Allow H.264 quantization, not a shifted or swapped crop.
    const psnr = 10 * Math.log10(255 ** 2 / (error / (640 * 720)));
    expect(psnr).toBeGreaterThan(38);
  }
}

const silent: Timeline = {
  frames: 241,
  shots: [{ out: range(0, 241), source: { kind: "black" }, decision: null }],
  sounds: [],
  markers: [],
};

it("shares a concurrent miss and never publishes a short encode", { timeout }, async () => {
  const dir = await scratch();
  const request = { range: range(0, 3), kind: "video", quality: "preview" } as const;
  const [first, second] = await Promise.all([
    renderChunk(episode, silent, request, dir),
    renderChunk(episode, silent, request, dir),
  ]);
  expect(first.path).toBe(second.path);
  expect([first, second].filter(({ renderMs }) => renderMs > 0)).toHaveLength(1);
  const cache = join(dir, "cache");
  // The source is three frames long despite its supplied metadata.
  const source = { kind: "clip", media: { ...clip, path: first.path }, start: 0 } as const;
  const short = { ...silent, shots: [{ out: range(0, 4), source, decision: null }] };
  await expect(
    renderChunk(episode, short, { ...request, range: range(0, 4) }, cache),
  ).rejects.toThrow(/expected 4/);
  expect(await readdir(cache)).toEqual([]);
});

it("keeps a one-frame final tail even without media or any sounds", { timeout }, async () => {
  const dir = await scratch();
  const path = join(dir, "silent.mov");
  await renderFinal(episode, silent, path, () => {});
  const result = probe(path);
  checkPicture(result, 241);
  checkSound(result, 241, "pcm_s24le");
});

it(
  "renders and probes all 15 pairs of preview chunks, including a cut and the opening overhang",
  { timeout },
  async ({ skip }) => {
    if (missing) skip(`missing episode 29 media: ${missing.path}`);
    const dir = await scratch();
    const audio: Buffer[] = [];
    for (let start = 0; start < timeline.frames; start += CHUNK_FRAMES) {
      for (const kind of ["video", "audio"] as const) {
        const request = {
          range: range(start, start + CHUNK_FRAMES),
          kind,
          quality: "preview",
        } as const;
        const result = await renderChunk(episode, timeline, request, dir);
        expect(result.renderMs).toBeGreaterThan(0);
        const decoded = probe(result.path);
        expect(decoded.streams).toHaveLength(1);
        if (kind === "video") {
          checkPicture(decoded, CHUNK_FRAMES);
          if (start === 0) checkCrops(result.path);
        } else {
          checkSound(decoded, CHUNK_FRAMES);
          audio.push(decode(result.path, ["-f", "s16le"]));
        }
        expect(await renderChunk(episode, timeline, request, dir)).toEqual({
          path: result.path,
          renderMs: 0,
        });
      }
    }
    const whole = await renderChunk(
      episode,
      timeline,
      {
        range: range(0, timeline.frames),
        kind: "audio",
        quality: "preview",
      },
      dir,
    );
    expect(Buffer.concat(audio).equals(decode(whole.path, ["-f", "s16le"]))).toBe(true);
    const { path } = await renderStill(episode, timeline, 48, 320, dir);
    expect(probe(path).streams[0]).toContain("codec_name=mjpeg|width=320|height=180");
  },
);

it(
  "joins odd-length FLAC chunks on a sample boundary inside a continuous take",
  { timeout },
  async ({ skip }) => {
    if (missing) skip(`missing episode 29 media: ${missing.path}`);
    const dir = await scratch();
    async function pcm(start: number, end: number) {
      const { path } = await renderChunk(
        episode,
        timeline,
        { range: range(start, end), kind: "audio", quality: "preview" },
        dir,
      );
      checkSound(probe(path), end - start);
      return decode(path, ["-f", "s16le"]);
    }
    const joined = Buffer.concat([await pcm(0, 23), await pcm(23, 48)]);
    const whole = await pcm(0, 48);
    expect(whole).toHaveLength(96_000 * 4);
    expect(joined.equals(whole)).toBe(true);
  },
);

// A white share on dark cameras and matte exposes the fitted rectangle in a JPEG.
it.each([
  [1920, 970],
  [1372, 1078],
  [1918, 1058],
  [1840, 1078],
  [1470, 1078],
] as const)(
  "centres a %ix%i share without cropping or stretching in rail and shelf",
  { timeout },
  async (width, height) => {
    const dir = await scratch();
    const path = join(dir, "white.mp4");
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `color=white:s=${width}x${height}:r=24:d=0.25`,
        "-c:v",
        "libx264",
        path,
      ],
      { timeout: 30_000 },
    );
    const camera = await renderChunk(
      episode,
      silent,
      { kind: "video", quality: "preview", range: range(0, 6) },
      dir,
    );
    const source = raw(dir);
    const part = source.parts[0]!;
    const screen = part.shares[0]!;
    const media = { ...screen.media, width, height, path, frames: 6 };
    const take = (host: "ian" | "josh", hasVideo: boolean) => ({
      ...part.takes[host],
      media: { ...part.takes[host].media, path: camera.path, frames: 6, hasVideo },
    });
    for (const [preset, pair, x, y, w, h] of [
      ["rail", false, 0, 0, 982, 720],
      ["rail", true, 0, 96, 1044, 528],
      ["shelf", false, 298, 0, 982, 720],
      ["shelf", true, 46, 0, 1188, 600],
    ] as const) {
      const takes = { josh: take("josh", true), ian: take("ian", pair) };
      const input = { ...source, parts: [{ ...part, shares: [{ ...screen, media }], takes }] };
      const still = await renderStill(input, share(preset, "bottomRight", 0), 0, 1280, dir);
      const pixels = decode(still.path, ["-pix_fmt", "gray", "-f", "rawvideo"]);
      expect(pixels).toHaveLength(1280 * 720);
      const scale = Math.min(w / width, h / height);
      const cx = x + w / 2;
      const cy = y + h / 2;
      const row = pixels.subarray(cy * 1280, (cy + 1) * 1280);
      const column = Buffer.from(Array.from({ length: 720 }, (_, i) => pixels[i * 1280 + cx]!));
      for (const [line, centre, length] of [
        [row, cx, width * scale],
        [column, cy, height * scale],
      ] as const) {
        const first = line.findIndex((value) => value > 128);
        const end = line.findLastIndex((value) => value > 128) + 1;
        // FFmpeg rounds to even dimensions and chroma-aligned offsets.
        expect(Math.abs(end - first - length)).toBeLessThanOrEqual(2);
        expect(Math.abs((first + end) / 2 - centre)).toBeLessThanOrEqual(1);
      }
    }
  },
);

it("renders each screen-share preset at 740 s", { timeout }, async ({ skip }) => {
  const episode = raw(library);
  const part = episode.parts[0]!;
  for (const media of [part.takes.josh.media, part.takes.ian.media, part.shares[0]!.media]) {
    if (!existsSync(media.path)) skip(`missing episode 30 media: ${media.path}`);
  }
  const dir = await scratch();
  for (const preset of ["overlay", "rail", "shelf", "loupe"] as const) {
    const { path } = await renderChunk(
      episode,
      share(preset),
      { range: range(0, 48), kind: "video", quality: "preview" },
      join(dir, preset),
    );
    checkPicture(probe(path), 48);
  }
});

it(
  "exports 30 s with gapless 24-bit PCM and both mono mics at unity in both channels",
  { timeout },
  async ({ skip }) => {
    if (missing) skip(`missing episode 29 media: ${missing.path}`);
    const dir = await scratch();
    const movie = join(dir, "episode 29.mov");
    const progress: number[] = [];
    await renderFinal(episode, timeline, movie, (value) => progress.push(value));
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(await readdir(dir)).toEqual(["episode 29.mov"]);
    const result = probe(movie);
    checkPicture(result, 720);
    checkSound(result, 720, "pcm_s24le");
    expect(result.streams.join(" ")).toContain("bits_per_raw_sample=24");
    const args = ["-t", "0.125", "-f", "s32le"];
    const left = decode(josh.media.path, args, 600);
    const right = decode(ian.media.path, args, 600);
    const mix = decode(movie, args);
    expect(mix).toHaveLength(6000 * 8);
    for (let i = 0; i < 6000; i++) {
      const sum = left.readInt32LE(i * 4) + right.readInt32LE(i * 4);
      expect(mix.readInt32LE(i * 8)).toBe(sum);
      expect(mix.readInt32LE(i * 8 + 4)).toBe(sum);
    }
  },
);

// Episode 30, output frame 19613: the share starts over takes that run on,
// and its frames gain a colour range and space one frame later. ffmpeg 9.0.2
// rebuilt the graph there: the unit never ended, and the share's first frames
// came out different from run to run.
it("renders a share whose frame properties change as it starts", { timeout }, async ({ skip }) => {
  const episode = preparedShare({
    dir: join(homedir(), ".cache/yarpod/research/rawtest/ep30/pt1/yarpod/prep"),
    library,
  });
  const part = episode.parts[0]!;
  for (const media of [part.takes.josh.media, part.takes.ian.media, part.shares[0]!.media]) {
    if (!existsSync(media.path)) skip(`missing episode 30 media: ${media.path}`);
  }
  const frames = ["-f", "framemd5"];
  for (const quality of ["preview", "final"] as const) {
    const request = { range: range(0, 48), kind: "video", quality } as const;
    const first = await renderChunk(episode, shareStarts(21166, 29), request, await scratch());
    checkPicture(probe(first.path), 48);
    const again = await renderChunk(episode, shareStarts(21166, 29), request, await scratch());
    expect(decode(again.path, frames).equals(decode(first.path, frames))).toBe(true);
  }
  // The share alone, from the frame where it starts: the same frames as inside the unit above.
  const alone = { ...shareStarts(21166, 29), frames: 19 };
  const shots = [{ ...alone.shots[1]!, out: range(0, 19) }];
  const request = { range: range(0, 19), kind: "video", quality: "final" } as const;
  const paths = [];
  for (let run = 0; run < 3; run++) {
    paths.push((await renderChunk(episode, { ...alone, shots }, request, await scratch())).path);
  }
  for (const path of paths) {
    checkPicture(probe(path), 19);
    expect(decode(path, frames).equals(decode(paths[0]!, frames))).toBe(true);
  }
});
