/** Loudness for drawing: one value per stretch of the source clock, per host. */
import { assert } from "../core/assert.ts";
import { FRAME_RATE, intersect, isFrame, lengthOf, range, type Range } from "../core/time.ts";
import { HOSTS, type Episode, type HostId, type Peaks, type Take } from "../core/types.ts";
import { decodeSound } from "./run.ts";

/** Enough for a peak per frame, and a twelfth of the data of the working rate. */
const PEAK_SAMPLE_RATE = 12_000;
const SAMPLES_PER_FRAME = PEAK_SAMPLE_RATE / FRAME_RATE;
const PEAKS_DEADLINE_MS = 5 * 60_000;

/** An eighth of a frame, 5 ms: close enough to place a cut between two sounds. */
export const FINE_PEAKS_PER_FRAME = 8;
/** A window of two minutes decodes in a tenth of a second; this is for a disk that hangs. */
const FINE_PEAKS_DEADLINE_MS = 15_000;
/**
 * Decoded before and after a stretch and left out. A decode that starts or
 * stops part way through a file differs from a decode of the whole in its
 * first and last few samples; a frame is some forty times that many.
 */
const DECODE_MARGIN_FRAMES = 1;

/** `peaksPerFrame` loudness values from 0 to 1 for each frame of `range`, per host. */
export interface FinePeaks {
  readonly peaksPerFrame: number;
  /** Source clock: the window asked for, cut down to the episode. */
  readonly range: Range;
  readonly hosts: Readonly<Record<HostId, readonly number[]>>;
}

/**
 * Fails where a take says it has frames and its file gave no sample for them:
 * the file is not the one that was ingested, and silence drawn there would
 * say otherwise. `samples` were decoded from frame `stretch.start` of the
 * take on. Past the take's own last frame nothing is expected.
 */
function refuseShortSound(take: Take, stretch: Range, samples: number): void {
  assert(samples >= 0, `${samples} samples were decoded`);
  const claimed = Math.min(stretch.end, take.media.frames) - stretch.start;
  if (claimed <= 0) return;
  /** Frames with at least one sample: the last may be part of one. */
  const given = Math.ceil(samples / SAMPLES_PER_FRAME);
  if (given >= claimed) return;
  const end = stretch.start + claimed;
  throw new Error(
    `short sound: ${take.media.path} gives ${given} of the ${claimed} frames ` +
      `its take has in [${stretch.start}, ${end})`,
  );
}

/** The highest absolute sample, 0 to 1, in each of the first `frames` frames of a take's sound. */
async function framePeaksOf(take: Take, frames: number): Promise<Float32Array> {
  const peaks = new Float32Array(frames);
  if (!take.media.hasAudio) return peaks;
  /** Never past the first sample after the frames asked for. */
  let sample = 0;
  await decodeSound(take.media.path, PEAK_SAMPLE_RATE, PEAKS_DEADLINE_MS, (samples) => {
    for (let i = 0; i < samples.length; i++, sample++) {
      const frame = Math.floor(sample / SAMPLES_PER_FRAME);
      if (frame >= frames) return;
      const level = Math.abs(samples[i]!) / 32768;
      if (level > peaks[frame]!) peaks[frame] = level;
    }
  });
  refuseShortSound(take, range(0, frames), sample);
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

/**
 * The fine peaks of `stretch` of a take's sound, frames from its start,
 * written to `values` from index `first` on. Where the take has no sound, or
 * the stretch is past the take's last frame, the values are left as they are.
 */
async function fineTakePeaks(
  take: Take,
  stretch: Range,
  values: number[],
  first: number,
): Promise<void> {
  if (!take.media.hasAudio) return;
  const leadFrames = Math.min(stretch.start, DECODE_MARGIN_FRAMES);
  const count = lengthOf(stretch) * SAMPLES_PER_FRAME;
  /** From the start of the stretch: negative in the margin before it. */
  let sample = -leadFrames * SAMPLES_PER_FRAME;
  await decodeSound(
    take.media.path,
    PEAK_SAMPLE_RATE,
    FINE_PEAKS_DEADLINE_MS,
    (samples) => {
      for (let i = 0; i < samples.length; i++, sample++) {
        if (sample < 0) continue;
        if (sample >= count) return;
        const at = first + Math.floor((sample * FINE_PEAKS_PER_FRAME) / SAMPLES_PER_FRAME);
        const level = Math.abs(samples[i]!) / 32768;
        if (level > values[at]!) values[at] = level;
      }
    },
    {
      start: stretch.start - leadFrames,
      frames: leadFrames + lengthOf(stretch) + DECODE_MARGIN_FRAMES,
    },
  );
  refuseShortSound(take, stretch, Math.min(Math.max(sample, 0), count));
}

/**
 * Loudness drawn closely: `FINE_PEAKS_PER_FRAME` values per frame of `window`
 * of the source clock, cut down to the episode. Only the window is decoded.
 * The measure is that of `peaksOf`: the highest of the values of a stretch is
 * that stretch's coarse peak, exactly for a take in PCM (a prepped one) and
 * to within a few hundredths for a raw take in AAC.
 */
export async function finePeaksOf(episode: Episode, window: Range): Promise<FinePeaks> {
  const asked = range(window.start, window.end);
  const cut = range(Math.min(asked.start, episode.frames), Math.min(asked.end, episode.frames));
  const count = lengthOf(cut) * FINE_PEAKS_PER_FRAME;
  const hosts: Record<HostId, number[]> = { josh: [], ian: [] };
  for (const host of HOSTS) hosts[host] = Array.from({ length: count }, () => 0);
  await Promise.all(
    episode.parts.flatMap((part) => {
      const inPart = intersect(cut, { start: part.offset, end: part.offset + part.frames });
      if (inPart === null) return [];
      const stretch = range(inPart.start - part.offset, inPart.end - part.offset);
      const first = (inPart.start - cut.start) * FINE_PEAKS_PER_FRAME;
      return HOSTS.map((host) => fineTakePeaks(part.takes[host], stretch, hosts[host], first));
    }),
  );
  return { peaksPerFrame: FINE_PEAKS_PER_FRAME, range: cut, hosts };
}

/** A file's loudness is drawn in a lane as wide as the show: a value a frame is all it can show. */
export const FILE_FRAMES_PER_PEAK = 1;
/** A thousandth is finer than a lane's height in pixels, and a third of the digits to send. */
const FILE_PEAK_STEPS = 1000;

/** One loudness value from 0 to 1 per `framesPerPeak` frames of a sound file, from its first frame. */
export interface FilePeaks {
  readonly framesPerPeak: number;
  readonly peaks: readonly number[];
}

/**
 * The loudness of a whole sound file, of any kind ffmpeg reads: the highest
 * absolute sample of each frame, from the file's first frame to the last one
 * it has a sample in. The measure is that of `peaksOf`, and the clock is the
 * one the renderer plays the file by (`decodeSound`).
 */
export async function filePeaksOf(path: string): Promise<FilePeaks> {
  const peaks: number[] = [];
  let sample = 0;
  await decodeSound(path, PEAK_SAMPLE_RATE, PEAKS_DEADLINE_MS, (samples) => {
    for (let i = 0; i < samples.length; i++, sample++) {
      const frame = Math.floor(sample / SAMPLES_PER_FRAME);
      if (frame === peaks.length) peaks.push(0);
      assert(frame < peaks.length, `frame ${frame} came before frame ${peaks.length}`);
      const level = Math.abs(samples[i]!) / 32768;
      if (level > peaks[frame]!) peaks[frame] = level;
    }
  });
  assert(
    peaks.length === Math.ceil(sample / SAMPLES_PER_FRAME),
    `${peaks.length} peaks for ${sample} samples`,
  );
  return {
    framesPerPeak: FILE_FRAMES_PER_PEAK,
    peaks: peaks.map((level) => Math.round(level * FILE_PEAK_STEPS) / FILE_PEAK_STEPS),
  };
}
