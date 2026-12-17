// Goal: a clap is a loud broadband burst that stands out from what surrounds it, and nothing else is.
// Method: synthetic sound, since the real recordings are checked in media.test.ts.
import { describe, expect, it } from "vitest";
import { clapDetector } from "../../src/ingest/claps.ts";

const RATE = 48_000;

/** Repeatable noise, full scale 1. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

/** `seconds` of sound from a function of the sample number, in chunks of an awkward size. */
function clapsIn(seconds: number, sampleAt: (sample: number) => number): number[] {
  const detector = clapDetector();
  const total = seconds * RATE;
  const chunk = 1001;
  for (let from = 0; from < total; from += chunk) {
    const samples = new Int16Array(Math.min(chunk, total - from));
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.max(-32768, Math.min(32767, Math.round(sampleAt(from + i) * 32767)));
    }
    detector.push(samples);
  }
  return detector.finish();
}

/** A burst at `at` seconds that dies away in about 20 ms, over a quiet hiss. */
function burst(at: number, level: number, next: () => number): (sample: number) => number {
  return (sample) => {
    const since = sample / RATE - at;
    const hiss = 0.001 * next();
    return since < 0 ? hiss : hiss + level * Math.exp(-since / 0.004) * next();
  };
}

describe("clapDetector", () => {
  it("finds a burst in quiet, to the window", () => {
    expect(clapsIn(4, burst(1.5, 1, noise(1)))).toEqual([1.5]);
  });

  it("finds each of two bursts once", () => {
    const next = noise(2);
    const first = burst(0.5, 1, next);
    const second = burst(3, 1, next);
    expect(clapsIn(4, (sample) => first(sample) + second(sample))).toEqual([0.5, 3]);
  });

  it("finds a burst in the first and in the last window", () => {
    expect(clapsIn(1, burst(0, 1, noise(3)))).toEqual([0]);
    expect(clapsIn(1, burst(0.995, 1, noise(4)))).toEqual([0.995]);
  });

  it("hears nothing in silence, hiss, or a faint burst", () => {
    expect(clapsIn(2, () => 0)).toEqual([]);
    const next = noise(5);
    expect(clapsIn(2, () => 0.001 * next())).toEqual([]);
    expect(clapsIn(2, burst(1, 0.05, noise(6)))).toEqual([]);
  });

  it("does not take loud sound that carries on for a clap", () => {
    const next = noise(7);
    expect(clapsIn(3, (sample) => (sample >= RATE && sample < 2 * RATE ? next() : 0))).toEqual([]);
  });

  it("does not take a loud low tone for a clap: it is not broadband", () => {
    const tone = (sample: number) => {
      const since = sample / RATE - 1;
      return since < 0 ? 0 : Math.exp(-since / 0.004) * Math.sin(2 * Math.PI * 300 * since);
    };
    expect(clapsIn(2, tone)).toEqual([]);
  });
});
