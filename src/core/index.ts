/** What core offers the other modules: docs/design/modules.md. */
export {
  ART_ID,
  defaultCutAudio,
  defaultDecisions,
  emptyArt,
  emptyNotes,
  emptySlot,
  NOTES_ID,
} from "./defaults.ts";
export { derive } from "./derive.ts";
export {
  applyOps,
  CHANGE,
  countEvents,
  decodeLog,
  EPISODE_STARTED,
  EventError,
  hasStart,
  parseOp,
  projectDecisions,
  readEvents,
} from "./events.ts";
export type {
  DecisionOp,
  DecisionsProjection,
  EventsRead,
  RawDecision,
  StoredEvent,
} from "./events.ts";
export { audibleRanges, joinedMute, mutedRanges } from "./mute.ts";
export { DecisionError, cutAudioInside, parseDecisions, parseEpisode } from "./parse.ts";
export { sameTiming, speechRange, voiceOverFile, wholeVoiceOver, type Speech } from "./voice.ts";
