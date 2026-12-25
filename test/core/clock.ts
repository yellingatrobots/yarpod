/**
 * The tests' own measure between the two clocks, read off a timeline's shots:
 * a moment of the recording, and where it falls in the finished show.
 */
import { playedStart } from "../../src/core/clock.ts";
import { assert } from "../../src/core/assert.ts";
import { isFrame, lengthOf, type Frame } from "../../src/core/time.ts";
import type { Episode, Part, Timeline } from "../../src/core/types.ts";

function partById(episode: Episode, id: string): Part {
  const part = episode.parts.find((candidate) => candidate.id === id);
  assert(part !== undefined, `the timeline names part "${id}", which the episode does not have`);
  return part;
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
