/**
 * The jobs of this run of the server, in memory: work that takes time, told
 * to every listener as it moves and listed for one that connects late.
 *
 * States: running → done | failed. Nothing else moves.
 */
import { assert } from "../core/assert.ts";
import type { JobEvent, JobKind } from "./api.ts";

/** Finished jobs kept for a late listener; the oldest are forgotten first. */
export const JOBS_KEPT_MAX = 200;

export interface JobReport {
  /** From 0 to 1; told once per whole percent, however often it is called. */
  progress(fraction: number): void;
  /** What the job is doing now, in words. */
  message(text: string): void;
  /** Both at once, told once: how far the job is and what it is doing. */
  update(fraction: number, text: string): void;
}

export interface JobOptions {
  /** Whether the job measures its progress: its events then carry `progress`. */
  readonly measured?: boolean;
  /** A name from `name`, or that of a job of an earlier run that is picked up again. */
  readonly job?: string;
  /** The slot it is for. */
  readonly slot?: string;
}

export interface Jobs {
  /** A new job's id, for work that is written down before it starts. */
  name(kind: JobKind): string;
  /** Start work, under a new id unless one is given. What it resolves to is the job's `result`. */
  start(kind: JobKind, work: (report: JobReport) => Promise<unknown>, options?: JobOptions): string;
  /** The id of a job of this kind that is still running, if any. */
  running(kind: JobKind): string | null;
  /** Every job's last event, oldest first. */
  list(): JobEvent[];
}

export function createJobs(options: {
  readonly tell: (event: JobEvent) => void;
  readonly log: (message: string) => void;
  /**
   * Names this run of the server in its jobs' ids, so that a page left open
   * across a restart does not take a new job for one it saw end.
   */
  readonly run?: string;
  /** Whether a job of an earlier run had this id. */
  readonly taken?: (job: string) => boolean;
}): Jobs {
  const last = new Map<string, JobEvent>();
  const counts = new Map<JobKind, number>();

  function move(event: JobEvent): void {
    const before = last.get(event.job);
    assert(before === undefined || before.state === "running", `${event.job} has not ended`);
    last.set(event.job, event);
    options.tell(event);
  }

  function forget(): void {
    for (const [id, event] of last) {
      if (last.size <= JOBS_KEPT_MAX) return;
      if (event.state !== "running") last.delete(id);
    }
  }

  function name(kind: JobKind): string {
    // Ends: each turn is another id, and the log holds only so many.
    for (;;) {
      const count = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, count);
      const job =
        options.run === undefined ? `${kind}-${count}` : `${kind}-${options.run}-${count}`;
      if (options.taken?.(job) !== true) return job;
    }
  }

  return {
    name,

    start(kind, work, { measured = false, job = name(kind), slot } = {}) {
      const base = { type: "job", job, kind, ...(slot === undefined ? {} : { slot }) } as const;
      assert(last.get(job)?.state !== "running", `${job} does not run twice at once`);
      let percent = 0;
      let words: string | undefined;
      const running = (): JobEvent => ({
        ...base,
        state: "running",
        ...(measured ? { progress: percent / 100 } : {}),
        ...(words === undefined ? {} : { message: words }),
      });
      move(running());
      /** Whether the job got further: it never goes back. */
      function further(fraction: number): boolean {
        const next = Math.floor(Math.min(Math.max(fraction, 0), 1) * 100);
        if (!measured || next <= percent) return false;
        percent = next;
        return true;
      }
      const report: JobReport = {
        progress(fraction) {
          if (further(fraction)) move(running());
        },
        message(text) {
          words = text;
          move(running());
        },
        update(fraction, text) {
          further(fraction);
          words = text;
          move(running());
        },
      };
      // The work starts on a later turn, so the caller has the id before any of it runs.
      void Promise.resolve()
        .then(() => work(report))
        .then(
          (result) =>
            move({ ...base, state: "done", ...(measured ? { progress: 1 } : {}), result }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            options.log(
              `${job} failed: ${error instanceof Error ? (error.stack ?? message) : message}`,
            );
            move({ ...base, state: "failed", message });
          },
        )
        .then(forget);
      return job;
    },

    running(kind) {
      for (const event of last.values()) {
        if (event.kind === kind && event.state === "running") return event.job;
      }
      return null;
    },

    list() {
      return [...last.values()];
    },
  };
}
