/** What a decision is when nobody has decided it yet. */
import { MUSIC_HEAD_FRAMES_DEFAULT } from "./rules.ts";
import type {
  ArtDecision,
  CutDecision,
  Decision,
  Episode,
  NotesDecision,
  OpeningDecision,
  Slot,
} from "./types.ts";

/** The id of the art decision, and of no other. */
export const ART_ID = "art";

/** The id of the show notes, and of no other decision. */
export const NOTES_ID = "notes";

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

/** The show notes before any were written. */
export function emptyNotes(): NotesDecision {
  return {
    id: NOTES_ID,
    kind: "notes",
    origin: "user",
    reason: "",
    summary: "",
    chapters: [],
    heard: null,
  };
}

/** The opening as it is while nobody has decided it. */
export function defaultOpening(id: string): OpeningDecision {
  return {
    id,
    kind: "opening",
    origin: "user",
    reason: "",
    credits: "show",
    title: "",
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
