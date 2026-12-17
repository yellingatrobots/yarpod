// Goal: the time helpers keep every position a whole frame and every range half-open.
// Method: known cases for the formatting, properties for the arithmetic.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  FRAME_RATE,
  SAMPLES_PER_FRAME,
  contains,
  frameToSeconds,
  intersect,
  lengthOf,
  overlaps,
  range,
  secondsToFrame,
  timecode,
} from "../../src/core/time.ts";

const frame = fc.integer({ min: 0, max: 24 * 60 * 60 * 4 });
const aRange = fc.tuple(frame, frame).map(([a, b]) => range(Math.min(a, b), Math.max(a, b)));

describe("time", () => {
  it("has a whole number of samples per frame", () => {
    expect(Number.isInteger(SAMPLES_PER_FRAME)).toBe(true);
    expect(SAMPLES_PER_FRAME).toBe(2000);
  });

  it("writes a timecode an editor can read", () => {
    expect(timecode(0)).toBe("00:00:00");
    expect(timecode(417)).toBe("00:17:09");
    expect(timecode(24 * 60 * 61 + 5)).toBe("61:00:05");
  });

  it("refuses a range that ends before it starts, and a fractional frame", () => {
    expect(() => range(5, 4)).toThrow();
    expect(() => range(0.5, 4)).toThrow();
  });

  test.prop([frame])("a frame survives the trip through seconds", (f) => {
    expect(secondsToFrame(frameToSeconds(f))).toBe(f);
  });

  test.prop([frame])("a timecode names its frame", (f) => {
    const [minutes, seconds, frames] = timecode(f).split(":").map(Number);
    expect((minutes! * 60 + seconds!) * FRAME_RATE + frames!).toBe(f);
  });

  test.prop([aRange, aRange])("two ranges overlap exactly when they share a frame", (a, b) => {
    const shared = intersect(a, b);
    expect(overlaps(a, b)).toBe(shared !== null);
    if (shared !== null) {
      expect(lengthOf(shared)).toBeGreaterThan(0);
      expect(contains(a, shared.start) && contains(b, shared.start)).toBe(true);
      expect(contains(a, shared.end - 1) && contains(b, shared.end - 1)).toBe(true);
    }
  });

  test.prop([aRange])("a range does not contain its end", (r) => {
    expect(contains(r, r.end)).toBe(false);
    if (lengthOf(r) > 0) expect(contains(r, r.start)).toBe(true);
  });
});
