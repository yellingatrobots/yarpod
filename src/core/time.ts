import { assert } from "./assert.ts";

/**
 * One picture frame. Every position and length in yarpod is a whole number of
 * frames at FRAME_RATE; nothing is stored in seconds except what a recogniser
 * reports (word times).
 */
export type Frame = number;

export const FRAME_RATE = 24;
export const SAMPLE_RATE = 48_000;
/** Whole, so a cut on a frame boundary is also exact in samples. */
export const SAMPLES_PER_FRAME = SAMPLE_RATE / FRAME_RATE;

/** Half-open: `start` is in, `end` is out. */
export interface Range {
  readonly start: Frame;
  readonly end: Frame;
}

export function isFrame(value: unknown): value is Frame {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function range(start: Frame, end: Frame): Range {
  assert(isFrame(start), `range start is not a frame: ${start}`);
  assert(isFrame(end), `range end is not a frame: ${end}`);
  assert(start <= end, `range ends before it starts: ${start}..${end}`);
  return { start, end };
}

export function lengthOf(r: Range): Frame {
  return r.end - r.start;
}

export function isEmpty(r: Range): boolean {
  return r.end === r.start;
}

export function contains(r: Range, frame: Frame): boolean {
  return frame >= r.start && frame < r.end;
}

/** True when the two share at least one frame; an empty range shares none. */
export function overlaps(a: Range, b: Range): boolean {
  return Math.max(a.start, b.start) < Math.min(a.end, b.end);
}

/** The part of `a` inside `b`, or null when they do not overlap. */
export function intersect(a: Range, b: Range): Range | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return start < end ? { start, end } : null;
}

/** The nearest frame to a time in seconds. */
export function secondsToFrame(seconds: number): Frame {
  assert(Number.isFinite(seconds) && seconds >= 0, `not a time: ${seconds}`);
  return Math.round(seconds * FRAME_RATE);
}

export function frameToSeconds(frame: Frame): number {
  return frame / FRAME_RATE;
}

/** `MM:SS:FF`, minutes unbounded, as an editor reads it. */
export function timecode(frame: Frame): string {
  assert(isFrame(frame), `not a frame: ${frame}`);
  const frames = frame % FRAME_RATE;
  const secondsTotal = (frame - frames) / FRAME_RATE;
  const seconds = secondsTotal % 60;
  const minutes = (secondsTotal - seconds) / 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(minutes)}:${two(seconds)}:${two(frames)}`;
}
