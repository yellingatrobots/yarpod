import { intersect, lengthOf, timecode, type Range } from "../core/time.ts";
import type { HostId } from "../core/types.ts";
import { shotStart, type State } from "./timeline.ts";
import { esc, hostName } from "./view.ts";

export interface Tone {
  host: HostId;
  term: string;
  source: Range;
  out: Range | null;
}

function audible(state: State, source: Range) {
  for (const shot of state.timeline.shots) {
    const start = shotStart(state, shot);
    if (start === null) continue;
    const match = intersect(source, { start, end: start + lengthOf(shot.out) });
    if (match)
      return {
        start: shot.out.start + match.start - start,
        end: shot.out.start + match.end - start,
      };
  }
  return null;
}
/** The bleeps the state carries, in the order they are heard, each with where it plays in the show. */
export function tones(state: State): Tone[] {
  return state.episode.parts
    .flatMap((part) => part.bleeps)
    .map(({ host, term, range }) => ({ host, term, source: range, out: audible(state, range) }))
    .sort((a, b) => a.source.start - b.source.start);
}

export function bleepMarker(tone: Tone, index: number, frames?: number, left = 0) {
  const { out, host, term, source } = tone;
  const title = `${hostName[host]} · ${term} · ${timecode(source.start)} source · ${out ? "Play bleep" : "Not in show"}`;
  let position = "";
  if (frames) {
    if (!out) return "";
    const start = Math.max(left, out.start);
    const end = Math.min(left + frames, out.end);
    if (start >= end) return "";
    const center = (start + end) / 2 - left;
    position = `style="left:${(center * 100) / frames}%;--length:${((end - start) * 100) / frames}cqw"`;
  }
  return `<button class="bleep ${host}" data-act="bleep" data-id="${index}" title="${esc(title)}" aria-label="${esc(title)}" ${position} ${out ? "" : "disabled"}>${frames ? "" : "♪"}</button>`;
}
