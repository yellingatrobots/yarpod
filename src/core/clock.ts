/** Where in the recording a shot of the hosts is. */
import { lengthOf, type Frame } from "./time.ts";
import type { Part, Shot, ShotSource, Timeline } from "./types.ts";

/** The first frame of its part that a shot of the hosts is at, whatever its picture is from. */
export function playedStart(source: Extract<ShotSource, { kind: "hosts" }>): Frame {
  return source.plays ?? source.start;
}

type PartStarts = readonly Pick<Part, "id" | "offset">[];

/** The frame of the recording a shot starts at; null for one that is not of the hosts. */
export function shotStart(parts: PartStarts, { source }: Shot): Frame | null {
  if (source.kind !== "hosts") return null;
  const part = parts.find(({ id }) => id === source.part);
  if (part === undefined) throw new Error(`Unknown part: ${source.part}`);
  return part.offset + playedStart(source);
}

/** A frame inside a cut belongs at its join. Cold opens need not precede the show in the recording. */
export function outAtOrAfter(parts: PartStarts, timeline: Timeline, source: Frame): Frame {
  let nearest = Infinity;
  let next: number | undefined;
  for (const shot of timeline.shots) {
    const start = shotStart(parts, shot);
    if (start === null) continue;
    if (start <= source && source < start + lengthOf(shot.out))
      return shot.out.start + source - start;
    if (source < start && start < nearest) {
      nearest = start;
      next = shot.out.start;
    }
  }
  const last = timeline.shots.findLast((shot) => shot.source.kind === "hosts");
  return next ?? Math.min(last?.out.end ?? 0, timeline.frames - 1);
}
