/** Where in the recording a shot of the hosts is. */
import type { Frame } from "./time.ts";
import type { ShotSource } from "./types.ts";

/** The first frame of its part that a shot of the hosts is at, whatever its picture is from. */
export function playedStart(source: Extract<ShotSource, { kind: "hosts" }>): Frame {
  return source.plays ?? source.start;
}
