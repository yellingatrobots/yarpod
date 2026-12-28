/**
 * The events the server writes besides the changes to the decisions. An event
 * holds what the work was given or what came of it, and nothing else. Work
 * that takes time is written as it goes: `src/core/work.ts` says how.
 */

import type { VideoSeconds } from "../core/rules.ts";
import type { PromptName } from "../core/editor.ts";
import type { BakeoffResult, CreditEntry, StillsTarget, VideoOutcome } from "../core/generation.ts";
import type { Setup } from "../core/setups.ts";
import type { Range } from "../core/time.ts";
import type { Decision } from "../core/types.ts";
import type { WorkKind } from "../core/work.ts";
import type { ArtKind } from "./art.ts";
import type { PlaceEvent } from "./place.ts";

/** What stands in a line where the work's result would, when the work failed. */
type Failed = { readonly error: string };

/**
 * A line of the event log, before its time is put on it: every line the
 * server records, by its `type`. A change to the decisions is not among
 * them: the store writes that line itself when the change is committed.
 * `docs/design/api.md` says what each field means.
 */
export type LogLine =
  | PlaceEvent
  | {
      readonly type: "starting-point-requested";
      readonly job: string;
      readonly note: string;
      readonly runner?: string;
      readonly applyOver: number | null;
    }
  | {
      readonly type: "proposal-made";
      readonly job: string;
      readonly n: number;
      readonly note: string;
      readonly runner: string;
      readonly createdAt: string;
      readonly decisions: readonly Decision[];
    }
  | { readonly type: "proposal-applied"; readonly proposal: number; readonly revision: number }
  | {
      readonly type: "learn-requested";
      readonly job: string;
      readonly runner?: string;
      readonly replay: boolean;
    }
  | {
      readonly type: "lesson-drafted";
      readonly lesson: number;
      readonly instructions: string;
      /** The hash of the instructions it was drafted from. */
      readonly base: string;
      readonly createdAt: string;
    }
  | { readonly type: "lesson-accepted"; readonly lesson: number }
  | { readonly type: "lesson-dismissed"; readonly job: string }
  | ({ readonly type: "setup-made"; readonly segment: string; readonly key: string } & Setup)
  | { readonly type: "credits-imported"; readonly entries: readonly CreditEntry[] }
  | { readonly type: "credits-reserved"; readonly id: string; readonly credits: number }
  | { readonly type: "credits-released"; readonly id: string; readonly reason: string }
  | {
      readonly type: "decisions-trimmed";
      readonly revision: number;
      readonly frames: number;
      readonly trimmed: readonly { id: string; kind: string; from: Range; to: Range | null }[];
      readonly dropped: readonly { id: string; kind: string; from: Range }[];
    }
  | {
      readonly type: "stills-requested";
      readonly job: string;
      readonly for: StillsTarget;
      readonly prompt: string;
      readonly sent: string;
      /** For each alternate how it sees the scene; "" is the prompt as written. */
      readonly directions?: readonly string[];
      /** The pictures of the characters it names, as whole paths in the library. */
      readonly references?: readonly string[];
      /** The still to alter; the prompt is what to change in it. */
      readonly from?: string;
      /** The show's title, when the pictures are to have it. */
      readonly title?: string;
      readonly count: number;
      readonly dir: string;
      readonly name: string;
    }
  | { readonly type: "stills-started"; readonly job: string }
  | {
      readonly type: "still-made";
      readonly job: string;
      readonly index: number;
      readonly file: string;
      readonly reply: string;
      /** The Codex session; absent for a picture that was found after a restart. */
      readonly thread?: string;
    }
  | {
      readonly type: "still-refused";
      readonly job: string;
      readonly index: number;
      readonly words: string;
    }
  | {
      readonly type: "still-failed";
      readonly job: string;
      readonly index: number;
      readonly error: string;
    }
  | { readonly type: "stills-ended"; readonly job: string; readonly error?: string }
  | { readonly type: "stills-interrupted"; readonly job: string }
  | {
      readonly type: "video-requested";
      readonly job: string;
      readonly slot: string;
      readonly model: string;
      readonly seconds: VideoSeconds;
      readonly still: string;
      readonly prompt: string;
      readonly name: string;
    }
  | { readonly type: "video-submitting"; readonly job: string }
  | {
      readonly type: "video-submitted";
      readonly job: string;
      readonly comfyJob: string;
      readonly credits: number;
    }
  | { readonly type: "video-made"; readonly job: string; readonly file: string }
  | { readonly type: "video-filed"; readonly job: string; readonly file: string }
  | { readonly type: "video-stalled"; readonly job: string; readonly error: string }
  | { readonly type: "video-ended"; readonly job: string; readonly outcome: VideoOutcome }
  | {
      readonly type: "bakeoff-requested";
      readonly job: string;
      readonly slot: string;
      readonly still: string;
      readonly prompt: string;
      readonly seconds: VideoSeconds;
      readonly models: readonly string[];
    }
  | { readonly type: "bakeoff-submitting"; readonly job: string; readonly model: string }
  | {
      readonly type: "bakeoff-submitted";
      readonly job: string;
      readonly model: string;
      readonly comfyJob: string;
      readonly credits: number;
    }
  | {
      readonly type: "bakeoff-made";
      readonly job: string;
      readonly model: string;
      readonly file: string;
    }
  | {
      readonly type: "bakeoff-stalled";
      readonly job: string;
      readonly model: string;
      readonly error: string;
    }
  | { readonly type: "bakeoff-result"; readonly job: string; readonly result: BakeoffResult }
  | { readonly type: "bakeoff-ended"; readonly job: string; readonly error?: string }
  | ({
      readonly type: "enhanced";
      readonly target: "still" | "video";
      /** The prompt's box, when the server put the answer in it. */
      readonly decision?: string;
      readonly prompt?: PromptName;
      readonly before: string;
    } & ({ readonly after: string } | Failed))
  | ({ readonly type: "art-filed"; readonly kind: ArtKind; readonly still: string } & (
      { readonly file: string } | Failed
    ))
  | ({ readonly type: "still-filed"; readonly slot: string; readonly still: string } & (
      { readonly file: string } | Failed
    ))
  | {
      readonly type: "voice-over-requested";
      readonly job: string;
      readonly slot: string;
      readonly raw: string;
      /** The microphone's name, or null for the system's own. */
      readonly device: string | null;
    }
  | { readonly type: "voice-over-stopped"; readonly job: string }
  | {
      readonly type: "finalize-made";
      readonly job: string;
      readonly file: string;
      readonly bleeps: number;
    }
  | {
      readonly type: "finalize-requested";
      readonly job: string;
      readonly slot: string;
      readonly recorded: string;
    }
  | {
      readonly type: "render-requested";
      readonly job: string;
      readonly revision: number;
      readonly master: boolean;
    }
  | { readonly type: "render-made"; readonly job: string; readonly mov: string }
  | { readonly type: "save-requested"; readonly job: string }
  /** `revision`: what the notes that are there are compared with when they are written. */
  | { readonly type: "notes-requested"; readonly job: string; readonly revision: number }
  /** A video of a bake-off that was picked, filed in the episode's folder. */
  | {
      readonly type: "take-filed";
      readonly job: string;
      readonly model: string;
      readonly still: string;
      readonly made: string;
      readonly file: string;
    }
  | ({ readonly type: `${PlainKind}-ended`; readonly job: string } & (
      { readonly result: unknown } | Failed
    ))
  | {
      readonly type: `${PlainKind}-interrupted`;
      readonly job: string;
      readonly reason: string;
    };

/** The kinds of work that are asked for, run and end, with nothing else to tell them apart. */
export type PlainKind = Exclude<WorkKind, "stills" | "video" | "bakeoff">;

/** How work ended: with its result, or with the message of the error it threw. */
export type Ended<Result> = { readonly result: Result } | { readonly error: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface Logged<Result> {
  readonly record: (line: LogLine) => Promise<void>;
  readonly work: () => Promise<Result>;
  /** The line for the log, from how the work ended. */
  readonly line: (end: Ended<Result>) => LogLine;
  /** What exists now that the work is done, in words, for when the log cannot be written. */
  readonly made: (result: Result) => string;
}

/**
 * Do the work and write its line. The work's own error is thrown again once
 * its line is written. A log that cannot be written is an error too: the
 * message then says what the work made, or how it failed, and why the log
 * could not be written.
 */
export async function logged<Result>(run: Logged<Result>): Promise<Result> {
  let result: Result;
  try {
    result = await run.work();
  } catch (error) {
    try {
      await run.record(run.line({ error: messageOf(error) }));
    } catch (unwritten) {
      throw new Error(
        `${messageOf(error)}; and the event log could not be written: ${messageOf(unwritten)}`,
        { cause: error },
      );
    }
    throw error;
  }
  try {
    await run.record(run.line({ result }));
  } catch (unwritten) {
    throw new Error(
      `${run.made(result)}, but the event log could not be written: ${messageOf(unwritten)}`,
      { cause: unwritten },
    );
  }
  return result;
}
