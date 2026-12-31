import type { Chapter, Decision, Episode, Turn } from "../../src/core/types.ts";
import { episodeViewOf } from "../../src/server/api.ts";
import type { Range } from "../../src/core/time.ts";
import type { Row } from "../../src/ui/notes.ts";
import type { Tone } from "../../src/ui/bleeps.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { Viewport } from "../../src/ui/zoom.ts";
import { instance } from "./ui-wasm.ts";
export { chunkKey, reposition, ordered } from "./ui-framing.ts";
export { audition, audioFrame } from "./ui-trim.ts";

const pure = instance();
const read = <T>(cmd: object) => pure.probe<T>({ Screen: { cmd } });
export const sourceAt = (state: State, out: number) => read({ Source: { state, out } });
export const heardIn = (state: State, host: string, span: Range) =>
  read({ HeardIn: { state, host, span } });
export const mutedBands = (state: State, host: string) => read({ Bands: { state, host } });
export const muteOps = (
  decisions: Decision[],
  host: string,
  ranges: Range[],
  newId: () => string,
) => read({ Mute: { decisions, host, ranges, ids: ranges.map(() => newId()) } });
export const nameOf = (d: Decision) => read({ Name: { 0: d } });
export function upcoming(state: State, out: number) {
  const { next, seconds } = read<{ next?: string; seconds?: number }>({ Next: { state, out } });
  return { next: state.decisions.find((d) => d.id === next), seconds: seconds ?? Infinity };
}
export const styleLine = (style: object) => read({ Style: { 0: style } });
export const varietyLike = (style: object) => read({ Like: { 0: style } });
export const varietySummary = (variety: object) => read({ Variety: { 0: variety } });
export const outAtOrAfter = (state: State, source: number) => read({ Output: { state, source } });
export const coverFor = (turns: Turn[], start: number) => read({ Cover: { turns, start } });
export const fit = (frames: number) => read({ Fit: { 0: frames } });
export const zoom = (v: Viewport, options: object) => read({ Zoom: { v, ...options } });
export const reveal = (v: Viewport, options: object) => read({ Reveal: { v, ...options } });
export const position = (v: Viewport, n: number) => read({ Position: { v, n } });
export const frameAt = (v: Viewport, x: number) => read({ FrameAt: { v, x } });
export const ticks = (v: Viewport, width: number) => read({ Ticks: { v, width } });
export const focusPass = (r: Range, frames: number) => read({ Focus: { r, frames } });
export const tones = (state: State) => read({ Tones: { 0: state } });
export const bleepMarker = (
  { host, term, source, out }: Tone,
  index: number,
  span?: number,
  left = 0,
) =>
  read({
    Marker: { bleep: { host, term, range: source }, out, index, bar: span ? { left, span } : null },
  });
export const listed = (ds: Decision[]) => read<number[]>({ Listed: { 0: ds } }).map((i) => ds[i]);
export function changes(before: Decision[], after: Decision[]) {
  const c = read<{
    added: number[];
    removed: number[];
    moved: { before: number; after: number }[];
    updated: number[];
  }>({ Changes: { before, after } });
  return {
    added: c.added.map((i) => after[i]),
    removed: c.removed.map((i) => before[i]),
    moved: c.moved.map((m) => ({ before: before[m.before], after: after[m.after] })),
    updated: c.updated.map((i) => after[i]),
  };
}
export const runningTime = (current: Decision[], proposal: object) =>
  read({ Length: { current, proposal } });
// notes.test.ts passes a full Episode in place of its HTTP projection.
function noteState(state: Omit<State, "episode"> & { episode: Episode }) {
  return { ...state, episode: episodeViewOf(state.episode) };
}
export const rowsOf = (state: Parameters<typeof noteState>[0]) =>
  read({ Rows: { 0: noteState(state) } });
export const rowMarkup = (row: Row, disabled: boolean) => read({ Row: { row, disabled } });
export const placeIn = (chapters: Chapter[], about: Chapter, index: number) =>
  read({ Place: { chapters, about, index } });
export const notesNow = (state: Parameters<typeof noteState>[0]) =>
  read({ Notes: { 0: noteState(state) } });
export function notesWith(decisions: Decision[], change: { summary?: string; heard?: string }) {
  const edit =
    change.summary !== undefined
      ? { Summary: { 0: change.summary } }
      : { Fit: { 0: change.heard } };
  return read({ Change: { decisions, edit } });
}
