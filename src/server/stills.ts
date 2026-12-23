/**
 * The sets of stills of this episode, as the page shows them: for each slot
 * and each kind of art the newest set, with one place per alternate that is
 * empty until that alternate's agent ends. A set of this run is kept in
 * memory as it moves. A set of an earlier run is read from the event log,
 * which has a line for every set that ended, so a page that is loaded again
 * and a server that is started again both still show the pictures.
 */
import { readFile, stat } from "node:fs/promises";
import { assert } from "../core/assert.ts";
import type { StillCandidate, StillsTarget, StillsView } from "./api.ts";
import { ART_KINDS } from "./art.ts";

/** One set of this run, as its job moves it. */
export interface StillSet {
  /** Its turn came: its agents were started. */
  started(): void;
  /** One alternate's agent ended. */
  settled(index: number, candidate: StillCandidate): void;
  /** Every agent ended. */
  done(candidates: readonly StillCandidate[]): void;
  /** The set as a whole broke. `candidates` are given when every agent had ended before it did. */
  failed(error: string, candidates?: readonly StillCandidate[]): void;
  /** How many alternates have ended. */
  readonly ended: number;
}

export interface StillSets {
  /** Whether a set for this target is still waiting or being made. */
  busy(target: StillsTarget): boolean;
  /** A new set for a target, shown in place of the one before it. */
  begin(set: {
    readonly for: StillsTarget;
    readonly job: string;
    readonly prompt: string;
    readonly count: number;
  }): StillSet;
  /** The newest set of every target, those of earlier runs included. */
  list(): Promise<StillsView[]>;
}

function keyOf(target: StillsTarget): string {
  return "slot" in target ? `slot:${target.slot}` : `art:${target.art}`;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function targetOf(value: unknown): StillsTarget | null {
  if (!isRecord(value)) return null;
  if (typeof value.slot === "string") return { slot: value.slot };
  const art = ART_KINDS.find((kind) => kind === value.art);
  return art === undefined ? null : { art };
}

function candidateOf(value: unknown): StillCandidate | null {
  if (!isRecord(value)) return null;
  if (typeof value.file === "string" && typeof value.reply === "string") {
    return { file: value.file, reply: value.reply };
  }
  if (typeof value.refused === "string") return { refused: value.refused };
  if (typeof value.failed === "string") return { failed: value.failed };
  return null;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (error instanceof Error && "code" in error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    }
    throw error;
  }
}

/** A picture that was since removed is said to be gone, not shown as a broken image. */
async function present(candidate: StillCandidate): Promise<StillCandidate> {
  if (!("file" in candidate) || (await isFile(candidate.file))) return candidate;
  return { failed: `its picture is no longer at ${candidate.file}` };
}

/**
 * The newest set that ended with candidates, for each target, from the event
 * log. A line that is not JSON is the known mark of a write that a full disk
 * cut short: it is reported and passed over. A `stills` line that is JSON and
 * does not say what a stills line says is an error.
 */
export async function stillsInLog(
  eventsPath: string,
  log: (message: string) => void,
): Promise<Map<string, StillsView>> {
  const sets = new Map<string, StillsView>();
  let text: string;
  try {
    text = await readFile(eventsPath, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return sets;
    throw error;
  }
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue;
    const where = `${eventsPath} line ${index + 1}`;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      log(`${where} is not JSON: passed over while reading the stills`);
      continue;
    }
    if (!isRecord(event) || event.type !== "stills" || "error" in event) continue;
    const target = targetOf(event.for);
    const { job, prompt, time, candidates } = event;
    if (
      target === null ||
      typeof job !== "string" ||
      typeof prompt !== "string" ||
      typeof time !== "string" ||
      !Array.isArray(candidates)
    ) {
      throw new Error(
        `${where}: a stills line without its target, job, prompt, time or candidates`,
      );
    }
    const read = candidates.map(candidateOf);
    const known = read.filter((candidate) => candidate !== null);
    if (known.length !== read.length) throw new Error(`${where}: a candidate of no known kind`);
    sets.set(keyOf(target), {
      for: target,
      job,
      state: "done",
      prompt,
      time,
      candidates: await Promise.all(known.map(present)),
    });
  }
  return sets;
}

export function createStillSets(options: {
  /** The episode's `events.jsonl`. */
  readonly eventsPath: string;
  readonly now: () => Date;
  readonly log: (message: string) => void;
}): StillSets {
  const current = new Map<string, StillsView>();
  let earlier: Promise<Map<string, StillsView>> | undefined;

  function fromLog(): Promise<Map<string, StillsView>> {
    if (earlier === undefined) {
      const reading = stillsInLog(options.eventsPath, options.log);
      earlier = reading;
      // A failed read is told to whoever asked and not kept: the next request reads again.
      reading.catch(() => {
        if (earlier === reading) earlier = undefined;
      });
    }
    return earlier;
  }

  function busy(target: StillsTarget): boolean {
    const state = current.get(keyOf(target))?.state;
    return state === "waiting" || state === "running";
  }

  return {
    busy,

    begin(set) {
      assert(Number.isInteger(set.count) && set.count >= 1, "a set has at least one alternate");
      const key = keyOf(set.for);
      assert(!busy(set.for), `the stills of ${key} are not being made twice at once`);
      let view: StillsView = {
        for: set.for,
        job: set.job,
        state: "waiting",
        prompt: set.prompt,
        time: options.now().toISOString(),
        candidates: Array.from({ length: set.count }, () => null),
      };
      current.set(key, view);
      /** A set that a newer one replaced, or that ended, moves no more. */
      function move(next: Partial<StillsView>): void {
        assert(current.get(key) === view, `${set.job} is still the set shown for ${key}`);
        assert(view.state === "waiting" || view.state === "running", `${set.job} has not ended`);
        view = { ...view, ...next };
        current.set(key, view);
      }
      return {
        started: () => move({ state: "running" }),
        settled(index, candidate) {
          assert(view.candidates[index] === null, `alternate ${index} of ${set.job} ends once`);
          move({ candidates: view.candidates.with(index, candidate) });
        },
        done(candidates) {
          assert(candidates.length === set.count, `${set.job} ends with one candidate for each`);
          move({ state: "done", candidates });
        },
        failed: (error, candidates) =>
          move({ state: "failed", error, ...(candidates === undefined ? {} : { candidates }) }),
        get ended() {
          return view.candidates.filter((candidate) => candidate !== null).length;
        },
      };
    },

    async list() {
      const sets = new Map(await fromLog());
      for (const [key, view] of current) sets.set(key, view);
      return [...sets.values()];
    },
  };
}
