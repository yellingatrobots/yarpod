/**
 * The mutes: stretches of the recording in which one host's microphone is not
 * heard. A mute moves nothing. The picture, the other host and every timing
 * are as they were without it.
 */
import { assert } from "./assert.ts";
import { intersect, type Range } from "./time.ts";
import type { Decision, Episode, HostId, MuteDecision, Sound } from "./types.ts";

const touches = (a: Range, b: Range): boolean => a.start <= b.end && b.start <= a.end;

/** When a host is muted, on the source clock: in order, no two that overlap or touch. */
export function mutedRanges(decisions: readonly Decision[], host: HostId): Range[] {
  const ranges: Range[] = [];
  const mutes = decisions.filter((decision) => decision.kind === "mute" && decision.host === host);
  for (const { range } of (mutes as MuteDecision[]).toSorted(
    (a, b) => a.range.start - b.range.start,
  )) {
    const last = ranges.at(-1);
    if (last !== undefined && range.start <= last.end) {
      ranges[ranges.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else ranges.push(range);
  }
  return ranges;
}

/**
 * A mute and the mutes of the same host that it overlaps or touches as one,
 * under its own id, and the ids of those that are part of it now.
 */
export function joinedMute(
  decisions: readonly Decision[],
  asked: MuteDecision,
): { readonly mute: MuteDecision; readonly gone: readonly string[] } {
  let { range } = asked;
  const gone: string[] = [];
  // In source order, and once more for those a later one made it reach back to.
  const others = decisions
    .filter((decision): decision is MuteDecision => decision.kind === "mute")
    .filter(({ id, host }) => id !== asked.id && host === asked.host);
  for (let left = others; ;) {
    const over = left.filter((other) => touches(other.range, range));
    if (over.length === 0) return { mute: { ...asked, range }, gone };
    for (const other of over) {
      gone.push(other.id);
      range = {
        start: Math.min(range.start, other.range.start),
        end: Math.max(range.end, other.range.end),
      };
    }
    left = left.filter((other) => !over.includes(other));
  }
}

/** A host's sound with the stretches of it that are muted, on the output clock. Another sound as it is. */
export function withMutes(
  episode: Episode,
  sound: Sound,
  muted: Readonly<Record<HostId, readonly Range[]>>,
): Sound {
  const { source, out } = sound;
  if (source.kind !== "host") return sound;
  const part = episode.parts.find(({ id }) => id === source.part);
  assert(part !== undefined, `a host's sound is of a part: ${source.part}`);
  const start = part.offset + source.start;
  const heard = { start, end: start + (out.end - out.start) };
  const silent = muted[source.host].flatMap((range) => {
    const both = intersect(range, heard);
    if (both === null) return [];
    return [{ start: out.start + both.start - start, end: out.start + both.end - start }];
  });
  return silent.length === 0 ? sound : { ...sound, silent };
}

/** The parts of a sound that are heard inside a window, in order: all of it but its silence. */
export function audibleRanges(sound: Sound, window: Range): Range[] {
  const within = intersect(sound.out, window);
  if (within === null) return [];
  const ranges: Range[] = [];
  let { start } = within;
  for (const silent of sound.silent ?? []) {
    if (silent.end <= start) continue;
    if (within.end <= silent.start) break;
    if (start < silent.start) ranges.push({ start, end: silent.start });
    start = silent.end;
  }
  if (start < within.end) ranges.push({ start, end: within.end });
  return ranges;
}
