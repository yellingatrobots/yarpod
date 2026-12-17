// An output frame must survive a trip through the screen, at any magnification.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { bleepMarker, type Tone } from "../../src/ui/bleeps.ts";
import { fit, focusPass, frameAt, position, reveal, ticks, zoom } from "../../src/ui/zoom.ts";

const frames = 80000;
const whole = fit(frames);
const fraction = fc.integer({ min: 0, max: 10000 }).map((n) => n / 10000);

test.prop([fraction, fc.integer({ min: 1, max: 15 })])(
  "zooming about any pixel keeps its time still, even at maximum zoom",
  (anchor, times) => {
    let view = whole;
    for (let i = 0; i < times; i++) view = zoom(view, { frames, anchor, factor: 2 });
    expect(position(view, anchor * frames)).toBeCloseTo(anchor, 9);
    expect(view.span).toBeLessThan(frames);
    expect(view.span).toBeGreaterThanOrEqual(72);
    expect(view.left).toBeGreaterThanOrEqual(0);
    expect(view.left + view.span).toBeLessThanOrEqual(frames);
  },
);

test.prop([fraction, fraction])("scrub and draw use the same scale", (anchor, x) => {
  const view = zoom(whole, { frames, anchor, factor: 17 });
  const frame = frameAt(view, x);
  expect(frameAt(view, position(view, frame))).toBe(frame);
  expect(Math.abs(position(view, frame) - x)).toBeLessThanOrEqual(1 / view.span + 1e-10);
});

test.prop([fraction, fc.integer({ min: 1, max: 1200 })])(
  "every visible tick seeks to exactly its frame",
  (anchor, factor) => {
    const view = zoom(whole, { frames, anchor, factor });
    const marks = ticks(view, 1000);
    expect(marks.some((tick) => tick.major)).toBe(true);
    for (const tick of marks) {
      expect(tick.x).toBeGreaterThanOrEqual(0);
      expect(tick.x).toBeLessThan(1);
      expect(frameAt(view, tick.x)).toBe(tick.frame);
    }
  },
);
it("places a tick at every frame at maximum zoom", () => {
  const marks = ticks({ left: 100.25, span: 72 }, 950);
  expect(marks.map((mark) => mark.frame)).toEqual(Array.from({ length: 72 }, (_, i) => 101 + i));
});
it("draws only the visible duration of each audible bleep", () => {
  const out = { start: 80, end: 100 };
  const tone: Tone = { host: "ian", term: "tone", source: out, out };
  expect(bleepMarker(tone, 0, 100, 50)).toContain("left:40%;--length:20cqw");
  expect(bleepMarker(tone, 0, 100, 90)).toContain("left:5%;--length:10cqw");
  expect(bleepMarker(tone, 0, 50, 45)).toContain("left:85%;--length:30cqw");
  expect(bleepMarker(tone, 0, 50, 100)).toBe("");
});

it("centers an audition with half a second either side unless it touches an end", () => {
  expect(focusPass({ start: 300, end: 396 }, frames)).toEqual({ left: 288, span: 120 });
  expect(focusPass({ start: 0, end: 2 }, frames)).toEqual({ left: 0, span: 72 });
  expect(focusPass({ start: frames - 96, end: frames }, frames)).toEqual({
    left: frames - 120,
    span: 120,
  });
});

it("clamps both ends when zooming out, and reveals an off-screen playhead", () => {
  const close = zoom(whole, { frames, anchor: 0, factor: 2000 });
  expect(close).toEqual({ left: 0, span: 72 });
  expect(zoom(close, { frames, anchor: 1, factor: 0.5 })).toEqual({ left: 0, span: 144 });
  const last = reveal(close, { frames, frame: frames - 1 });
  expect(last).toEqual({ left: frames - 72, span: 72 });
  expect(frameAt(last, 1)).toBe(frames - 1);
  expect(zoom(last, { frames, anchor: 0, factor: 0.5 })).toEqual({ left: frames - 144, span: 144 });
  expect(zoom(last, { frames, anchor: 0, factor: 0.0001 })).toEqual(whole);
  expect(reveal(last, { frames, frame: frames - 2 })).toEqual(last);
});
