/**
 * The episode's lineage: one line in the event log for each thing that was
 * generated or filed, written when the work ends, well or badly. A line holds
 * what the work was given and what came of it, as the browser was told it,
 * and nothing else.
 */

import type { Range } from "../core/time.ts";
import type { BakeoffResult, StillCandidate } from "./api.ts";
import type { ArtKind } from "./art.ts";

/** What stands in a line where the work's result would, when the work failed. */
type Failed = { readonly error: string };

/** How a video job ended: filed and placed, refused in the model's words, or failed. */
export type VideoOutcome =
  | { readonly file: string; readonly credits: number | null }
  | { readonly refused: string }
  | { readonly failed: string };

/**
 * A line of the event log, before its time is put on it: every line the
 * server records, by its `type`. A change to the decisions is not among
 * them: the store writes that line itself when the change is committed.
 * `docs/design/api.md` says what each field means.
 */
export type LogLine =
  | ({ readonly type: "proposer"; readonly note: string } & (
      | { readonly runner: string; readonly proposal: number }
      | ({ readonly runner: string | null } & Failed)
    ))
  | { readonly type: "proposal-applied"; readonly proposal: number; readonly revision: number }
  | { readonly type: "lesson-accepted"; readonly lesson: number }
  | {
      readonly type: "decisions-trimmed";
      readonly revision: number;
      readonly frames: number;
      readonly trimmed: readonly { id: string; kind: string; from: Range; to: Range | null }[];
      readonly dropped: readonly { id: string; kind: string; from: Range }[];
    }
  | ({
      readonly type: "stills";
      readonly job: string;
      readonly for: { readonly slot: string } | { readonly art: ArtKind };
      readonly prompt: string;
      readonly sent: string;
    } & ({ readonly candidates: readonly StillCandidate[] } | Failed))
  | {
      readonly type: "video";
      readonly job: string;
      readonly slot: string;
      readonly model: string;
      readonly seconds: 8 | 12;
      readonly still: string;
      readonly prompt: string;
      readonly outcome: VideoOutcome;
    }
  | ({
      readonly type: "bakeoff";
      readonly job: string;
      readonly still: string;
      readonly prompt: string;
      readonly seconds: 8 | 12;
      readonly models: readonly string[];
    } & ({ readonly results: readonly BakeoffResult[] } | Failed))
  | ({ readonly type: "enhanced"; readonly target: "still" | "video"; readonly before: string } & (
      { readonly after: string } | Failed
    ))
  | ({ readonly type: "art-filed"; readonly kind: ArtKind; readonly still: string } & (
      { readonly file: string } | Failed
    ))
  | ({ readonly type: "still-filed"; readonly slot: string; readonly still: string } & (
      { readonly file: string } | Failed
    ))
  | ({ readonly type: "voice-over"; readonly slot: string } & ({ readonly file: string } | Failed))
  | ({
      readonly type: "voice-over-finalized";
      readonly slot: string;
      readonly recorded: string;
    } & ({ readonly file: string; readonly bleeps: number } | Failed))
  | {
      readonly type: "rendered";
      readonly revision: number;
      readonly mov: string;
      readonly mastered?: string;
      readonly error?: string;
    };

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
