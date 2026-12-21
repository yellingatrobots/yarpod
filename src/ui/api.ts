import type { Decision, Media, Peaks, Timeline, Turn } from "../core/types.ts";
import type { Op, State } from "./timeline.ts";

export type Candidate = { file: string; reply: string } | { refused: string } | { failed: string };
export type BakeResult = { model: string; seconds: number } & (
  { media: Media } | { refused: string } | { failed: string }
);
export interface Lesson {
  corrections: string[];
  reasons: string[];
  diff: string;
  lesson: string;
  replay?: { before: string; after: string; changes: string[] };
}
interface Results {
  "starting-point": { proposal: number };
  "voice-over": { media: Media };
  finalize: { media: Media; bleeps: number };
  learn: Lesson;
  stills: { candidates: Candidate[] };
  video: { media: Media } | { refused: string };
  bakeoff: BakeResult[];
  render: { mov: string; mastered?: string; revision: number };
}
export type Kind = keyof Results;
export type Job = { type: "job"; job: string; message?: string; progress?: number } & (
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
export interface Setup {
  topic: string;
  bullets: string[];
}

export async function request(url: string, options: RequestInit = {}) {
  // The short-form runners have a two-minute deadline. Allow time to return their error.
  const assist = url.startsWith("/api/setup/") || url === "/api/enhance";
  // Stop also prepares and probes the WAV (15 s + 10 min + 30 s on the server).
  const stop = url.endsWith("/voice-over/stop");
  const deadline = AbortSignal.timeout(stop ? 660000 : assist ? 130000 : 90000);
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
export async function post<T>(url: string, body: object): Promise<T> {
  return (
    await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json();
}
export const getState = () => get<State>("/api/state");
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

export function listen(
  refresh: (revision?: number) => void,
  status: (text: string) => void,
  job: (event: Job) => void,
  refreshJobs: () => void,
) {
  // Start the snapshot before the stream replays earlier completions as live events.
  refreshJobs();
  let reconnecting = false;
  const events = new EventSource("/api/events");
  events.onopen = () => {
    status("");
    refresh();
    if (reconnecting) refreshJobs();
    reconnecting = false;
  };
  events.onerror = () => {
    reconnecting = true;
    status("Connection lost · reconnecting…");
  };
  events.onmessage = (event) => {
    const message: { type: "state"; revision: number } | Job = JSON.parse(event.data);
    if (message.type === "state") refresh(message.revision);
    else job(message);
  };
}
