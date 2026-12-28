/**
 * All work that takes time, as a projection of the event log (ADR 0006): what
 * the Jobs tray lists, and what a server that starts has to go on with.
 *
 * Every kind has the same life: `<kind>-requested` with all that was asked,
 * events of its own as it goes, and `<kind>-ended` with its result or its
 * error, or `<kind>-interrupted` when it could not be gone on with.
 */
import { EventError, replayEvents, type StoredEvent } from "./events.ts";
import { projectBakeoffs, projectStills, projectVideos, stillsEnded } from "./generation.ts";

export const WORK_KINDS = [
  "starting-point",
  "stills",
  "video",
  "bakeoff",
  "render",
  "voice-over",
  "finalize",
  "learn",
  "save",
  "notes",
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export interface Work {
  readonly job: string;
  readonly kind: WorkKind;
  readonly state: "running" | "done" | "failed";
  /** When it was asked for. Of work in events from before 2026-12-23: when it ended. */
  readonly time: string;
  /** The slot it is for, when it is for one, as it was called when it was asked for. */
  readonly slot?: string;
  /** The line of the event that asked for it: its slot is followed from there. */
  readonly line: number;
  readonly message?: string;
  readonly progress?: number;
  readonly result?: unknown;
  /** The fields of its request, and its events since. Empty for what is generated. */
  readonly request: StoredEvent["fields"];
  readonly steps: readonly StoredEvent[];
}

/** The kinds whose events are read here. What is generated has projections of its own. */
const PLAIN = WORK_KINDS.filter(
  (kind) => kind !== "stills" && kind !== "video" && kind !== "bakeoff",
);

export const STALLED_NEXT =
  "It is paid for and not lost: the next start of yarpod goes on with it.";

function textOf(fields: StoredEvent["fields"], name: string): string {
  const value = fields[name];
  if (typeof value !== "string") throw new EventError(`its ${name} is not text`);
  return value;
}

/** The one event that work had before 2026-12-23, written when it ended. */
function endedBefore({ type, fields, line }: StoredEvent): Work | null {
  const ended = (kind: WorkKind, result: () => unknown): Work => {
    const error = fields.error;
    return {
      job: typeof fields.job === "string" ? fields.job : `${kind}@${line}`,
      kind,
      time: textOf(fields, "time"),
      line,
      ...(typeof fields.slot === "string" ? { slot: fields.slot } : {}),
      ...(typeof error === "string"
        ? { state: "failed", message: error }
        : { state: "done", result: result() }),
      request: {},
      steps: [],
    };
  };
  switch (type) {
    case "proposer":
      return ended("starting-point", () => ({ proposal: fields.proposal }));
    case "rendered":
      return ended("render", () => ({
        mov: fields.mov,
        revision: fields.revision,
        ...(fields.mastered === undefined ? {} : { mastered: fields.mastered }),
      }));
    case "voice-over":
      return ended("voice-over", () => ({ media: { path: fields.file } }));
    case "voice-over-finalized":
      return ended("finalize", () => ({ media: { path: fields.file }, bleeps: fields.bleeps }));
    default:
      return null;
  }
}

function plainWork(events: readonly StoredEvent[]): Work[] {
  const works = new Map<string, Work>();
  const kindOf = new Map<string, readonly [WorkKind, string]>();
  for (const kind of PLAIN) {
    for (const step of ["requested", "ended", "interrupted"]) {
      kindOf.set(`${kind}-${step}`, [kind, step]);
    }
  }
  replayEvents(events, (event) => {
    const { type, fields, line } = event;
    const before = endedBefore(event);
    if (before !== null) {
      const job = works.has(before.job) ? `${before.job}@${line}` : before.job;
      works.set(job, { ...before, job });
      return;
    }
    const [kind, step] = kindOf.get(type) ?? [];
    if (kind !== undefined && step === "requested") {
      const job = textOf(fields, "job");
      if (works.has(job)) throw new EventError(`${job} was already asked for`);
      const slot = typeof fields.slot === "string" ? { slot: fields.slot } : {};
      const time = textOf(fields, "time");
      works.set(job, {
        job,
        kind,
        state: "running",
        time,
        line,
        ...slot,
        request: fields,
        steps: [],
      });
      return;
    }
    const work = typeof fields.job === "string" ? works.get(fields.job) : undefined;
    if (kind === undefined) {
      // A step of its own, such as `bakeoff-submitted`.
      if (work !== undefined && type.startsWith(`${work.kind}-`)) {
        if (work.state !== "running") throw new EventError(`${work.job} has already ended`);
        works.set(work.job, { ...work, steps: [...work.steps, event] });
      }
      return;
    }
    if (work === undefined) throw new EventError(`${String(fields.job)} was not asked for`);
    if (work.state !== "running") throw new EventError(`${work.job} has already ended`);
    if (step === "interrupted") {
      works.set(work.job, { ...work, state: "failed", message: textOf(fields, "reason") });
    } else if (fields.error !== undefined) {
      works.set(work.job, { ...work, state: "failed", message: textOf(fields, "error") });
    } else {
      works.set(work.job, { ...work, state: "done", result: fields.result });
    }
  });
  return [...works.values()];
}

const NO_REQUEST = { request: {}, steps: [] } as const;

function stillsWork(events: readonly StoredEvent[]): Work[] {
  return projectStills(events).map((set): Work => {
    const { job, time, line, candidates } = set;
    const slot = "slot" in set.for ? { slot: set.for.slot } : {};
    const base = { job, kind: "stills", time, line, ...slot, ...NO_REQUEST } as const;
    if (set.state === "done") return { ...base, state: "done", result: { candidates } };
    if (stillsEnded(set)) {
      return { ...base, state: "failed", message: set.error ?? "The stills were interrupted." };
    }
    const ended = candidates.filter((candidate) => candidate !== null).length;
    return { ...base, state: "running", progress: ended / candidates.length };
  });
}

function videoWork(events: readonly StoredEvent[]): Work[] {
  return projectVideos(events).map((video): Work => {
    const { job, time, line, slot, outcome, stalled } = video;
    const base = { job, kind: "video", time, line, slot, ...NO_REQUEST } as const;
    if (outcome === null) {
      if (stalled === null) return { ...base, state: "running" };
      return { ...base, state: "failed", message: `${stalled}. ${STALLED_NEXT}` };
    }
    if ("failed" in outcome) return { ...base, state: "failed", message: outcome.failed };
    const result = "refused" in outcome ? outcome : { media: { path: outcome.file } };
    return { ...base, state: "done", result };
  });
}

function bakeoffWork(events: readonly StoredEvent[]): Work[] {
  return projectBakeoffs(events).map((bakeoff): Work => {
    const { job, time, line, entries, state, error = "The bake-off failed." } = bakeoff;
    const slot = bakeoff.slot === null ? {} : { slot: bakeoff.slot };
    const base = { job, kind: "bakeoff", time, line, ...slot, ...NO_REQUEST } as const;
    if (state === "failed") return { ...base, state, message: error };
    const result = entries.flatMap((entry) => (entry.result === null ? [] : [entry.result]));
    if (state === "done") return { ...base, state, result };
    const stalled = entries.flatMap(({ model, stalled: why }) =>
      why === null ? [] : [`${model}: ${why}`],
    );
    if (stalled.length === 0) return { ...base, state: "running" };
    return { ...base, state: "failed", message: `${stalled.join("; ")}. ${STALLED_NEXT}` };
  });
}

/** Every job there ever was in this episode, in the order they were asked for. */
export function projectWork(events: readonly StoredEvent[]): Work[] {
  const all = [
    ...plainWork(events),
    ...stillsWork(events),
    ...videoWork(events),
    ...bakeoffWork(events),
  ];
  return all.toSorted((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}
