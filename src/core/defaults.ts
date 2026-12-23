/** What a decision is when nobody has decided it yet. */
import { COVER_LEG_FRAMES_DEFAULT, MUSIC_HEAD_FRAMES_DEFAULT } from "./rules.ts";
import { FRAME_RATE, intersect } from "./time.ts";
import type { Range } from "./time.ts";
import type { ArtDecision, Cover, CutDecision, Decision, Episode, HostId, Slot } from "./types.ts";

/** The id of the art decision, and of no other. */
export const ART_ID = "art";

/** The art decision before a prompt was written. */
export function emptyArt(): ArtDecision {
  return {
    id: ART_ID,
    kind: "art",
    origin: "user",
    reason: "",
    coverPrompt: "",
    thumbnailPrompt: "",
  };
}

/** The least a new episode needs: the show is the whole recording, nothing cut. */
export function defaultDecisions(episode: Episode): Decision[] {
  return [
    {
      id: "show",
      kind: "show",
      origin: "proposer",
      reason: "The whole recording, until someone decides otherwise.",
      range: { start: 0, end: episode.frames },
    },
  ];
}

/** A slot with nothing chosen. */
export function emptySlot(): Slot {
  return {
    video: null,
    voiceOver: null,
    musicHeadFrames: MUSIC_HEAD_FRAMES_DEFAULT,
    still: null,
    model: null,
    seconds: null,
    stillPrompt: "",
    motionPrompt: "",
  };
}

/** A cut's audio when nobody has moved it: each host's is cut where the picture is. */
export function defaultCutAudio(): CutDecision["audio"] {
  return { josh: { in: 0, out: 0 }, ian: { in: 0, out: 0 } };
}

/** How many of a host's words are heard, in whole or in part, in a stretch of the source clock. */
function wordsIn(episode: Episode, host: HostId, window: Range): number {
  let count = 0;
  for (const part of episode.parts) {
    const inPart = intersect(window, { start: part.offset, end: part.offset + part.frames });
    if (inPart === null) continue;
    const start = (inPart.start - part.offset) / FRAME_RATE;
    const end = (inPart.end - part.offset) / FRAME_RATE;
    count += part.takes[host].words.filter((word) => word.start < end && start < word.end).length;
  }
  return count;
}

/** The cover a cut gets when nobody says otherwise: the host talking before it, then the other. */
export function defaultCover(episode: Episode, cut: Range): Cover {
  const window = { start: Math.max(0, cut.start - COVER_LEG_FRAMES_DEFAULT), end: cut.start };
  const ianLeads = wordsIn(episode, "ian", window) > wordsIn(episode, "josh", window);
  const before: HostId = ianLeads ? "ian" : "josh";
  const after: HostId = ianLeads ? "josh" : "ian";
  return {
    before: { host: before, frames: COVER_LEG_FRAMES_DEFAULT },
    after: { host: after, frames: COVER_LEG_FRAMES_DEFAULT },
  };
}
