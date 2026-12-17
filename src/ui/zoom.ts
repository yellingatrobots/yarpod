import { FRAME_RATE, type Frame, type Range } from "../core/time.ts";

// Only the screen can start between frames. All seeks still land on whole frames.
export interface Viewport {
  left: number;
  span: number;
}

export const fit = (frames: Frame): Viewport => ({ left: 0, span: frames });
export const position = (view: Viewport, frame: Frame) => (frame - view.left) / view.span;

export function frameAt({ left, span }: Viewport, fraction: number): Frame {
  return Math.min(
    Math.ceil(left + span) - 1,
    Math.max(0, Math.floor(left + fraction * span + 1e-8)),
  );
}

function bounded({ left, span }: Viewport, frames: Frame): Viewport {
  if (span >= frames) return fit(frames);
  return { left: Math.max(0, Math.min(left, frames - span)), span };
}

export function ticks(view: Viewport, width: number) {
  // Allow 100 px per timecode. Label fractions of a second, then seconds or minutes.
  const spacing = view.span / Math.max(2, width / 100);
  const seconds = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const intervals = [1, 2, 3, 4, 6, 8, 12, ...seconds.map((s) => s * FRAME_RATE)];
  const step = intervals.find((n) => n >= spacing) ?? Math.ceil(spacing / FRAME_RATE) * FRAME_RATE;
  const minor = step < FRAME_RATE || view.span <= 5 * FRAME_RATE ? 1 : step / 6;
  const first = Math.ceil(view.left / minor) * minor;
  const marks = [];
  for (let frame = first; frame < view.left + view.span; frame += minor)
    marks.push({ frame, major: frame % step === 0, x: position(view, frame) });
  return marks;
}

export function focusPass({ start, end }: Range, frames: Frame) {
  const span = Math.max(3 * FRAME_RATE, end - start + FRAME_RATE);
  return bounded({ left: (start + end - span) / 2, span }, frames);
}

export function zoom(view: Viewport, options: { frames: Frame; anchor: number; factor: number }) {
  const span = Math.max(3 * FRAME_RATE, Math.round(view.span / options.factor));
  const left = view.left + (view.span - span) * options.anchor;
  return bounded({ left, span }, options.frames);
}

export function reveal(view: Viewport, { frame, frames }: { frame: Frame; frames: Frame }) {
  if (view.left + view.span <= frames && frame >= view.left && frame < view.left + view.span)
    return view;
  return bounded({ left: frame - view.span / 2, span: view.span }, frames);
}
