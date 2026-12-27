// Goal: fine peaks place a sound to within one value (an eighth of a frame), follow the source
// clock across parts, and are the same measure as the coarse peaks: the coarse peak of a stretch
// is the highest of the fine ones it covers, exactly.
// Method: tones that start at a known sample, made by ffmpeg in scratch and laid out as a
// two-part episode; then one minute of the real episode 29, skipped with a message when absent.
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Episode, HostId, Media, Part, Take } from "../../src/core/types.ts";
import { finePeaksOf, peaksOf } from "../../src/ingest/index.ts";
import { probe } from "../../src/ingest/probe.ts";
import { run } from "../../src/ingest/run.ts";
import { EP29_PREP as ep29 } from "../recordings.ts";

const PER_FRAME = 8;
/** 48 kHz samples one fine value covers. */
const SAMPLES_PER_VALUE = 2000 / PER_FRAME;
const PART_FRAMES = 96;
/** Where Josh's tone starts in each part, in 48 kHz samples: the middle of a value. */
const ONSET_1 = 61_337;
const ONSET_2 = 30_137;

function sound(path: string, hasAudio = true, frames = PART_FRAMES): Media {
  return { path, frames, width: 0, height: 0, hasVideo: false, hasAudio };
}

function take(host: HostId, media: Media): Take {
  return { host, media, words: [], bleeps: [], away: [] };
}

function episodeOf(parts: readonly Record<HostId, Media>[], frames: number): Episode {
  const nowhere = sound("/nowhere", false);
  return {
    number: 99,
    dir: "/nowhere",
    frames: frames * parts.length,
    parts: parts.map((media, index): Part => ({
      id: `pt${index + 1}`,
      offset: index * frames,
      frames,
      takes: { josh: take("josh", media.josh), ian: take("ian", media.ian) },
      shares: [],
      claps: [],
    })),
    assets: { opening: nowhere, codingOpening: null, closing: nowhere, transitionMusic: nowhere },
  };
}

/** A 1 kHz tone of `level` from 48 kHz sample `onset` on, silence before it. */
async function tone(
  path: string,
  seconds: number,
  level: number,
  onset: number,
  codec: "pcm_s16le" | "aac" = "pcm_s16le",
): Promise<void> {
  const source = `aevalsrc='${level}*sin(2*PI*1000*t)*gte(n,${onset})':s=48000:d=${seconds}`;
  const args = ["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", source];
  await run("ffmpeg", [...args, "-c:a", codec, path], { deadlineMs: 60_000 });
}

/** The coarse peaks the fine ones make: the highest of each `framesPerPeak` frames' values. */
function coarseOf(fine: readonly number[], framesPerPeak: number): number[] {
  const coarse: number[] = [];
  const size = framesPerPeak * PER_FRAME;
  for (let at = 0; at < fine.length; at += size) {
    coarse.push(Math.max(...fine.slice(at, at + size)));
  }
  return coarse;
}

let scratch: string;
let episode: Episode;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-fine-peaks-"));
  const file = (name: string) => join(scratch, name);
  await Promise.all([
    // A second longer than its part: what follows the part is not on the source clock.
    tone(file("pt1-josh.wav"), 5, 0.5, ONSET_1),
    tone(file("pt2-josh.wav"), 4, 0.25, ONSET_2),
    // A second shorter than its part, and its take says so: the rest is silence.
    tone(file("pt2-ian.wav"), 3, 0.125, 0),
    // As a raw take holds its sound.
    tone(file("raw.mp4"), 4, 0.5, ONSET_1, "aac"),
  ]);
  episode = episodeOf(
    [
      { josh: sound(file("pt1-josh.wav")), ian: sound(file("no-such.wav"), false) },
      { josh: sound(file("pt2-josh.wav")), ian: sound(file("pt2-ian.wav"), true, 72) },
    ],
    PART_FRAMES,
  );
}, 120_000);

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("fine peaks of tones made in scratch", () => {
  it("rise where the tone starts, to within one value", async () => {
    const window = { start: 10, end: 60 };
    const fine = await finePeaksOf(episode, window);
    expect(fine.peaksPerFrame).toBe(PER_FRAME);
    expect(fine.range).toEqual(window);
    const { josh, ian } = fine.hosts;
    expect(josh).toHaveLength(50 * PER_FRAME);
    expect(ian).toEqual(Array.from({ length: 50 * PER_FRAME }, () => 0));

    const onset = Math.floor(ONSET_1 / SAMPLES_PER_VALUE) - window.start * PER_FRAME;
    expect(onset).toBe(165);
    const rise = josh.findIndex((value) => value > 0.25);
    expect(Math.abs(rise - onset)).toBeLessThanOrEqual(1);
    expect(Math.max(...josh.slice(0, onset - 1))).toBeLessThan(0.01);
    expect(Math.min(...josh.slice(onset + 2))).toBeGreaterThan(0.45);
    expect(Math.max(...josh)).toBeLessThanOrEqual(0.51);
  });

  it("place the sound of a raw take, in AAC, wherever the window starts", async () => {
    const raw = sound(join(scratch, "raw.mp4"));
    const rawEpisode = episodeOf([{ josh: raw, ian: sound("/nowhere", false) }], PART_FRAMES);
    const onset = Math.floor(ONSET_1 / SAMPLES_PER_VALUE);
    const coarse = await peaksOf(rawEpisode, 1);
    for (const start of [0, 1, 2, 10, 24, 29]) {
      const fine = await finePeaksOf(rawEpisode, { start, end: 60 });
      const { josh } = fine.hosts;
      const rise = josh.findIndex((value) => value > 0.25) + start * PER_FRAME;
      expect(Math.abs(rise - onset), `from ${start}`).toBeLessThanOrEqual(1);
      // A lossy decoder is not the same to the sample after a seek; the measure is.
      const made = coarseOf(josh, 1);
      for (const [at, value] of made.entries()) {
        expect(value, `frame ${start + at} from ${start}`).toBeCloseTo(
          coarse.hosts.josh[start + at]!,
          2,
        );
      }
    }
  });

  it("follow the source clock from one part into the next", async () => {
    const window = { start: 90, end: 136 };
    const { range, hosts } = await finePeaksOf(episode, window);
    expect(range).toEqual(window);
    const ofPart1 = (PART_FRAMES - window.start) * PER_FRAME;
    const onset = ofPart1 + Math.floor(ONSET_2 / SAMPLES_PER_VALUE);
    expect(hosts.josh).toHaveLength(46 * PER_FRAME);
    expect(Math.min(...hosts.josh.slice(0, ofPart1))).toBeGreaterThan(0.45);
    // Part 1's sound runs on past the part; part 2's silence is what the clock holds here.
    expect(Math.max(...hosts.josh.slice(ofPart1, onset - 1))).toBeLessThan(0.01);
    const rise = hosts.josh.findIndex((value, at) => at >= ofPart1 && value > 0.125);
    expect(Math.abs(rise - onset)).toBeLessThanOrEqual(1);
    for (const value of hosts.josh.slice(onset + 2)) {
      expect(value).toBeGreaterThan(0.2);
      expect(value).toBeLessThan(0.3);
    }

    expect(hosts.ian.slice(0, ofPart1)).toEqual(Array.from({ length: ofPart1 }, () => 0));
    for (const value of hosts.ian.slice(ofPart1 + 1)) {
      expect(value).toBeGreaterThan(0.1);
      expect(value).toBeLessThan(0.15);
    }
  });

  it("cut a window down to the episode", async () => {
    const past = await finePeaksOf(episode, { start: 180, end: 700 });
    expect(past.range).toEqual({ start: 180, end: 192 });
    expect(past.hosts.josh).toHaveLength(12 * PER_FRAME);
    expect(Math.min(...past.hosts.josh)).toBeGreaterThan(0.2);
    // Ian's sound of part 2 stopped at frame 72 of it.
    expect(past.hosts.ian).toEqual(Array.from({ length: 12 * PER_FRAME }, () => 0));

    const beyond = await finePeaksOf(episode, { start: 500, end: 600 });
    expect(beyond).toEqual({
      peaksPerFrame: PER_FRAME,
      range: { start: 192, end: 192 },
      hosts: { josh: [], ian: [] },
    });
    const none = await finePeaksOf(episode, { start: 40, end: 40 });
    expect(none.range).toEqual({ start: 40, end: 40 });
    expect(none.hosts).toEqual({ josh: [], ian: [] });
  });

  it("fail, naming the file, where the take says there are frames and the file gives none", async () => {
    // The file lasts 72 frames and this take says 96, as after a shorter file took its place.
    const short = join(scratch, "pt2-ian.wav");
    const claimed = episodeOf(
      [{ josh: sound(join(scratch, "pt1-josh.wav")), ian: sound(short) }],
      PART_FRAMES,
    );
    for (const window of [
      { start: 60, end: 96 },
      { start: 80, end: 90 },
      { start: 0, end: 74 },
    ]) {
      const refused = expect(finePeaksOf(claimed, window), `${window.start}..${window.end}`);
      await refused.rejects.toThrow(`short sound: ${short}`);
    }
    await expect(peaksOf(claimed, 6)).rejects.toThrow(`short sound: ${short}`);
    // What the file holds is measured as before, up to its last frame.
    const held = await finePeaksOf(claimed, { start: 10, end: 72 });
    expect(Math.min(...held.hosts.ian)).toBeGreaterThan(0.1);
    expect(Math.min(...held.hosts.josh.slice(-PER_FRAME))).toBeGreaterThan(0.45);
  });

  it("refuse a window that is not a range of frames", async () => {
    await expect(finePeaksOf(episode, { start: 20, end: 10 })).rejects.toThrow(/assertion failed/);
    await expect(finePeaksOf(episode, { start: 1.5, end: 10 })).rejects.toThrow(/assertion failed/);
  });

  it("are the coarse peaks' measure, and the same whatever the window", async () => {
    const whole = await finePeaksOf(episode, { start: 0, end: episode.frames });
    for (const framesPerPeak of [1, 6, 7]) {
      const coarse = await peaksOf(episode, framesPerPeak);
      for (const host of ["josh", "ian"] as const) {
        expect(coarseOf(whole.hosts[host], framesPerPeak)).toEqual(coarse.hosts[host]);
      }
    }
    expect(Math.max(...whole.hosts.ian.slice(0, PART_FRAMES * PER_FRAME))).toBe(0);
    expect(Math.max(...whole.hosts.ian.slice((PART_FRAMES + 73) * PER_FRAME))).toBe(0);

    for (const window of [
      { start: 37, end: 121 },
      { start: 1, end: 2 },
      { start: 95, end: 97 },
      { start: 160, end: 192 },
    ]) {
      const fine = await finePeaksOf(episode, window);
      for (const host of ["josh", "ian"] as const) {
        expect(fine.hosts[host], `${host} ${window.start}..${window.end}`).toEqual(
          whole.hosts[host].slice(window.start * PER_FRAME, window.end * PER_FRAME),
        );
      }
    }
  });
});

const ep29Takes = { josh: join(ep29, "josh_prepped.mov"), ian: join(ep29, "ian_prepped.mov") };
const ep29Missing = Object.values(ep29Takes).filter((path) => !existsSync(path));
const ep29Absent =
  ep29Missing.length === 0 ? "" : `SKIPPED, media absent: ${ep29Missing.join(", ")}`;
if (ep29Absent !== "") console.warn(ep29Absent);

describe.skipIf(ep29Absent !== "")(`fine peaks of episode 29, prepared${ep29Absent}`, () => {
  /** One minute of the show, twenty minutes in. */
  const MINUTE = { start: 28_800, end: 30_240 };
  const FRAMES_PER_PEAK = 6;
  let real: Episode;

  beforeAll(async () => {
    const [josh, ian] = await Promise.all([
      probe(ep29Takes.josh, "take"),
      probe(ep29Takes.ian, "take"),
    ]);
    real = episodeOf([{ josh, ian }], Math.min(josh.frames, ian.frames));
  }, 60_000);

  it("agree with the coarse peaks for one minute of the show", async () => {
    const [coarse, fine] = await Promise.all([
      peaksOf(real, FRAMES_PER_PEAK),
      finePeaksOf(real, MINUTE),
    ]);
    for (const host of ["josh", "ian"] as const) {
      const values = fine.hosts[host];
      expect(values).toHaveLength(1440 * PER_FRAME);
      const made = coarseOf(values, FRAMES_PER_PEAK);
      const measured = coarse.hosts[host].slice(
        MINUTE.start / FRAMES_PER_PEAK,
        MINUTE.end / FRAMES_PER_PEAK,
      );
      expect(made).toEqual(measured);
      // The minute has speech in it, and the fine values show more than the coarse ones.
      expect(Math.max(...values)).toBeGreaterThan(0.05);
      const below = values.filter((value, at) => {
        return value < made[Math.floor(at / (FRAMES_PER_PEAK * PER_FRAME))]! / 2;
      });
      expect(below.length).toBeGreaterThan(values.length / 10);
    }
  }, 300_000);

  it("answer a window of 20 seconds in under a second", async () => {
    const window = { start: MINUTE.start + 7, end: MINUTE.start + 7 + 480 };
    const started = performance.now();
    const fine = await finePeaksOf(real, window);
    const ms = performance.now() - started;
    console.info(`fine peaks of 20 s of ep29, both hosts: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000);
    expect(fine.range).toEqual(window);
    const minute = await finePeaksOf(real, MINUTE);
    for (const host of ["josh", "ian"] as const) {
      expect(fine.hosts[host]).toEqual(minute.hosts[host].slice(7 * PER_FRAME, 487 * PER_FRAME));
    }
  }, 60_000);
});
