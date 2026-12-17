import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import { FRAME_RATE, frameToSeconds, isFrame, range } from "../core/time.ts";
import type { Episode, Timeline } from "../core/types.ts";
import { ffmpeg, renderChunk } from "./run.ts";

const chunkFrames = 10 * FRAME_RATE;
// Two six-thread encoders keep the ten logical CPUs busy without spawning
// an encoder for every chunk of a long episode.
const batchSize = 2;

export async function renderFinal(
  episode: Episode,
  timeline: Timeline,
  outPath: string,
  onProgress: (fraction: number) => void,
): Promise<void> {
  assert(isFrame(timeline.frames), "invalid timeline length");
  assert(timeline.frames > 0, "empty timeline");
  const count = Math.ceil(timeline.frames / chunkFrames);
  const scratch = await mkdtemp(join(dirname(resolve(outPath)), ".final-"));
  try {
    onProgress(0);
    const lists: Record<"video" | "audio", string[]> = { video: [], audio: [] };
    for (let first = 0; first < count; first += batchSize) {
      const end = Math.min(first + batchSize, count);
      const jobs: Promise<void>[] = [];
      for (let i = first; i < end; i++) {
        const span = range(i * chunkFrames, Math.min((i + 1) * chunkFrames, timeline.frames));
        for (const kind of ["video", "audio"] as const) {
          const request = { range: span, kind, quality: "final" } as const;
          jobs.push(
            // These are concat inputs, not disposable preview entries.
            renderChunk(episode, timeline, request, scratch, Number.MAX_SAFE_INTEGER).then(
              ({ path }) => {
                // Only renderer-owned hex filenames enter the concat demuxer.
                lists[kind][i] = `file ${basename(path)}\n`;
              },
            ),
          );
        }
      }
      // Do not tear down the directory while a sibling is still writing.
      for (const result of await Promise.allSettled(jobs)) {
        if (result.status === "rejected") throw result.reason;
      }
      onProgress(end / (count + 1));
    }
    const args: string[] = [];
    for (const kind of ["video", "audio"] as const) {
      const path = join(scratch, `${kind}.ffconcat`);
      await writeFile(path, lists[kind].join(""));
      args.push("-f", "concat", "-safe", "1", "-i", path);
    }
    const movie = join(scratch, "final.mov");
    // Allow at least real time for a large movie on a slow disk.
    await ffmpeg(
      [
        ...args,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-af",
        "asetpts=N/SR/TB",
        "-c:a",
        "pcm_s24le",
        "-f",
        "mov",
        movie,
      ],
      {
        frames: timeline.frames,
        timeout: Math.max(90_000, Math.ceil(frameToSeconds(timeline.frames) * 1000)),
      },
    );
    await rename(movie, outPath);
    onProgress(1);
  } finally {
    await rm(scratch, { recursive: true });
  }
}
