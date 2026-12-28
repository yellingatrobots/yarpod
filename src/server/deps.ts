/**
 * The functions the server takes from the other modules: plain imports of
 * each module's `index.ts`, so the type checker compares them with what
 * `createApp` asks for.
 *
 * `setupFor` and `enhance` are the exception while `src/assist/index.ts` does
 * not export them yet: their types are restated here and the two functions
 * are loaded by name at start-up. When assist exports them, a plain import
 * replaces `loadSetupAndEnhance`.
 */
import {
  correctionsOf,
  draftLesson,
  heardKey,
  notesOf,
  propose,
  readState,
  replay,
  writeNotes,
} from "../assist/index.ts";
import type { RunnerChoice } from "../assist/index.ts";
import { DecisionError, defaultDecisions, derive, parseDecisions } from "../core/index.ts";
import type { Decision, Episode } from "../core/types.ts";
import { filePeaksOf, finePeaksOf, loadEpisode, peaksOf, turnsOf } from "../ingest/index.ts";
import { renderChunk, renderFinal, renderShare, renderStill } from "../render/index.ts";
import type { AppDeps } from "./app.ts";
import type { LearnDeps } from "./learn.ts";

export type SetupFor = (
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
  options?: { runner?: RunnerChoice },
) => Promise<{ topic: string; bullets: string[]; log: unknown }>;

export type Enhance = (
  text: string,
  target: "still" | "video",
  options?: { runner?: RunnerChoice; still?: string; seconds?: number },
) => Promise<{ text: string; log: unknown }>;

export interface SetupAndEnhance {
  readonly setupFor: SetupFor;
  readonly enhance: Enhance;
}

const ASSIST = new URL("../assist/index.ts", import.meta.url).href;

/**
 * `setupFor` and `enhance` from the assist module at `url`, or an Error that
 * names the one it lacks. That each is a function is all that can be checked
 * without its type: the signatures above are taken on trust.
 */
export async function loadSetupAndEnhance(url: string = ASSIST): Promise<SetupAndEnhance> {
  const loaded: unknown = await import(url);
  if (typeof loaded !== "object" || loaded === null) throw new Error(`${url} is not a module`);
  const exports = loaded as Record<string, unknown>;
  for (const name of ["setupFor", "enhance"]) {
    if (typeof exports[name] !== "function") {
      throw new Error(
        `${url} does not export a function named ${name}: ` +
          "the server needs assist's segment setups and Enhance to start",
      );
    }
  }
  return { setupFor: exports.setupFor as SetupFor, enhance: exports.enhance as Enhance };
}

export { loadEpisode };

/** What `createApp` takes from core, ingest, render and assist's proposer. */
export const modules = {
  derive,
  parseDecisions,
  defaultDecisions,
  DecisionError,
  turnsOf,
  peaksOf,
  finePeaksOf,
  filePeaksOf,
  renderChunk,
  renderStill,
  renderShare,
  renderFinal,
  propose,
  writeNotes,
  heardKey,
} satisfies Partial<AppDeps>;

/** What `createApp` takes from assist's Learn, but for the file accepting replaces. */
export const learnModules = {
  readState,
  correctionsOf,
  notesOf,
  draftLesson,
  replay,
} satisfies Omit<LearnDeps, "instructionsPath">;
