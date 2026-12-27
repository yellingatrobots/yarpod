/** A slot's voice-over: what it is when its recording stops, and the file it plays. */
import { VOICE_OVER_OFFSET_FRAMES } from "./rules.ts";
import { FRAME_RATE, type Range } from "./time.ts";
import type { Media, VoiceOver } from "./types.ts";

/** Where the speech of a recording starts and ends, in seconds from its start, as podio finds it. */
export interface Speech {
  readonly start: number;
  readonly end: number;
}

/**
 * The longest each step of Stop may take on the server, in the order they
 * run: podio closes the recording, podio prepares it, ffprobe measures it,
 * podio finds its speech. The server gives each step this long, and the
 * browser waits for the answer for as long as all of them together.
 */
export const STOP_STEP_DEADLINES_MS = {
  /** After `q`, ffmpeg closes the file at once; this long means it is stuck. */
  close: 15_000,
  /** Cleaning and levelling five minutes of sound takes seconds; no words are transcribed. */
  prepare: 10 * 60 * 1000,
  measure: 30_000,
  /** `podio speech` measures levels and takes under a second. This is for a podio that hangs. */
  speech: 60_000,
} as const;

/** The longest the server takes to answer Stop: every step at its deadline. */
export const STOP_DEADLINE_MS: number = Object.values(STOP_STEP_DEADLINES_MS).reduce(
  (sum, step) => sum + step,
  0,
);

/** A recording as a voice-over nobody has trimmed, slid or finalized: whole, at the measured offset. */
export function wholeVoiceOver(recorded: Media): VoiceOver {
  return {
    recorded,
    finalized: null,
    range: { start: 0, end: recorded.frames },
    offset: VOICE_OVER_OFFSET_FRAMES,
  };
}

/**
 * The In and Out that hold a recording's speech: whole frames, the start
 * rounded down and the end up, so that no word is clipped, inside the
 * recording and never empty.
 */
export function speechRange(recorded: Media, speech: Speech): Range {
  const first = Math.floor(speech.start * FRAME_RATE);
  const start = Math.min(Math.max(0, first), recorded.frames - 1);
  const end = Math.min(Math.max(start + 1, Math.ceil(speech.end * FRAME_RATE)), recorded.frames);
  return { start, end };
}

/** Whether two voice-overs have the same In, Out and position. */
export function sameTiming(a: VoiceOver, b: VoiceOver): boolean {
  return a.offset === b.offset && a.range.start === b.range.start && a.range.end === b.range.end;
}

/** The file a voice-over plays: podio's finished one when there is one. */
export function voiceOverFile(voiceOver: VoiceOver): Media {
  return voiceOver.finalized ?? voiceOver.recorded;
}
