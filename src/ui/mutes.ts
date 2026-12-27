// Muting a host: a drag on his sound, or the marked range. It is one edit, and moves nothing.
import { joinedMute } from "../core/mute.ts";
import { intersect, type Range } from "../core/time.ts";
import type { Decision, HostId, MuteDecision } from "../core/types.ts";
import type { Op, State } from "./timeline.ts";

/** Each stretch of a host's own sound that is on screen, on both clocks. */
function sounds(state: State, host: HostId) {
  return state.timeline.sounds.flatMap(({ source, out }) => {
    if (source.kind !== "host" || source.host !== host) return [];
    const part = state.episode.parts.find((p) => p.id === source.part);
    if (!part) throw Error(`Unknown part: ${source.part}`);
    return [{ out, start: part.offset + source.start }];
  });
}

/** What a host is heard with in a stretch of the show. At a cut that is more than one stretch of the recording. */
export function heardIn(state: State, host: HostId, span: Range): Range[] {
  return sounds(state, host).flatMap(({ out, start }) => {
    const both = intersect(out, span);
    if (!both) return [];
    return [{ start: start + both.start - out.start, end: start + both.end - out.start }];
  });
}

/** Where a host's mutes are in the show. One that is in a cut is nowhere; one across a cut can be twice. */
export function mutedBands(state: State, host: HostId) {
  const heard = sounds(state, host);
  return state.decisions.flatMap((d) => {
    if (d.kind !== "mute" || d.host !== host) return [];
    return heard.flatMap(({ out, start }) => {
      const both = intersect(d.range, { start, end: start + out.end - out.start });
      if (!both) return [];
      const at = out.start - start;
      return [{ id: d.id, out: { start: both.start + at, end: both.end + at } }];
    });
  });
}

/** The ops that mute a host in these ranges of the recording. A mute that meets another becomes one with it. */
export function muteOps(
  decisions: readonly Decision[],
  host: HostId,
  ranges: readonly Range[],
  newId: () => string,
): Op[] {
  const ops: Op[] = [];
  let now = decisions;
  for (const range of ranges) {
    const asked: MuteDecision = {
      id: newId(),
      kind: "mute",
      origin: "user",
      reason: "",
      host,
      range,
    };
    const { mute, gone } = joinedMute(now, asked);
    const step: Op[] = [
      ...gone.map((id): Op => ({ op: "remove", id })),
      { op: "put", decision: mute },
    ];
    now = [...now.filter(({ id }) => !gone.includes(id)), mute];
    ops.push(...step);
  }
  return ops;
}
