/**
 * Which of a host's two recordings came first, from the sound alone.
 *
 * The first lies at the start of the other host's recording and the second at
 * its end. Hosts mostly take turns, so in the right order they talk at the
 * same time less often than two unrelated recordings would. The measure is
 * how often they do, over how often chance would have it: about 0.7 in the
 * right order and 1 in the wrong one. Of 4800 splits made at random in the
 * recordings of episodes 29 to 31, none came out in the wrong order, and
 * fewer than 1 in 200 of any size were within `MARGIN_MIN`.
 */
import { assert } from "../core/assert.ts";
import { decodeSound } from "./run.ts";

const SAMPLES_PER_SECOND = 12_000;
/** 20 ms. */
const WINDOW_SAMPLES = 240;
/** A host is talking for this many windows on both sides of a loud one: 100 ms. */
const REACH_WINDOWS = 5;
const MARGIN_MIN = 0.1;
const FULL_SCALE_SQUARED = 32_768 ** 2;
/** Below any real sound; keeps the logarithm of silence finite. */
const POWER_FLOOR = 1e-9;
const DECODE_DEADLINE_MS = 10 * 60_000;

/** For each window, 1 when the host talks: louder than halfway from his quiet to his loud, in dB. */
export function talkingOf(levels: Float32Array): Uint8Array {
  const talking = new Uint8Array(levels.length);
  if (levels.length === 0) return talking;
  const sorted = levels.toSorted();
  const quiet = sorted[Math.floor(sorted.length * 0.1)]!;
  const loud = sorted[Math.floor(sorted.length * 0.95)]!;
  const threshold = (quiet + loud) / 2;
  for (const [index, level] of levels.entries()) {
    if (level > threshold) {
      talking.fill(1, Math.max(0, index - REACH_WINDOWS), index + REACH_WINDOWS + 1);
    }
  }
  return talking;
}

/** How often both talk with the pieces placed this way, over how often chance would have it. */
function togetherOf(first: Uint8Array, second: Uint8Array, other: Uint8Array): number {
  let together = 0;
  let expected = 0;
  for (const [piece, at] of [
    [first, 0],
    [second, other.length - second.length],
  ] as const) {
    let own = 0;
    let others = 0;
    for (const [index, talks] of piece.entries()) {
      const answer = other[at + index]!;
      own += talks;
      others += answer;
      together += talks & answer;
    }
    expected += piece.length === 0 ? 0 : (own * others) / piece.length;
  }
  return expected === 0 ? 1 : together / expected;
}

/** The index of the piece that came first, or null when the sound does not say clearly. */
export function firstOf(
  pieces: readonly [Uint8Array, Uint8Array],
  other: Uint8Array,
): 0 | 1 | null {
  const [a, b] = pieces;
  assert(a.length <= other.length && b.length <= other.length, "each piece fits the other host's");
  const margin = togetherOf(b, a, other) - togetherOf(a, b, other);
  if (Math.abs(margin) < MARGIN_MIN) return null;
  return margin > 0 ? 0 : 1;
}

/** The level of each 20 ms of a file's sound, in dB. */
export async function levelsOf(path: string): Promise<Float32Array> {
  const levels: number[] = [];
  let sum = 0;
  let count = 0;
  await decodeSound(path, SAMPLES_PER_SECOND, DECODE_DEADLINE_MS, (samples) => {
    for (const sample of samples) {
      sum += sample * sample;
      count += 1;
      if (count < WINDOW_SAMPLES) continue;
      levels.push(10 * Math.log10(sum / count / FULL_SCALE_SQUARED + POWER_FLOOR));
      sum = 0;
      count = 0;
    }
  });
  return Float32Array.from(levels);
}
