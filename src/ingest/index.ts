/** What ingest offers the other modules (docs/design/modules.md). */
export { loadEpisode } from "./episode.ts";
export { joinedLines, recordingOf } from "./join.ts";
export {
  FILE_FRAMES_PER_PEAK,
  FINE_PEAKS_PER_FRAME,
  filePeaksOf,
  finePeaksOf,
  peaksOf,
  type FilePeaks,
  type FinePeaks,
} from "./peaks.ts";
export { bleepsOfManifest, runPodioPrep } from "./podio.ts";
export { ScanError } from "./scan.ts";
export { requireSteadyPicture } from "./steady.ts";
export { turnsOf } from "./turns.ts";
