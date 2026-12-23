/**
 * The shapes of `docs/design/api.md` that `src/core/types.ts` does not hold:
 * what the browser and the server say to each other.
 */
import { FRAME_RATE, type Frame, type Range } from "../core/time.ts";
import {
  HOSTS,
  type Decision,
  type Episode,
  type HostId,
  type Media,
  type Timeline,
} from "../core/types.ts";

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
    readonly shares: readonly { readonly id: string; readonly active: readonly Range[] }[];
    readonly bleeps: readonly BleepView[];
  }[];
}

export interface State {
  /** Rises by one on every change to the decisions. */
  readonly revision: number;
  readonly episode: EpisodeView;
  readonly decisions: readonly Decision[];
  readonly timeline: Timeline;
}

/** A decision as a request states it: checked for an id only, the rest is `parseDecisions`' job. */
export type PutOp = { readonly op: "put"; readonly decision: { readonly id: string } };
export type RemoveOp = { readonly op: "remove"; readonly id: string };
export type Op = PutOp | RemoveOp;

export interface ChangeRequest {
  readonly revision: number;
  readonly ops: readonly Op[];
}

export const JOB_KINDS = [
  "starting-point",
  "stills",
  "video",
  "bakeoff",
  "render",
  "voice-over",
  "finalize",
  "learn",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

/** The last word on a job: what `/api/events` sends and `/api/jobs` lists. */
export interface JobEvent {
  readonly type: "job";
  readonly job: string;
  readonly kind: JobKind;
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
  readonly credits12: number | null;
  /** For example "720p, silent". */
  readonly output: string;
}

export interface LedgerView {
  readonly creditsPerUsd: number;
  readonly ceilingCredits: number;
  readonly reservedCredits: number;
}

/**
 * One alternate of a stills job. `failed` is not in `docs/design/api.md`: it
 * is an alternate that broke, which is neither a picture nor a refusal.
 */
export type StillCandidate =
  | { readonly file: string; readonly reply: string }
  | { readonly refused: string }
  | { readonly failed: string };

/** What a set of stills is for: a slot's decision, or the episode's cover or thumbnail. */
export type StillsTarget = { readonly slot: string } | { readonly art: "cover" | "thumbnail" };

/** The newest set of stills for one target. `GET /api/stills` lists one for each target. */
export interface StillsView {
  readonly for: StillsTarget;
  readonly job: string;
  /** `waiting` until its turn comes among the sets being made. */
  readonly state: "waiting" | "running" | "done" | "failed";
  /** The owner's prompt, as the set was asked for. */
  readonly prompt: string;
  /** When the set was asked for. Of a set of an earlier run: when it ended. */
  readonly time: string;
  /** One for each alternate, in order. Null while that alternate's agent has not ended. */
  readonly candidates: readonly (StillCandidate | null)[];
  /** Why the set as a whole failed, when it did. */
  readonly error?: string;
}

/** How one model of a bake-off ended: with a video, a refusal in its words, or a failure. */
export type BakeoffResult = { readonly model: string; readonly seconds: number } & (
  { readonly media: Media } | { readonly refused: string } | { readonly failed: string }
);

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
      shares: part.shares.map((share) => ({ id: share.id, active: share.active })),
      bleeps: bleepsOf(part),
    })),
  };
}
