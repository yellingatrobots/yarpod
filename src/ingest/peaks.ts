/** Loudness for drawing: one value per stretch of the source clock, per host. */
import { assert } from "../core/assert.ts";
import { FRAME_RATE, isFrame } from "../core/time.ts";
import { HOSTS, type Episode, type HostId, type Peaks, type Take } from "../core/types.ts";
import { decodeSound } from "./run.ts";

/** Enough for a peak per frame, and a twelfth of the data of the working rate. */
const PEAK_SAMPLE_RATE = 12_000;
const SAMPLES_PER_FRAME = PEAK_SAMPLE_RATE / FRAME_RATE;
const PEAKS_DEADLINE_MS = 5 * 60_000;

/** The highest absolute sample, 0 to 1, in each of the first `frames` frames of a take's sound. */
async function framePeaksOf(take: Take, frames: number): Promise<Float32Array> {
  const peaks = new Float32Array(frames);
  if (!take.media.hasAudio) return peaks;
  let sample = 0;
  await decodeSound(take.media.path, PEAK_SAMPLE_RATE, PEAKS_DEADLINE_MS, (samples) => {
    for (let i = 0; i < samples.length; i++, sample++) {
      const frame = Math.floor(sample / SAMPLES_PER_FRAME);
      if (frame >= frames) return;
      const level = Math.abs(samples[i]!) / 32768;
      if (level > peaks[frame]!) peaks[frame] = level;
    }
  });
  return peaks;
}

export async function peaksOf(episode: Episode, framesPerPeak: number): Promise<Peaks> {
  assert(isFrame(framesPerPeak), `framesPerPeak is not a frame count: ${framesPerPeak}`);
  assert(framesPerPeak > 0, "framesPerPeak is zero");
  const count = Math.ceil(episode.frames / framesPerPeak);
  const hosts: Record<HostId, number[]> = { josh: [], ian: [] };
  for (const host of HOSTS) hosts[host] = Array.from({ length: count }, () => 0);
  await Promise.all(
    episode.parts.flatMap((part) =>
      HOSTS.map(async (host) => {
        const framePeaks = await framePeaksOf(part.takes[host], part.frames);
        const peaks = hosts[host];
        for (let frame = 0; frame < part.frames; frame++) {
          const at = Math.floor((part.offset + frame) / framesPerPeak);
          peaks[at] = Math.max(peaks[at]!, framePeaks[frame]!);
        }
      }),
    ),
  );
  return { framesPerPeak, hosts };
}
