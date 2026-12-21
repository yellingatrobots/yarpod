/** A slot's voice-over: what it is when its recording stops, and the file it plays. */
import { VOICE_OVER_OFFSET_FRAMES } from "./rules.ts";
import type { Media, VoiceOver } from "./types.ts";

/** A recording as a voice-over nobody has trimmed, slid or finalized: whole, at the measured offset. */
export function wholeVoiceOver(recorded: Media): VoiceOver {
  return {
    recorded,
    finalized: null,
    range: { start: 0, end: recorded.frames },
    offset: VOICE_OVER_OFFSET_FRAMES,
  };
}

/** The file a voice-over plays: podio's finished one when there is one. */
export function voiceOverFile(voiceOver: VoiceOver): Media {
  return voiceOver.finalized ?? voiceOver.recorded;
}
