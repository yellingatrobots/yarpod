// Goal: a take's peaks, fine and coarse, lie at the frames where the renderer plays its sound,
// also for a take whose sound starts later than its picture and for one whose streams start
// after the file's time 0.
// Method: takes made by ffmpeg in scratch, a quiet tone with two loud bursts at known samples.
// The renderer renders the take's sound; the render is measured as the peaks are, and where
// each is loud is compared. Nothing here works out where the sound ought to be.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { range, SAMPLES_PER_FRAME, type Range } from "../../src/core/time.ts";
import type { Episode, Media, Take, Timeline } from "../../src/core/types.ts";
import { finePeaksOf, peaksOf } from "../../src/ingest/index.ts";
import { renderChunk } from "../../src/render/index.ts";

const PER_FRAME = 8;
/** 48 kHz samples one fine value covers. */
const SAMPLES_PER_VALUE = SAMPLES_PER_FRAME / PER_FRAME;
const TAKE_FRAMES = 144;
const SHOWN_FRAMES = 120;
/** Between the quiet tone's level, 0.1, and the bursts', 0.5. */
const LOUD = 0.3;
/** The bursts, in 48 kHz samples of the sound stream: each edge is the middle of a fine value. */
const BURSTS = [
  [1125, 9125],
  [61_375, 100_125],
] as const;

const TAKES = [
  { name: "sound and picture from time 0", file: "plain.mov", soundLate: 0, bothLate: 0 },
  { name: "sound 250 ms after the picture", file: "late.mov", soundLate: 0.25, bothLate: 0 },
  { name: "both streams from 1 s", file: "shifted.mov", soundLate: 0, bothLate: 1 },
] as const;

function ffmpeg(args: readonly string[]): Buffer {
  return execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-xerror", ...args], {
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function makeTake(path: string, soundLate: number, bothLate: number): void {
  const loud = BURSTS.map(([from, to]) => `between(n,${from},${to - 1})`).join("+");
  const signal = `(0.1+0.4*(${loud}))*sin(2*PI*1000*t)`;
  const sound = ["-f", "lavfi", "-i", `aevalsrc='${signal}':s=48000:d=6`];
  const picture = ["-f", "lavfi", "-i", "color=s=32x32:r=24:d=6"];
  const args = ["-itsoffset", String(bothLate + soundLate), ...sound];
  args.push("-itsoffset", String(bothLate), ...picture);
  args.push("-c:v", "libx264", "-c:a", "pcm_s16le", path);
  ffmpeg(args);
}

function episodeOf(path: string): Episode {
  const media: Media = {
    path,
    frames: TAKE_FRAMES,
    width: 32,
    height: 32,
    hasVideo: true,
    hasAudio: true,
  };
  const nowhere: Media = { ...media, path: "/nowhere", hasVideo: false, hasAudio: false };
  const take = (host: Take["host"], of: Media): Take => ({
    host,
    media: of,
    words: [],
    bleeps: [],
    away: [],
  });
  return {
    number: 99,
    dir: "/nowhere",
    frames: SHOWN_FRAMES,
    parts: [
      {
        id: "pt1",
        offset: 0,
        frames: SHOWN_FRAMES,
        takes: { josh: take("josh", media), ian: take("ian", nowhere) },
        shares: [],
        claps: [],
      },
    ],
    assets: { opening: nowhere, codingOpening: null, closing: nowhere, transitionMusic: nowhere },
  };
}

/** Josh's sound of the whole part as the renderer plays it: a fine value per 250 samples. */
async function heard(episode: Episode, cacheDir: string): Promise<number[]> {
  const whole = range(0, SHOWN_FRAMES);
  const timeline: Timeline = {
    frames: SHOWN_FRAMES,
    shots: [],
    markers: [],
    sounds: [
      {
        out: whole,
        source: { kind: "host", part: "pt1", host: "josh", start: 0 },
        gainDb: 0,
        role: "host",
        decision: null,
      },
    ],
  };
  const request = { kind: "audio", quality: "preview", range: whole } as const;
  const { path } = await renderChunk(episode, timeline, request, cacheDir);
  const pcm = ffmpeg(["-i", path, "-f", "s16le", "pipe:1"]);
  // Two channels of 16 bits, both the take's one.
  expect(pcm).toHaveLength(SHOWN_FRAMES * SAMPLES_PER_FRAME * 4);
  const values = Array.from({ length: SHOWN_FRAMES * PER_FRAME }, () => 0);
  for (let sample = 0; sample * 4 < pcm.length; sample++) {
    const at = Math.floor(sample / SAMPLES_PER_VALUE);
    values[at] = Math.max(values[at]!, Math.abs(pcm.readInt16LE(sample * 4)) / 32768);
  }
  return values;
}

/** Where the values are loud, as a line of `#` and `.`: a mismatch shows where. */
function loudOf(values: readonly number[]): string {
  return values.map((value) => (value > LOUD ? "#" : ".")).join("");
}

/** The highest of each frame's values. */
function framesOf(values: readonly number[]): number[] {
  const frames: number[] = [];
  for (let at = 0; at < values.length; at += PER_FRAME) {
    frames.push(Math.max(...values.slice(at, at + PER_FRAME)));
  }
  return frames;
}

const WINDOWS: readonly Range[] = [
  range(0, SHOWN_FRAMES),
  range(2, 8),
  range(1, 30),
  range(5, 60),
  range(28, 100),
];

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-peaks-heard-"));
  for (const { file, soundLate, bothLate } of TAKES) {
    makeTake(join(scratch, file), soundLate, bothLate);
  }
}, 120_000);

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe.each(TAKES)("peaks of a take with $name", ({ file }) => {
  let episode: Episode;
  let rendered: number[];

  beforeAll(async () => {
    episode = episodeOf(join(scratch, file));
    rendered = await heard(episode, join(scratch, `cache-${file}`));
    // The render has both bursts in it: the comparison below is not of silence with silence.
    expect(loudOf(rendered)).toMatch(/^\.+#{30,}\.+#{100,}\.*$/);
  }, 60_000);

  it.each(WINDOWS)("fine, from $start to $end, are loud where the render is", async (window) => {
    const fine = await finePeaksOf(episode, window);
    expect(fine.range).toEqual(window);
    const here = rendered.slice(window.start * PER_FRAME, window.end * PER_FRAME);
    expect(loudOf(fine.hosts.josh)).toBe(loudOf(here));
    // And silent only where the render is: the 0.1 tone is far above both.
    const silent = (values: readonly number[]) => values.map((value) => value < 0.02);
    expect(silent(fine.hosts.josh)).toEqual(silent(here));
  });

  it("coarse are loud in the frames where the render is, and are the fine ones' measure", async () => {
    const coarse = await peaksOf(episode, 1);
    expect(loudOf(coarse.hosts.josh)).toBe(loudOf(framesOf(rendered)));
    const fine = await finePeaksOf(episode, range(0, SHOWN_FRAMES));
    expect(framesOf(fine.hosts.josh)).toEqual(coarse.hosts.josh);
  });
});
