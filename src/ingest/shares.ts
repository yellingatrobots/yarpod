/** Where a screen share shows something: everything `ffmpeg`'s `blackdetect` does not call black. */
import type { Media } from "../core/types.ts";
import { secondsToFrame, type Frame, type Range } from "../core/time.ts";
import { run } from "./run.ts";

/** The settings the shares were measured with in docs/research/05. */
const BLACK_FILTER = "blackdetect=d=0.1:pix_th=0.03";
/**
 * The first real frame of a file that starts black can change a property of
 * the picture. ffmpeg then builds its filters again: blackdetect ends the
 * black at its last frame and not at the frame after it, and a graph that
 * joins two files fails. An option of the input it stands before.
 */
export const NO_GRAPH_REBUILD = ["-reinit_filter", "0"];
/** A 17-minute share takes about half a minute; the longest seen so far runs an hour. */
const SHARE_DEADLINE_MS = 15 * 60_000;

/** The ranges of `[0, frames)` outside the black stretches `blackdetect` logged. */
export function activeRangesOf(blackdetectLog: string, frames: Frame): Range[] {
  const black: Range[] = [];
  for (const match of blackdetectLog.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)) {
    const start = Math.min(secondsToFrame(Number(match[1])), frames);
    // Black that lasts to the end of the file is reported to end at its last frame, not after it.
    const reported = secondsToFrame(Number(match[2]));
    const end = reported >= frames - 1 ? frames : reported;
    if (end > start) black.push({ start, end });
  }
  black.sort((a, b) => a.start - b.start);
  const active: Range[] = [];
  let at = 0;
  for (const stretch of black) {
    if (stretch.start > at) active.push({ start: at, end: stretch.start });
    at = Math.max(at, stretch.end);
  }
  if (frames > at) active.push({ start: at, end: frames });
  return active;
}

export async function activeRangesOfShare(media: Media): Promise<Range[]> {
  const { stderr } = await run(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-nostdin", ...NO_GRAPH_REBUILD, "-i", media.path].concat([
      "-map",
      "0:v:0",
      "-vf",
      BLACK_FILTER,
      "-an",
      "-f",
      "null",
      "-",
    ]),
    { deadlineMs: SHARE_DEADLINE_MS },
  );
  return activeRangesOf(stderr, media.frames);
}
