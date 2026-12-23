/**
 * Between the two clocks: a moment of the recording and where it falls in the
 * finished show. Read off the timeline's shots, so it agrees with the picture.
 */
import { assert } from "./assert.ts";
import { isFrame, lengthOf } from "./time.ts";
import type { Frame } from "./time.ts";
import type { Episode, Part, ShotSource, Timeline } from "./types.ts";

/** The part a source frame belongs to, and the frame within it. */
export function partAt(episode: Episode, source: Frame): { part: Part; frame: Frame } {
  assert(isFrame(source), `not a frame: ${source}`);
  assert(source < episode.frames, `frame ${source} is past the end of the recording`);
  const part = episode.parts.find(
    (candidate) => candidate.offset <= source && source < candidate.offset + candidate.frames,
  );
  assert(part !== undefined, `the parts cover the source clock at ${source}`);
  return { part, frame: source - part.offset };
}

function partById(episode: Episode, id: string): Part {
  const part = episode.parts.find((candidate) => candidate.id === id);
  assert(part !== undefined, `the timeline names part "${id}", which the episode does not have`);
  return part;
}

/** The first frame of its part that a shot of the hosts is at, whatever its picture is from. */
export function playedStart(source: Extract<ShotSource, { kind: "hosts" }>): Frame {
  return source.plays ?? source.start;
}

/** Where a moment of the recording falls in the finished show; null when it is not in it. */
export function sourceToOut(episode: Episode, timeline: Timeline, source: Frame): Frame | null {
  assert(isFrame(source), `not a frame: ${source}`);
  for (const shot of timeline.shots) {
    if (shot.source.kind !== "hosts") continue;
    const start = partById(episode, shot.source.part).offset + playedStart(shot.source);
    if (start <= source && source < start + lengthOf(shot.out)) {
      return shot.out.start + (source - start);
    }
  }
  return null;
}

/** The moment of the recording an output frame shows; null for clips and black. */
export function outToSource(episode: Episode, timeline: Timeline, out: Frame): Frame | null {
  assert(isFrame(out), `not a frame: ${out}`);
  assert(out < timeline.frames, `frame ${out} is past the end of the show`);
  const shot = timeline.shots.find((candidate) => out < candidate.out.end);
  assert(shot !== undefined, `the shots cover the output clock at ${out}`);
  assert(shot.out.start <= out, `the shots are in order at ${out}`);
  if (shot.source.kind !== "hosts") return null;
  return (
    partById(episode, shot.source.part).offset + playedStart(shot.source) + (out - shot.out.start)
  );
}
