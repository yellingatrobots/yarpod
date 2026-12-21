/**
 * The loudness of the sound files the timeline plays, for the lanes that draw
 * them. A file is measured once and kept until it changes on disk; a second
 * request for a file being measured joins the first; files are measured one
 * after another, so a page that asks for every lane at once starts one
 * ffmpeg, not one a lane. The files that wait have a bound, and a request
 * past it is a 503.
 */
import { stat } from "node:fs/promises";
import type { Timeline } from "../core/types.ts";
import type { FilePeaks } from "../ingest/index.ts";
import { RequestError } from "./ops.ts";

/** The show's own sounds and a voice-over a segment; this many is several episodes' worth. */
export const FILE_PEAKS_KEPT_MAX = 64;

/**
 * How many files may wait to be measured, the one being measured among them.
 * A page asks for an episode's files at once: its opening, closing and music
 * and a voice-over a slot, a dozen or two. Past this something asks in a loop.
 */
export const FILE_PEAKS_WAITING_MAX = 32;

/** What a file was when it was measured. Another size or time written is another file. */
interface Stamp {
  readonly size: number;
  readonly mtimeMs: number;
}

interface Kept {
  readonly stamp: Stamp;
  /** Not kept once it has failed: the next request measures again. */
  readonly peaks: Promise<FilePeaks>;
}

/** Whether a sound of the timeline, other than the hosts', plays this file. */
export function playsFile(timeline: Timeline, path: string): boolean {
  return timeline.sounds.some(
    (sound) =>
      sound.role !== "host" && sound.source.kind === "file" && sound.source.media.path === path,
  );
}

async function stampOf(path: string): Promise<Stamp> {
  try {
    const { size, mtimeMs } = await stat(path);
    return { size, mtimeMs };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new RequestError(404, `${path} is on the timeline, but the file is not there`);
    }
    throw error;
  }
}

export interface FilePeaksOf {
  /** The peaks of a file the timeline plays: 404 for any other path. */
  of(timeline: Timeline, path: string): Promise<FilePeaks>;
}

export function createFilePeaks(measure: (path: string) => Promise<FilePeaks>): FilePeaksOf {
  /** By path, the one last asked for last. */
  const kept = new Map<string, Kept>();
  /** Measurements wait for each other. */
  let last: Promise<unknown> = Promise.resolve();
  /** How many have not ended: the one being measured and those behind it. */
  let waiting = 0;

  return {
    async of(timeline, path) {
      if (!playsFile(timeline, path)) {
        throw new RequestError(
          404,
          `no sound of the timeline, other than the hosts', plays ${JSON.stringify(path)}`,
        );
      }
      const stamp = await stampOf(path);
      const known = kept.get(path);
      if (
        known !== undefined &&
        known.stamp.size === stamp.size &&
        known.stamp.mtimeMs === stamp.mtimeMs
      ) {
        kept.delete(path);
        kept.set(path, known);
        return known.peaks;
      }
      if (waiting >= FILE_PEAKS_WAITING_MAX) {
        throw new RequestError(
          503,
          `${waiting} files are waiting to be measured, which is as many as may; ` +
            `ask for ${JSON.stringify(path)} again when one is done`,
        );
      }
      waiting += 1;
      const peaks = last
        .then(() => measure(path))
        .finally(() => {
          waiting -= 1;
        });
      last = peaks.catch(() => undefined);
      const entry: Kept = { stamp, peaks };
      kept.delete(path);
      kept.set(path, entry);
      peaks.catch(() => {
        if (kept.get(path) === entry) kept.delete(path);
      });
      for (const oldest of kept.keys()) {
        if (kept.size <= FILE_PEAKS_KEPT_MAX) break;
        kept.delete(oldest);
      }
      return peaks;
    },
  };
}
