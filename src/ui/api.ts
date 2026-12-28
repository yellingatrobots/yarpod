import { assert } from "../core/assert.ts";
import type { Place } from "../core/editor.ts";
import type {
  BakeoffResult,
  StillCandidate,
  StillsSet as ProjectedSet,
  StillsTarget,
} from "../core/generation.ts";
import type { Decision, Media, Peaks, Timeline, Turn } from "../core/types.ts";
import { STOP_DEADLINE_MS } from "../core/voice.ts";
import type { Op, State } from "./timeline.ts";
import type { Style } from "./variety.ts";

export type { StillsTarget };
/** `filed`: where a candidate for the art was filed, when it was. */
export type Candidate = StillCandidate & { filed?: string };
/** One set of stills. A null candidate's agent has not ended. */
export type StillsSet = Omit<
  ProjectedSet,
  "files" | "sent" | "directions" | "references" | "line" | "candidates"
> & {
  /** The characters whose pictures it was made with. Not there while an older server still runs. */
  characters?: readonly string[];
  /** What each alternate was made with, by its place. */
  styles?: readonly Style[];
  candidates: readonly (Candidate | null)[];
};
export type BakeResult = BakeoffResult;
export interface Lesson {
  corrections: string[];
  reasons: string[];
  diff: string;
  lesson: string;
  replay?: { before: string; after: string; changes: string[] };
}
interface Results {
  "starting-point": { proposal: number };
  "voice-over": { media: Pick<Media, "path"> };
  finalize: { media: Pick<Media, "path">; bleeps: number };
  learn: Lesson;
  stills: { candidates: readonly (Candidate | null)[] };
  video: { media: Pick<Media, "path"> } | { refused: string };
  bakeoff: BakeResult[];
  render: { mov: string; mastered?: string; final?: string; revision: number };
  save: {
    revision: number;
    files: { kind: string; file: string; was: "copied" | "there" }[];
    archived: { from: string; to: string }[];
    /** What is not among them, and why: the finished episode when it has no master of the show as it is. */
    note?: string;
  };
  notes: { chapters: number };
}
export type Kind = keyof Results;
export type Job = {
  type: "job";
  job: string;
  /** The slot it is for, when it is for one. */
  slot?: string;
  /** When it was asked for. Only the list has it. */
  time?: string;
  message?: string;
  progress?: number;
} & (
  | { kind: Kind; state: "running" | "failed" }
  | { [K in Kind]: { kind: K; state: "done"; result: Results[K] } }[Kind]
);
export interface Model {
  id: string;
  name: string;
  provider: string;
  gate:
    | "none"
    | "anti-deception"
    | "needs-permission"
    | "blocks-real-people"
    | "bans-parody"
    | "unknown";
  gateNote: string;
  credits8: number | null;
  /** Not there while an older server still runs. */
  credits10?: number | null;
  credits12: number | null;
  output: string;
}
export interface Ledger {
  creditsPerUsd: number;
  ceilingCredits: number;
  reservedCredits: number;
}
export interface ProposalSummary {
  n: number;
  note: string;
  runner: string;
  createdAt: string;
  frames: number;
  cuts: number;
  segments: number;
}
export interface Proposal {
  n: number;
  note: string;
  decisions: Decision[];
  timeline: Timeline;
}

/** What the browser waits past the server's deadline for Stop, for the answer to be written and to arrive. */
const STOP_ANSWER_MS = 15_000;

export async function request(url: string, options: RequestInit = {}) {
  // The short-form runners have a two-minute deadline. Allow time to return their error.
  const assist = url.startsWith("/api/setup/") || url === "/api/enhance";
  // Stop also closes the WAV and measures it. Allow time to return the last one's error.
  const stop = url.endsWith("/voice-over/stop");
  const deadline = AbortSignal.timeout(
    stop ? STOP_DEADLINE_MS + STOP_ANSWER_MS : assist ? 130000 : 90000,
  );
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const response = await fetch(url, { cache: "no-store", ...options, signal });
  if (!response.ok) {
    const { error }: { error: string } = await response.json();
    throw new Error(error);
  }
  return response;
}

export async function get<T>(url: string): Promise<T> {
  return (await request(url)).json();
}
export async function post<T>(url: string, body: object, options: RequestInit = {}): Promise<T> {
  return (
    await request(url, {
      ...options,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json();
}
export const getState = () => get<State>("/api/state");
/** Undo the last edit, or do it again. */
export const stepHistory = (direction: "undo" | "redo", revision: number) =>
  post<{ state: State; label: string; decision: string | null; kept: string[] }>(
    `/api/${direction}`,
    { revision },
  );
export const getPlace = () => get<Place>("/api/place");
export const withoutPath = (id: string) => `/api/without/${encodeURIComponent(id)}`;
export async function withoutCut(state: State, id: string): Promise<State> {
  const { revision, timeline } = await get<Pick<State, "revision" | "timeline">>(withoutPath(id));
  if (revision !== state.revision) throw Error("The show changed. Play this cut again.");
  return { ...state, timeline, decisions: state.decisions.filter((d) => d.id !== id) };
}
export const getTurns = () => get<Turn[]>("/api/turns");
export const getPeaks = () => get<Peaks>("/api/peaks");
export const save = (revision: number, ops: Op[]) =>
  post<State>("/api/decisions", { revision, ops });

// Match Firefox's pause. Bound only a run of streams the browser gave up on.
const RETRY_MS = 5000;
const REPLACEMENTS_MS_MAX = 120_000;

export type Connection = "retrying" | "stopped" | "back";

export function listen(
  refresh: (revision?: number) => Promise<number>,
  status: (state: Connection) => void,
  job: (event: Job) => void,
  refreshJobs: () => void,
) {
  // Not only when a stream opens: a server that refuses it can still answer this.
  refreshJobs();
  let stream: EventSource | undefined;
  let connection: Connection | undefined;
  let deadline: number | undefined;

  function report(next: Connection) {
    if (connection === next) return;
    connection = next;
    status(next);
  }
  function replace() {
    deadline ??= performance.now() + REPLACEMENTS_MS_MAX;
    connect();
  }
  function refused() {
    stream = undefined;
    // Decide after the attempt, never cancel a scheduled or in-flight try.
    if (deadline !== undefined && performance.now() >= deadline) {
      deadline = undefined;
      report("stopped");
    } else setTimeout(replace, RETRY_MS);
  }
  function connect() {
    assert(stream === undefined, "the page already has an event stream");
    const events = new EventSource("/api/events");
    stream = events;
    let opening: Promise<number> | undefined;
    events.onopen = () => {
      if (stream !== events) return;
      opening = refresh();
      deadline = undefined;
      // What ended while no stream was open is in the list, and nowhere else.
      refreshJobs();
      if (connection === "retrying") report("back");
    };
    events.onerror = () => {
      if (stream !== events) return;
      report("retrying");
      if (events.readyState === EventSource.CLOSED) refused();
      else deadline = undefined;
    };
    // The first revision covers a failed opening read. Live changes need not wait for it.
    async function receiveRevision(revision: number) {
      const snapshot = opening;
      opening = undefined;
      if (snapshot && (await snapshot) >= revision) return;
      if (stream === events) void refresh(revision);
    }
    events.onmessage = (event) => {
      if (stream !== events) return;
      const message: { type: "state"; revision: number } | Job = JSON.parse(event.data);
      if (message.type === "job") job(message);
      else void receiveRevision(message.revision);
    };
  }
  connect();
  return function retry() {
    if (connection !== "stopped") return;
    report("retrying");
    replace();
  };
}
