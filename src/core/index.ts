/** What core offers the other modules: docs/design/modules.md. */
export { partAt, outToSource, sourceToOut } from "./clock.ts";
export {
  ART_ID,
  defaultCover,
  defaultCutAudio,
  defaultDecisions,
  emptyArt,
  emptySlot,
} from "./defaults.ts";
export { derive } from "./derive.ts";
export { DecisionError, cutAudioInside, parseDecisions, parseEpisode } from "./parse.ts";
export { voiceOverFile, wholeVoiceOver } from "./voice.ts";
