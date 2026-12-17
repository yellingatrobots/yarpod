/**
 * Clapperboard claps in a host's sound.
 *
 * The method of docs/research/13-show-anatomy.md, section 1: the sound in 5 ms
 * windows; in each, the level in four bands from 200 Hz to 19 kHz and their
 * geometric mean ("broadband"); a clap is a window whose broadband level is
 * high and far above the loudest window shortly before and shortly after it.
 * On that score the five known claps measured +8.9 to +12.0 dB and the next
 * candidate -0.7 dB; on broadband level alone -11.7 to -13.0 dB.
 */
import { assert } from "../core/assert.ts";
import { SAMPLE_RATE, secondsToFrame, type Frame } from "../core/time.ts";
import { decodeSound } from "./run.ts";

const WINDOW_SAMPLES = 240;
const WINDOWS_PER_SECOND = SAMPLE_RATE / WINDOW_SAMPLES;
/** Bins of a 240-point transform, 200 Hz each: 0.2-1.2, 1.2-4, 4-10 and 10-19 kHz. */
const BANDS: readonly (readonly [number, number])[] = [
  [1, 6],
  [6, 20],
  [20, 50],
  [50, 95],
];
/** The surroundings a clap stands out from, in windows before and after it. */
const EARLY: readonly [number, number] = [-28, -5];
const LATE: readonly [number, number] = [10, 33];
const SURROUNDINGS_FLOOR = 0.002;
const CONTRAST_EXPONENT = 0.4;
/** Halfway between the weakest real clap and the strongest other sound. */
const SCORE_DB_MIN = 4;
/** One clap rings on for a while: of windows this close together, only the strongest counts. */
const CLAP_SPACING_WINDOWS = 60;

const SCORE_MIN = 10 ** (SCORE_DB_MIN / 20);
/** No window quieter than this can reach SCORE_MIN, even in silence. */
const BROADBAND_MIN =
  (SCORE_MIN * SURROUNDINGS_FLOOR ** (2 * CONTRAST_EXPONENT)) ** (1 / (1 + 2 * CONTRAST_EXPONENT));

const COS = Float64Array.from({ length: WINDOW_SAMPLES }, (_, n) =>
  Math.cos((2 * Math.PI * n) / WINDOW_SAMPLES),
);
const SIN = Float64Array.from({ length: WINDOW_SAMPLES }, (_, n) =>
  Math.sin((2 * Math.PI * n) / WINDOW_SAMPLES),
);

/** The geometric mean of the four band levels of one window; full scale is 1. */
function broadbandOf(window: Float64Array): number {
  let product = 1;
  for (const [from, to] of BANDS) {
    let power = 0;
    for (let bin = from; bin < to; bin++) {
      let re = 0;
      let im = 0;
      let phase = 0;
      for (let n = 0; n < WINDOW_SAMPLES; n++) {
        re += window[n]! * COS[phase]!;
        im -= window[n]! * SIN[phase]!;
        phase += bin;
        if (phase >= WINDOW_SAMPLES) phase -= WINDOW_SAMPLES;
      }
      power += (re * re + im * im) / (WINDOW_SAMPLES * WINDOW_SAMPLES);
    }
    product *= 1e-6 + Math.sqrt(2 * power);
  }
  return product ** (1 / BANDS.length);
}

/**
 * Takes 48 kHz mono samples in order; `finish` gives the claps in seconds.
 *
 * The transform is the cost, so it runs only where it can matter: a window's
 * broadband level is at most half its RMS, so a window with too little RMS is
 * skipped, and the surroundings are measured only around a loud window.
 */
export function clapDetector(): {
  push(samples: Int16Array): void;
  finish(): number[];
} {
  const windowsBack = -EARLY[0];
  /** The last windows, oldest first, for measuring what came before a loud one. */
  const recent: Float64Array[] = [];
  const broadband = new Map<number, number>();
  const loud: number[] = [];
  let filling = new Float64Array(WINDOW_SAMPLES);
  let filled = 0;
  let index = 0;
  let measureThrough = -1;

  const measured = (at: number, window: Float64Array): number => {
    const known = broadband.get(at);
    if (known !== undefined) return known;
    const level = broadbandOf(window);
    broadband.set(at, level);
    return level;
  };

  const windowDone = (window: Float64Array): void => {
    let squares = 0;
    for (let n = 0; n < WINDOW_SAMPLES; n++) squares += window[n]! * window[n]!;
    const rms = Math.sqrt(squares / WINDOW_SAMPLES);
    if (rms / 2 + 1e-6 >= BROADBAND_MIN && measured(index, window) >= BROADBAND_MIN) {
      loud.push(index);
      for (let back = 1; back <= recent.length; back++) {
        measured(index - back, recent[recent.length - back]!);
      }
      measureThrough = index + LATE[1];
    } else if (index <= measureThrough) {
      measured(index, window);
    }
    recent.push(window);
    if (recent.length > windowsBack) recent.shift();
    index += 1;
  };

  /** The loudest measured window in a stretch relative to `at`; silence beyond the file. */
  const loudest = (at: number, [from, to]: readonly [number, number]): number => {
    let max = 0;
    for (let other = at + from; other <= at + to; other++) {
      if (other < 0 || other >= index) continue;
      const level = broadband.get(other);
      assert(level !== undefined, `window ${other} near ${at} was not measured`);
      max = Math.max(max, level);
    }
    return max;
  };

  return {
    push(samples) {
      for (let i = 0; i < samples.length; i++) {
        filling[filled++] = samples[i]! / 32768;
        if (filled === WINDOW_SAMPLES) {
          windowDone(filling);
          filling = new Float64Array(WINDOW_SAMPLES);
          filled = 0;
        }
      }
    },
    finish() {
      const scored = loud
        .map((at) => {
          const level = broadband.get(at)!;
          const early = (level / (SURROUNDINGS_FLOOR + loudest(at, EARLY))) ** CONTRAST_EXPONENT;
          const late = (level / (SURROUNDINGS_FLOOR + loudest(at, LATE))) ** CONTRAST_EXPONENT;
          return { at, score: level * early * late };
        })
        .filter((window) => window.score >= SCORE_MIN)
        .toSorted((a, b) => b.score - a.score);
      const claps: number[] = [];
      for (const { at } of scored) {
        if (claps.every((clap) => Math.abs(clap - at) > CLAP_SPACING_WINDOWS)) claps.push(at);
      }
      return claps.toSorted((a, b) => a - b).map((at) => at / WINDOWS_PER_SECOND);
    },
  };
}

/** An hour of sound decodes and scans in a few seconds; this allows for a slow disk. */
const CLAPS_DEADLINE_MS = 5 * 60_000;

/** The frames at which a clapperboard closes in a sound file, on that file's own clock. */
export async function clapsOf(soundPath: string): Promise<Frame[]> {
  const detector = clapDetector();
  await decodeSound(soundPath, SAMPLE_RATE, CLAPS_DEADLINE_MS, (samples) => detector.push(samples));
  return detector.finish().map(secondsToFrame);
}
