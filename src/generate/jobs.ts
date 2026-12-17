/**
 * Generation jobs, in memory, so the server can say what is running. Stills
 * and videos run side by side, each kind within its own limit.
 *
 * States: queued → running → done | refused | failed. Nothing else moves.
 */
import { assert } from "../core/assert.ts";

export type JobState = "queued" | "running" | "done" | "failed" | "refused";
export type JobKind = "stills" | "video";

export interface Job {
  readonly id: string;
  readonly kind: JobKind;
  /** What the owner would call it: the model, the slot. */
  readonly label: string;
  readonly state: JobState;
  /** What the work returned, once done or refused. */
  readonly result: unknown;
  /** The model's words, when it refused. */
  readonly words: string | null;
  /** What went wrong, when it failed. */
  readonly error: string | null;
}

/** What a job's work resolves to. A rejection is a failure. */
export interface JobEnd {
  /** The model's words when it refused; null when the work was done. */
  readonly refusedWith: string | null;
  readonly result: unknown;
}

export type JobListener = (job: Job) => void;

/**
 * At once: five Comfy jobs, the Pro plan's limit on parallel workflows; and
 * two sets of stills, each of which is already several Codex runs.
 */
export const JOB_LIMITS: Readonly<Record<JobKind, number>> = { stills: 2, video: 5 };

interface Entry {
  job: Job;
  readonly work: () => Promise<JobEnd>;
  readonly settled: PromiseWithResolvers<Job>;
}

export class Jobs {
  readonly #limits: Readonly<Record<JobKind, number>>;
  readonly #entries = new Map<string, Entry>();
  readonly #listeners = new Set<JobListener>();
  #count = 0;

  constructor(limits: Readonly<Record<JobKind, number>> = JOB_LIMITS) {
    assert(limits.stills >= 1, "at least one set of stills may run");
    assert(limits.video >= 1, "at least one video may run");
    this.#limits = limits;
  }

  /** Queue work. It starts as soon as its kind has room. */
  add(kind: JobKind, label: string, work: () => Promise<JobEnd>): Job {
    this.#count += 1;
    const job: Job = {
      id: `job-${this.#count}`,
      kind,
      label,
      state: "queued",
      result: null,
      words: null,
      error: null,
    };
    this.#entries.set(job.id, { job, work, settled: Promise.withResolvers<Job>() });
    this.#tell(job);
    this.#startNext(kind);
    return job;
  }

  /** Every job, oldest first. */
  list(): Job[] {
    return [...this.#entries.values()].map((entry) => entry.job);
  }

  get(id: string): Job | null {
    return this.#entries.get(id)?.job ?? null;
  }

  /** The job once it is done, refused or failed. */
  settled(id: string): Promise<Job> {
    const entry = this.#entries.get(id);
    assert(entry !== undefined, `job ${id} exists`);
    return entry.settled.promise;
  }

  /** Hear of every change of state. Returns how to stop hearing. */
  subscribe(listener: JobListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #move(entry: Entry, from: JobState, change: Partial<Job> & { state: JobState }): void {
    assert(entry.job.state === from, `job ${entry.job.id} is ${from} before it is ${change.state}`);
    entry.job = { ...entry.job, ...change };
    this.#tell(entry.job);
  }

  #tell(job: Job): void {
    for (const listener of this.#listeners) listener(job);
  }

  #startNext(kind: JobKind): void {
    const ofKind = [...this.#entries.values()].filter((entry) => entry.job.kind === kind);
    let running = ofKind.filter((entry) => entry.job.state === "running").length;
    for (const entry of ofKind) {
      if (running >= this.#limits[kind]) return;
      if (entry.job.state !== "queued") continue;
      running += 1;
      this.#move(entry, "queued", { state: "running" });
      void this.#run(entry);
    }
  }

  async #run(entry: Entry): Promise<void> {
    try {
      const end = await entry.work();
      if (end.refusedWith === null) {
        this.#move(entry, "running", { state: "done", result: end.result });
      } else {
        const change = { state: "refused", result: end.result, words: end.refusedWith } as const;
        this.#move(entry, "running", change);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#move(entry, "running", { state: "failed", error: message });
    }
    entry.settled.resolve(entry.job);
    this.#startNext(entry.job.kind);
  }
}
