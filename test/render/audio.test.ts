// Goal: cuts preserve both the source sample clock and the decoded waveform.
// Method: locate an encoded impulse and compare separate renders with one continuous decode.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import {
  MUSIC_STING_FRAMES,
  MUSIC_STING_START,
  OPENING_SOUND_FRAMES,
} from "../../src/core/rules.ts";
import { range, SAMPLES_PER_FRAME } from "../../src/core/time.ts";
import type { Media, Timeline } from "../../src/core/types.ts";
import { renderChunk } from "../../src/render/index.ts";
import { raw } from "./fixtures.ts";

const episode = raw(process.env.YELLING_AT_ROBOTS_LIBRARY ?? "/home/jshlyd/sbox/yellingatrobots");
const timeout = 30_000;
/** What a sound is does not change how it is rendered. */
const MUSIC = { gainDb: 0, role: "music", decision: null } as const;

async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-samples-"));
  onTestFinished(() => rm(dir, { recursive: true }));
  return dir;
}

function ffmpeg(args: string[]) {
  return execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-xerror", ...args], { timeout });
}

function marker(dir: string, extension: string, codec: string, rate: number, offset = 0): Media {
  const path = join(dir, `marker.${extension}`);
  const video = extension === "mp4" || extension === "mov";
  const signal = `0.1*sin(440*2*PI*t)+0.7*eq(n\\,${rate * 2.5})`;
  ffmpeg([
    "-itsoffset",
    String(offset),
    "-f",
    "lavfi",
    "-i",
    `aevalsrc=${signal}:s=${rate}:d=6`,
    ...(video ? ["-f", "lavfi", "-i", "color=s=32x32:r=24:d=6", "-c:v", "libx264"] : []),
    "-c:a",
    codec,
    path,
  ]);
  return {
    path,
    frames: 144,
    width: video ? 32 : 0,
    height: video ? 32 : 0,
    hasVideo: video,
    hasAudio: true,
  };
}

function recording(media: Media): Timeline {
  return {
    frames: 120,
    shots: [],
    markers: [],
    sounds: [{ out: range(0, 120), source: { kind: "file", media, start: 0 }, ...MUSIC }],
  };
}

async function expectShort(dir: string, media: Media, start: number, frames: number) {
  const out = range(0, frames);
  const timeline: Timeline = {
    ...recording(media),
    frames,
    sounds: [
      {
        out: range(0, Math.min(120, frames)),
        source: { kind: "file", media, start: 0 },
        ...MUSIC,
      },
      { out, source: { kind: "file", media, start }, ...MUSIC, gainDb: -6 },
    ],
  };
  const cache = join(dir, "cache");
  const render = renderChunk(
    episode,
    timeline,
    { kind: "audio", quality: "preview", range: out },
    cache,
  );
  await expect(render).rejects.toThrow(`short sound: ${media.path} [${start}, ${start + frames})`);
  expect(await readdir(cache)).toEqual([]);
}

it.each([25, 144, 180])(
  "rejects 120 frames from frame %i of a 144-frame file, without caching",
  { timeout },
  async (start) => {
    const dir = await scratch();
    const media = marker(dir, "mov", "pcm_s16le", 48000);
    await expectShort(dir, { ...media, frames: 500 }, start, 120);
  },
);

it(
  "reports even the fractional-frame overruns in the stock opening and transition music",
  { timeout },
  async ({ skip }) => {
    const { opening, transitionMusic } = episode.assets;
    for (const media of [opening, transitionMusic]) {
      if (!existsSync(media.path)) skip(`missing library file: ${media.path}`);
    }
    const dir = await scratch();
    await expectShort(dir, opening, 0, OPENING_SOUND_FRAMES);
    await expectShort(dir, transitionMusic, MUSIC_STING_START, MUSIC_STING_FRAMES);
  },
);

async function compareChunks(dir: string, media: Media) {
  const timeline = recording(media);
  async function pcm(start: number, end: number) {
    const request = { kind: "audio", quality: "preview", range: range(start, end) } as const;
    const { path } = await renderChunk(episode, timeline, request, dir);
    return ffmpeg(["-i", path, "-f", "s16le", "pipe:1"]);
  }
  const whole = await pcm(0, 120);
  const joined = Buffer.concat([await pcm(0, 23), await pcm(23, 48), await pcm(48, 120)]);
  expect(whole).toHaveLength(120 * SAMPLES_PER_FRAME * 4);
  expect(joined.equals(whole), "different samples after a chunk boundary").toBe(true);
  return whole;
}

it(
  "mutes a stretch to silence with 5 ms fades, and leaves every other sample",
  { timeout },
  async () => {
    const dir = await scratch();
    const media = marker(dir, "mov", "pcm_s16le", 48000);
    const plain = recording(media);
    // The impulse is on frame 60. One mute ends where a chunk below does.
    const silent = [range(20, 23), range(58, 62)];
    const muted = { ...plain, sounds: plain.sounds.map((sound) => ({ ...sound, silent })) };
    async function pcm(timeline: Timeline, start: number, end: number) {
      const request = { kind: "audio", quality: "preview", range: range(start, end) } as const;
      const { path } = await renderChunk(episode, timeline, request, dir);
      return ffmpeg(["-i", path, "-f", "s16le", "pipe:1"]);
    }
    const [before, after] = [await pcm(plain, 0, 120), await pcm(muted, 0, 120)];
    const joined = [await pcm(muted, 0, 23), await pcm(muted, 23, 60), await pcm(muted, 60, 120)];
    expect(Buffer.concat(joined).equals(after), "the same in chunks").toBe(true);
    const fade = 240;
    for (let sample = 0; sample < 120 * SAMPLES_PER_FRAME; sample += 1) {
      const at = sample * 4;
      const [was, is] = [before.readInt16LE(at), after.readInt16LE(at)];
      const inside = silent.some(
        ({ start, end }) => sample >= start * SAMPLES_PER_FRAME && sample < end * SAMPLES_PER_FRAME,
      );
      const near = silent.some(
        ({ start, end }) =>
          sample >= start * SAMPLES_PER_FRAME - fade && sample < end * SAMPLES_PER_FRAME + fade,
      );
      if (inside ? is !== 0 : near ? Math.abs(is) > Math.abs(was) + 1 : is !== was)
        throw new Error(`sample ${sample}: ${was} became ${is}`);
    }
    expect(peakSample(before)).toBe(120_000);
  },
);

function peakSample(pcm: Buffer) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 4) {
    if (pcm.readInt16LE(i) > pcm.readInt16LE(peak)) peak = i;
  }
  return peak / 4;
}

it(
  "places the impulse relative to video zero when the sound starts 250 ms late",
  { timeout },
  async () => {
    const dir = await scratch();
    const whole = await compareChunks(dir, marker(dir, "mov", "pcm_s16le", 48000, 0.25));
    expect(peakSample(whole)).toBe(132_000);
  },
);

it.each([
  ["mov", "pcm_s16le", 44100],
  ["mp4", "aac", 48000],
  ["m4a", "aac", 44100],
  ["webm", "libopus", 48000],
  ["aiff", "pcm_s16be", 48000],
] as const)(
  "keeps the 2.5 s impulse at sample 120000 in %s",
  { timeout },
  async (extension, codec, rate) => {
    const dir = await scratch();
    const whole = await compareChunks(dir, marker(dir, extension, codec, rate));
    expect(peakSample(whole)).toBe(120_000);
  },
);

it(
  "matches the raw ep30 take from sample zero despite the negative AAC priming packet",
  { timeout },
  async ({ skip }) => {
    const media = episode.parts[0]!.takes.josh.media;
    if (!existsSync(media.path)) skip(`missing raw episode 30 take: ${media.path}`);
    const whole = await compareChunks(await scratch(), media);
    const reference = ffmpeg([
      "-i",
      media.path,
      "-t",
      "5",
      "-af",
      "pan=stereo|c0=c0|c1=c0",
      "-f",
      "s16le",
      "pipe:1",
    ]);
    expect(whole.equals(reference)).toBe(true);
  },
);
