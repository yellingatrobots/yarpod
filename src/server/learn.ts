/**
 * Learn as a job: what assist's `learn` command does without `--accept`, with
 * the draft kept in `<state>/lessons/<n>.md` until the owner accepts it.
 * Accepting is the only thing that writes the proposer's instructions.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Correction, EpisodeState, RunnerChoice, Score } from "../assist/index.ts";
import { frameToSeconds } from "../core/time.ts";
import type { Decision, Episode } from "../core/types.ts";
import { RequestError } from "./ops.ts";
import { RUNNERS } from "./requests.ts";
import { isNotWritable, writeWhole, type Store } from "./store.ts";

/** What the server takes from assist's Learn, and the file accepting replaces. */
export interface LearnDeps {
  readonly readState: (
    dir: string,
    episode: Episode,
    parse: (value: unknown, episode: Episode) => Decision[],
  ) => Promise<EpisodeState>;
  readonly correctionsOf: (state: EpisodeState, episode: Episode) => Correction[];
  readonly notesOf: (state: EpisodeState) => string[];
  readonly draftLesson: (
    corrections: readonly Correction[],
    notes: readonly string[],
    instructions: string,
    options?: { runner?: RunnerChoice },
  ) => Promise<{ instructions: string; diff: string; reasons: string[]; log: unknown }>;
  readonly replay: (
    episode: Episode,
    accepted: readonly Decision[],
    instructions: string,
    options?: { runner?: RunnerChoice; proposed?: readonly Decision[] },
  ) => Promise<{ before: Score; after: Score; changes: string[] }>;
  /** `src/assist/instructions/proposer.md`. */
  readonly instructionsPath: string;
}

/** The `result` of a Learn job. `lesson` is empty when no edit was drafted. */
export interface LearnResult {
  readonly corrections: string[];
  readonly reasons: string[];
  readonly diff: string;
  readonly lesson: string;
  readonly replay?: { readonly before: string; readonly after: string; readonly changes: string[] };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// Drafts

export interface Draft {
  readonly n: number;
  /** Where the draft is kept. */
  readonly path: string;
  readonly instructions: string;
  /** The hash of the instructions the draft was made from. */
  readonly base: string;
}

export interface Lessons {
  /** Keep a draft under the next number, above `after` too, which is returned. Never replaces one. */
  add(
    draft: { instructions: string; base: string; createdAt: string },
    after?: number,
  ): Promise<number>;
  /** The draft with this name, or null when there is none. */
  read(name: string): Promise<Draft | null>;
  /** Where the draft with this name is written for the owner to read. */
  pathOf(name: string): string;
}

const DRAFT_NAME = /^[1-9]\d{0,8}$/;
const DRAFT_FILE = /^([1-9]\d{0,8})\.md$/;

export function openLessons(dir: string): Lessons {
  const pathOf = (name: string) => join(dir, `${name}.md`);
  return {
    pathOf,

    async add(draft, after = 0) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      let last = after;
      for (const name of await readdir(dir)) {
        const match = DRAFT_FILE.exec(name);
        if (match !== null) last = Math.max(last, Number(match[1]));
      }
      const n = last + 1;
      // `wx`: a number taken since the listing is an error, never a draft replaced.
      await writeFile(join(dir, `${n}.md`), draft.instructions, { mode: 0o600, flag: "wx" });
      const about = { base: draft.base, createdAt: draft.createdAt };
      await writeFile(join(dir, `${n}.json`), `${JSON.stringify(about)}\n`, {
        mode: 0o600,
        flag: "wx",
      });
      return n;
    },

    async read(name) {
      // Only a draft's number is looked up: no other name reaches the disk.
      if (!DRAFT_NAME.test(name)) return null;
      const draftPath = join(dir, `${name}.md`);
      let instructions: string;
      try {
        instructions = await readFile(draftPath, "utf8");
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      const path = join(dir, `${name}.json`);
      const about: unknown = JSON.parse(await readFile(path, "utf8"));
      if (typeof about !== "object" || about === null || !("base" in about)) {
        throw new Error(`${path} does not say what the draft was made from`);
      }
      if (typeof about.base !== "string") throw new Error(`${path}: base is not a hash`);
      return { n: Number(name), path: draftPath, instructions, base: about.base };
    },
  };
}

/**
 * The drafts with what each holds in the event log. The files are written as
 * well, for the owner to read; a draft of an older yarpod has only its files.
 */
export function lessonsInLog(store: Pick<Store, "events" | "record">, files: Lessons): Lessons {
  return {
    pathOf: (name) => files.pathOf(name),
    async add(draft) {
      const numbers = store
        .events()
        .flatMap(({ type, fields }) =>
          type === "lesson-drafted" && typeof fields.lesson === "number" ? [fields.lesson] : [],
        );
      const lesson = await files.add(draft, Math.max(0, ...numbers));
      await store.record({ type: "lesson-drafted", lesson, ...draft });
      return lesson;
    },
    async read(name) {
      const event = store
        .events()
        .findLast(
          ({ type, fields }) => type === "lesson-drafted" && String(fields.lesson) === name,
        );
      if (event === undefined) return files.read(name);
      const { instructions, base } = event.fields;
      if (typeof instructions !== "string" || typeof base !== "string") {
        throw new Error(`the event log, line ${event.line}: a draft without its text or its base`);
      }
      return { n: Number(name), path: files.pathOf(name), instructions, base };
    },
  };
}

// The job

/**
 * The state as Learn should read it when the log says which proposal was
 * applied: that proposal alone, put whole by one change, so that assist's
 * `correctionsOf` compares with it and has nothing to infer.
 */
export function stateWithApplied(state: EpisodeState, n: number): EpisodeState {
  const applied = state.proposals.find((proposal) => proposal.n === n);
  if (applied === undefined) {
    throw new Error(`the event log says proposal ${n} was applied, and no such proposal is kept`);
  }
  if (applied.decisions.length === 0) throw new Error(`proposal ${n} holds no decisions`);
  return {
    decisions: state.decisions,
    changes: [{ revision: 1, put: applied.decisions.map((decision) => decision.id) }],
    proposals: [applied],
  };
}

/** A score in a few lines, as assist's `learn` command prints it. */
export function scoreText(score: Score): string {
  const seconds = (frames: number) =>
    `${frames >= 0 ? "+" : ""}${frameToSeconds(frames).toFixed(2)} s`;
  const tally = (name: string, { matched, missing, extra }: Score["cuts"]) =>
    `${name}: ${matched} matched, ${missing} missing, ${extra} extra`;
  const cold = score.coldOpen;
  return [
    tally("cuts", score.cuts),
    tally("segments", score.segments),
    `show: start ${seconds(score.showStartFrames)}, end ${seconds(score.showEndFrames)}`,
    `cold open: ${
      typeof cold === "string"
        ? cold
        : `start ${seconds(cold.startFrames)}, end ${seconds(cold.endFrames)}`
    }`,
  ].join("\n");
}

function isRunner(name: string | undefined): name is RunnerChoice {
  return RUNNERS.some((runner) => runner === name);
}

export interface LearnContext {
  readonly episode: Episode;
  /** The episode's state folder. */
  readonly stateDir: string;
  readonly parseDecisions: (value: unknown, episode: Episode) => Decision[];
  readonly lessons: Lessons;
  readonly now: () => Date;
}

export async function runLearn(
  deps: LearnDeps,
  context: LearnContext,
  request: { readonly runner?: RunnerChoice; readonly replay: boolean },
): Promise<LearnResult> {
  const { episode, stateDir } = context;
  const state = await deps.readState(stateDir, episode, context.parseDecisions);
  const appliedNumber = state.applied ?? null;
  const applied =
    appliedNumber === null
      ? undefined
      : state.proposals.find((proposal) => proposal.n === appliedNumber);
  const corrections = deps.correctionsOf(
    appliedNumber === null ? state : stateWithApplied(state, appliedNumber),
    episode,
  );
  const notes = deps.notesOf(state);
  const texts = corrections.map(({ text }) => text);
  if (corrections.length === 0 && notes.length === 0) {
    return { corrections: texts, reasons: [], diff: "", lesson: "" };
  }

  const standing = await readFile(deps.instructionsPath, "utf8");
  const options = request.runner === undefined ? {} : { runner: request.runner };
  const lesson = await deps.draftLesson(corrections, notes, standing, options);
  if (lesson.diff === "") {
    return { corrections: texts, reasons: lesson.reasons, diff: "", lesson: "" };
  }
  const n = await context.lessons.add({
    instructions: lesson.instructions,
    base: sha256(standing),
    createdAt: context.now().toISOString(),
  });
  const result = {
    corrections: texts,
    reasons: lesson.reasons,
    diff: lesson.diff,
    lesson: String(n),
  };
  if (!request.replay) return result;

  // A proposal another model made says nothing about these instructions: the
  // standing ones are then run again, by the same runner as the new ones.
  const by = request.runner ?? (isRunner(applied?.runner) ? applied.runner : undefined);
  const proposed = applied !== undefined && applied.runner === by ? applied.decisions : undefined;
  const replayed = await deps.replay(episode, state.decisions, lesson.instructions, {
    ...(by === undefined ? {} : { runner: by }),
    ...(proposed === undefined ? {} : { proposed }),
  });
  return {
    ...result,
    replay: {
      before: scoreText(replayed.before),
      after: scoreText(replayed.after),
      changes: replayed.changes,
    },
  };
}

/**
 * Replace the proposer's instructions with the named draft; its number is
 * returned. 404 when there is no such draft; 409 when the instructions are no
 * longer the ones it was drafted from, since it would undo what changed them,
 * and 409 when they cannot be written, as when yarpod runs from a built copy.
 */
export async function acceptLesson(
  instructionsPath: string,
  lessons: Lessons,
  name: string,
): Promise<number> {
  const draft = await lessons.read(name);
  if (draft === null) throw new RequestError(404, `there is no draft ${JSON.stringify(name)}`);
  const standing = await readFile(instructionsPath, "utf8");
  if (sha256(standing) !== draft.base) {
    throw new RequestError(
      409,
      `the proposer's instructions have changed since draft ${name} was made; run Learn again`,
    );
  }
  try {
    await writeWhole(instructionsPath, draft.instructions);
  } catch (error) {
    if (!isNotWritable(error)) throw error;
    throw new RequestError(
      409,
      `${instructionsPath} cannot be written: this yarpod runs from a read-only copy of its ` +
        `sources. The draft is kept at ${draft.path}. To accept it, start yarpod from its ` +
        "repository with `nix develop -c pnpm start <episode folder>` and run Learn again",
    );
  }
  return draft.n;
}
