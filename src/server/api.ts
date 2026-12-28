/**
 * The shapes of `docs/design/api.md` that `src/core/types.ts` does not hold:
 * what the browser and the server say to each other.
 */
import type { DecisionOp } from "../core/events.ts";
import type { Undo } from "../core/editor.ts";
import type { VarietyPart } from "../core/variety.ts";
import type {
  BakeoffResult,
  BakeoffWork,
  StillCandidate,
  StillsSet,
  VideoWork,
} from "../core/generation.ts";
import type { WorkKind } from "../core/work.ts";
import { FRAME_RATE, type Frame, type Range } from "../core/time.ts";
import { HOSTS, type Decision, type Episode, type HostId, type Timeline } from "../core/types.ts";

/** A stretch podio replaced with a tone, on the source clock. */
export interface BleepView {
  readonly host: HostId;
  readonly range: Range;
  readonly term: string;
}

/** The Episode without its words, which `/api/turns` serves. */
export interface EpisodeView {
  readonly number: number;
  readonly frames: Frame;
  readonly parts: readonly {
    readonly id: string;
    readonly offset: Frame;
    readonly frames: Frame;
    readonly claps: readonly Frame[];
    readonly shares: readonly {
      readonly id: string;
      readonly active: readonly Range[];
      /** Of its recording, in pixels: the page needs it to place the share. */
      readonly width: number;
      readonly height: number;
    }[];
    readonly bleeps: readonly BleepView[];
  }[];
}

export interface State {
  /** Rises by one on every change to the decisions. */
  readonly revision: number;
  readonly episode: EpisodeView;
  readonly decisions: readonly Decision[];
  readonly timeline: Timeline;
  /** What Undo puts in each prompt: what it said before. */
  readonly undo: Undo;
  /** What the next Undo and the next Redo are about; null when there is none. */
  readonly history: { readonly undo: string | null; readonly redo: string | null };
}

/** The answer to an Undo or a Redo. */
export interface HistoryStep {
  readonly state: State;
  /** What was undone or done again. */
  readonly label: string;
  /** The decision it put back or changed; null when it took one away, or was a proposal. */
  readonly decision: string | null;
  /** Decisions that stay though the change had brought them, by name: something was made for them since. */
  readonly kept: readonly string[];
}

/** A decision as a request states it: checked for an id only, the rest is `parseDecisions`' job. */
export type Op = DecisionOp;

export interface ChangeRequest {
  readonly revision: number;
  readonly ops: readonly Op[];
}

export type JobKind = WorkKind;

/** The last word on a job: what `/api/events` sends and `/api/jobs` lists. */
export interface JobEvent {
  readonly type: "job";
  readonly job: string;
  readonly kind: JobKind;
  /** The slot it is for, when it is for one. */
  readonly slot?: string;
  /** When it was asked for. Only in the list: the page has it from there. */
  readonly time?: string;
  readonly state: "running" | "done" | "failed";
  readonly progress?: number;
  readonly message?: string;
  readonly result?: unknown;
}

export type ServerEvent = { readonly type: "state"; readonly revision: number } | JobEvent;

/** One row of `GET /api/proposals`. */
export interface ProposalSummary {
  readonly n: number;
  readonly note: string;
  readonly runner: string;
  readonly createdAt: string;
  /** The running time of the show the proposal makes. */
  readonly frames: Frame;
  readonly cuts: number;
  readonly segments: number;
}

export const GATES = [
  "none",
  "anti-deception",
  "needs-permission",
  "blocks-real-people",
  "bans-parody",
  "unknown",
] as const;

/** One row of a model picker. */
export interface ModelView {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly gate: (typeof GATES)[number];
  readonly gateNote: string;
  /** Null when the model cannot do that length. */
  readonly credits8: number | null;
  readonly credits10: number | null;
  readonly credits12: number | null;
  /** For example "720p, silent". */
  readonly output: string;
}

export interface LedgerView {
  readonly creditsPerUsd: number;
  readonly ceilingCredits: number;
  readonly reservedCredits: number;
}

/** What is left in the owner's Comfy account, not rounded, whatever this episode may spend of it. */
export interface BalanceView {
  readonly credits: number;
}

/** One set of stills. `GET /api/stills` lists every one, the newest first. Paths are absolute. */
export type StillsView = Omit<
  StillsSet,
  "files" | "sent" | "directions" | "references" | "line" | "candidates"
> & {
  /** `filed`: where a candidate was filed as the episode's art, when it was. */
  readonly candidates: readonly ((StillCandidate & { readonly filed?: string }) | null)[];
  /** The characters whose pictures the model was given, by name. */
  readonly characters: readonly string[];
  /** What chance or the owner chose for each alternate, by its place: the names of the entries. */
  readonly styles: readonly Partial<Record<VarietyPart, string>>[];
};

/** The characters a prompt can name, by the folder their pictures are in. */
export interface CharactersView {
  readonly plushies: readonly { readonly name: string }[];
  readonly normal: readonly { readonly name: string }[];
}

/** Where a video is, as the page shows it. Paths are absolute. */
export type VideoView = Pick<
  VideoWork,
  "job" | "slot" | "model" | "seconds" | "still" | "prompt" | "time" | "outcome"
> & {
  /** `stalled` is one that is paid for and that the next start goes on with. */
  readonly state: "running" | "stalled" | "done";
  readonly error?: string;
  /** Its file, once there is one: also of one that is not in its slot, for the owner to pick. */
  readonly file: string | null;
};

export type BakeoffView = Pick<
  BakeoffWork,
  "job" | "slot" | "still" | "prompt" | "seconds" | "time" | "error"
> & {
  /** `stalled`: every model that is left is paid for, and the next start goes on with it. */
  readonly state: BakeoffWork["state"] | "stalled";
  readonly models: readonly string[];
  /** The models that have ended, in the order they were asked for. */
  readonly results: readonly BakeoffResult[];
};

/** `GET /api/videos`: every one there ever was, the newest first. */
export interface VideosView {
  readonly videos: readonly VideoView[];
  readonly bakeoffs: readonly BakeoffView[];
}

/**
 * A part's bleeps in frames: each rounded outwards, so the range holds every
 * frame the tone touches, and kept inside the part, because a take can run
 * longer than its part and the source clock past the part's end is the next
 * part's.
 */
function bleepsOf(part: Episode["parts"][number]): BleepView[] {
  const bleeps: BleepView[] = [];
  for (const host of HOSTS) {
    for (const bleep of part.takes[host].bleeps) {
      const start = Math.floor(bleep.start * FRAME_RATE);
      const end = Math.min(Math.ceil(bleep.end * FRAME_RATE), part.frames);
      if (start >= end) continue;
      bleeps.push({
        host,
        range: { start: part.offset + start, end: part.offset + end },
        term: bleep.term,
      });
    }
  }
  return bleeps;
}

export function episodeViewOf(episode: Episode): EpisodeView {
  return {
    number: episode.number,
    frames: episode.frames,
    parts: episode.parts.map((part) => ({
      id: part.id,
      offset: part.offset,
      frames: part.frames,
      claps: part.claps,
      shares: part.shares.map(({ id, active, media: { width, height } }) => {
        return { id, active, width, height };
      }),
      bleeps: bleepsOf(part),
    })),
  };
}
