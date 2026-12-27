import type { Undo } from "../core/editor.ts";
import { playedStart } from "../core/clock.ts";
import { audibleRanges } from "../core/mute.ts";
import { CHUNK_FRAMES, COVER_LEG_FRAMES_DEFAULT } from "../core/rules.ts";
import { contains, intersect, lengthOf, overlaps, type Frame, type Range } from "../core/time.ts";
import type {
  ChunkRequest,
  Cover,
  Decision,
  HostId,
  Part,
  Shot,
  Sound,
  Timeline,
  Turn,
} from "../core/types.ts";

// The HTTP view deliberately omits takes. Word times come from /api/turns.
export interface State {
  revision: number;
  episode: {
    number: number;
    frames: Frame;
    parts: (Omit<Part, "takes" | "shares"> & {
      shares: (Pick<Part["shares"][number], "id" | "active"> & { width: number; height: number })[];
      /** Source clock. */
      bleeps: { host: HostId; range: Range; term: string }[];
    })[];
  };
  decisions: Decision[];
  timeline: Timeline;
  /** What Undo puts in each prompt. */
  undo: Undo;
  /** What the next Undo and Redo are about. Not there while an older server still runs. */
  history?: { undo: string | null; redo: string | null };
}
export type Op = { op: "put"; decision: Decision } | { op: "remove"; id: string };
export type Track = ChunkRequest["kind"];

export function shotAt(timeline: Timeline, out: Frame) {
  return timeline.shots.find((shot) => contains(shot.out, out));
}

export function shotStart(state: State, shot: Shot): Frame | null {
  const source = shot.source;
  if (source.kind !== "hosts") return null;
  const part = state.episode.parts.find((p) => p.id === source.part);
  if (!part) throw Error(`Unknown part: ${source.part}`);
  return part.offset + playedStart(source);
}

export function sourceAt(state: State, out: Frame): Frame | null {
  const shot = shotAt(state.timeline, out);
  if (!shot) return null;
  const start = shotStart(state, shot);
  return start === null ? null : start + out - shot.out.start;
}

/** A frame inside a cut belongs at its join. Cold opens need not precede the show in the recording. */
export function outAtOrAfter(state: State, source: Frame): Frame {
  let nearest = Infinity;
  let next: number | undefined;
  for (const shot of state.timeline.shots) {
    const start = shotStart(state, shot);
    if (start === null) continue;
    if (start <= source && source < start + lengthOf(shot.out))
      return shot.out.start + source - start;
    if (source < start && start < nearest) {
      nearest = start;
      next = shot.out.start;
    }
  }
  const last = state.timeline.shots.findLast((s) => s.source.kind === "hosts");
  return next ?? Math.min(last?.out.end ?? 0, state.timeline.frames - 1);
}

/** The opening credits, whichever play. */
export function openingOf({ timeline }: Pick<State, "timeline">): Shot | undefined {
  const sound = timeline.sounds.find(({ role }) => role === "opening");
  return sound && shotAt(timeline, sound.out.start);
}

/** Keep the same source frame, or the same place in an insert as its marker moves. */
export function reposition(before: State, after: State, out: Frame): Frame {
  const source = sourceAt(before, out);
  if (source !== null) return outAtOrAfter(after, source);
  const old = shotAt(before.timeline, out);
  if (!old) throw Error(`No shot at output frame ${out}`);
  // Other credits are another clip in the same place.
  const opening = old === openingOf(before) ? openingOf(after) : undefined;
  if (opening) return Math.min(opening.out.end - 1, opening.out.start + out - old.out.start);
  const match = after.timeline.shots.find(
    (s) =>
      s.decision === old.decision &&
      s.source.kind === old.source.kind &&
      (s.source.kind !== "clip" ||
        (old.source.kind === "clip" && s.source.media.path === old.source.media.path)),
  );
  if (match) return Math.min(match.out.end - 1, match.out.start + out - old.out.start);
  const next = before.timeline.shots.find(
    (s) => s.out.start >= old.out.end && s.source.kind === "hosts",
  );
  if (next) return outAtOrAfter(after, shotStart(before, next)!);
  return (
    after.timeline.markers.find((m) => m.decision === old.decision)?.out ??
    after.timeline.frames - 1
  );
}

export function coverFor(turns: readonly Turn[], start: Frame): Cover {
  const frames = COVER_LEG_FRAMES_DEFAULT;
  const words = { josh: 0, ian: 0 };
  for (const turn of turns) {
    if (turn.range.start >= start || turn.range.end <= start - frames) continue;
    for (const word of turn.words)
      if (word.range.start >= start - frames && word.range.start < start) words[turn.host]++;
  }
  const host: HostId = words.ian > words.josh ? "ian" : "josh";
  return { before: { host, frames }, after: { host: host === "ian" ? "josh" : "ian", frames } };
}

export function chunkRange(timeline: Timeline, n: number): Range {
  const start = n * CHUNK_FRAMES;
  return { start, end: Math.min(start + CHUNK_FRAMES, timeline.frames) };
}

/** What is read for a stretch of a shot or a sound; a sign's text only where it shows. */
function sourceIn({ source, out: whole }: Shot | Sound, out: Range) {
  if (source.kind === "black") return source;
  const start = source.start + out.start - whole.start;
  if (source.kind !== "clip" || source.sign === undefined) return { ...source, start };
  const { sign, ...clip } = source;
  const isSeen = overlaps({ start, end: start + lengthOf(out) }, sign.range);
  return { ...clip, start, ...(isSeen ? { sign } : {}) };
}

/** Compare only what is rendered inside the chunk, not the ids or the surrounding shot bounds. */
export function chunkKey(timeline: Timeline, track: Track, n: number): string {
  const window = chunkRange(timeline, n);
  const spans = [];
  for (const item of track === "video" ? timeline.shots : timeline.sounds) {
    const out = intersect(item.out, window);
    if (!out) continue;
    const source = sourceIn(item, out);
    const heard = "gainDb" in item ? [item.gainDb, audibleRanges(item, window)] : null;
    spans.push([out, source, heard]);
  }
  return JSON.stringify([window, spans]);
}
