/**
 * Learn: what the owner changed after a proposal becomes a drafted edit to the
 * proposer's standing instructions. Nothing here writes that file; the caller
 * does, on the owner's yes.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CHANGE,
  decodeLog,
  EPISODE_STARTED,
  EventError,
  hasStart,
  parseDecisions,
  projectDecisions,
  readEvents,
  type StoredEvent,
} from "../core/index.ts";
import { FRAME_RATE, frameToSeconds, timecode, type Frame, type Range } from "../core/time.ts";
import type { CutDecision, Decision, Episode, SegmentDecision } from "../core/types.ts";
import { conversation, type Conversation } from "./conversation.ts";
import { propose } from "./proposer.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { isObject, object } from "./schema.ts";
import { line, plainText } from "./text.ts";

// The state folder, as Learn reads it

export interface StoredProposal {
  readonly n: number;
  /** The owner's note for that run; empty when he gave none. */
  readonly note: string;
  /** The runner that made it, when its log says. */
  readonly runner?: string;
  readonly decisions: readonly Decision[];
}

/** One line of `events.jsonl`: the ids its ops put. */
export interface StoredChange {
  readonly revision: number;
  readonly put: readonly string[];
}

export interface EpisodeState {
  /** The decisions as they stand. */
  readonly decisions: readonly Decision[];
  /** In the order they were accepted. */
  readonly changes: readonly StoredChange[];
  /** Last proposal-applied event. Older logs only recorded the decision ids. */
  readonly applied?: number;
  readonly proposals: readonly StoredProposal[];
}

type Parse = (value: unknown, episode: Episode) => Decision[];

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON: ${String(error)}`, { cause: error });
  }
}

function changeOf(value: unknown, where: string): StoredChange {
  if (!isObject(value) || !Number.isInteger(value.revision) || !Array.isArray(value.ops)) {
    throw new Error(`${where}: not a change with a revision and ops`);
  }
  const put: string[] = [];
  for (const op of value.ops) {
    if (!isObject(op) || (op.op !== "put" && op.op !== "remove")) {
      throw new Error(`${where}: unknown op`);
    }
    if (op.op === "remove") continue;
    if (!isObject(op.decision) || typeof op.decision.id !== "string") {
      throw new Error(`${where}: a put without a decision id`);
    }
    put.push(op.decision.id);
  }
  return { revision: Number(value.revision), put };
}

function noteOf(value: Record<string, unknown>, where: string): string {
  if (typeof value.note === "string") return value.note.trim();
  if (value.note !== undefined && value.note !== null) throw new Error(`${where}: invalid note`);
  // Runs stored before the note had a field of its own carry it in the prompt.
  const log = value.log;
  const prompt = isObject(log) && isObject(log.prompt) ? log.prompt.user : undefined;
  if (typeof prompt !== "string") return "";
  return /^Owner's note: (.*)$/m.exec(prompt)?.[1]?.trim() ?? "";
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * The events of an episode's log and the decisions they give (ADR 0006), or
 * those of `decisions.json` when the log does not say where they begin.
 * An event whose write did not finish is left out: its writer may still be at
 * it.
 */
export async function readDecisions(
  dir: string,
  episode: Episode,
  parse: Parse,
): Promise<{ readonly decisions: Decision[]; readonly events: readonly StoredEvent[] }> {
  const path = join(dir, "events.jsonl");
  let bytes: Uint8Array = new Uint8Array();
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  try {
    const { events } = readEvents(decodeLog(bytes).text);
    const projection = hasStart(events) ? projectDecisions(events, []) : null;
    if (projection !== null) return { decisions: parse(projection.decisions, episode), events };
    // The log of an older yarpod, which kept the last change it accepted here.
    const saved = await readJson(join(dir, "decisions.json"));
    if (!isObject(saved)) throw new Error(`${dir}/decisions.json is not an object`);
    return { decisions: parse(saved.decisions, episode), events };
  } catch (error) {
    if (error instanceof EventError) throw new Error(`${path} ${error.message}`, { cause: error });
    throw error;
  }
}

async function namesIn(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** What each run proposed, by its number. */
async function readProposals(
  dir: string,
  events: readonly StoredEvent[],
  parse: (value: unknown) => Decision[],
): Promise<StoredProposal[]> {
  // What a run proposed is in the log. One of an older yarpod has only its file.
  const proposals: StoredProposal[] = [];
  for (const { type, fields, line } of events) {
    if (type !== "proposal-made") continue;
    const { n, note, runner } = fields;
    if (typeof n !== "number" || typeof note !== "string" || typeof runner !== "string") {
      throw new Error(`${dir}/events.jsonl line ${line}: a proposal without its number or note`);
    }
    proposals.push({ n, note: note.trim(), runner, decisions: parse(fields.decisions) });
  }
  const inLog = new Set(proposals.map(({ n }) => n));
  const folder = join(dir, "proposals");
  for (const name of await namesIn(folder)) {
    if (!/^\d+\.json$/.test(name) || inLog.has(Number.parseInt(name, 10))) continue;
    const path = join(folder, name);
    const value = await readJson(path);
    if (!isObject(value)) throw new Error(`${path} is not an object`);
    const runner = value.runner ?? (isObject(value.log) ? value.log.runner : undefined);
    proposals.push({
      n: Number.parseInt(name, 10),
      note: noteOf(value, path),
      ...(typeof runner === "string" ? { runner } : {}),
      decisions: parse(value.decisions),
    });
  }
  proposals.sort((a, b) => a.n - b.n);
  return proposals;
}

/** Read an episode's state folder. `parse` is core's `parseDecisions`. */
export async function readState(
  dir: string,
  episode: Episode,
  parse: Parse,
): Promise<EpisodeState> {
  const { decisions, events } = await readDecisions(dir, episode, parse);

  const changes: StoredChange[] = [];
  let applied: number | undefined;
  /** What was applied before and after each change that applied a proposal, for when it is undone. */
  const applications = new Map<unknown, { before: number | undefined; after: number }>();
  for (const { type, fields, line } of events) {
    const where = `${dir}/events.jsonl line ${line}`;
    if (type === CHANGE) {
      const change = changeOf(fields, where);
      // Of two changes under one revision, the first was refused after it was written.
      if (changes.at(-1)?.revision === change.revision) changes.pop();
      changes.push(change);
      // The change says itself which proposal it applied. In older logs an event after it does.
      if (Number.isSafeInteger(fields.proposal)) {
        const after = Number(fields.proposal);
        applications.set(fields.revision, { before: applied, after });
        applied = after;
      }
      const undone = applications.get(fields.undoes);
      if (undone !== undefined) applied = undone.before;
      applied = applications.get(fields.redoes)?.after ?? applied;
    }
    // The history begins here: a later change before it was never accepted.
    if (type === EPISODE_STARTED) {
      while ((changes.at(-1)?.revision ?? 0) > Number(fields.revision)) changes.pop();
    }
    if (type === "proposal-applied") {
      if (!Number.isSafeInteger(fields.proposal) || Number(fields.proposal) < 1) {
        throw new Error(`${where}: invalid applied proposal number`);
      }
      applied = Number(fields.proposal);
    }
  }

  const proposals = await readProposals(dir, events, (value) => parse(value, episode));
  return { decisions, changes, proposals, applied };
}

/** The owner's notes to the proposer on this episode, oldest first. */
export function notesOf(state: EpisodeState): string[] {
  return state.proposals.flatMap(({ note }) => (note ? [note] : []));
}

/** An explicit application wins even if a later run reused every decision id. */
export function appliedProposal(state: EpisodeState): StoredProposal {
  if (state.applied !== undefined) {
    const proposal = state.proposals.find(({ n }) => n === state.applied);
    if (!proposal) throw new Error(`Applied proposal ${state.applied} is missing`);
    return proposal;
  }
  // Legacy logs: guess the largest proposal put whole by the latest such change.
  // Carried slots can put extra ids; equally good matches favour the later run.
  let applied: StoredProposal | undefined;
  for (const change of state.changes) {
    const put = new Set(change.put);
    let match: StoredProposal | undefined;
    for (const proposal of state.proposals) {
      const { decisions } = proposal;
      if (!decisions.length || !decisions.every(({ id }) => put.has(id))) continue;
      if (!match || decisions.length >= match.decisions.length) match = proposal;
    }
    if (match) applied = match;
  }
  if (!applied) throw new Error("No proposal was applied to this episode; nothing to learn from");
  return applied;
}

// Comparing two sets of decisions

export interface Correction {
  readonly kind: "removed" | "added" | "moved" | "retitled";
  readonly decision: "show" | "coldOpen" | "segment" | "cut";
  /** The id in the proposal, or of the added decision. */
  readonly id: string;
  /** For a move, how far. */
  readonly frames?: Frame;
  /** One line for a model and a person. */
  readonly text: string;
}

/** A moved segment keeps its topic; farther than this it is another segment. */
const SEGMENT_PAIR_FRAMES: Frame = 60 * FRAME_RATE;
/** A proposal's cut or segment within this of an accepted one counts as the same. */
export const SCORE_TOLERANCE_FRAMES: Frame = 2 * FRAME_RATE;
const QUOTE_WORDS = 12;

interface Paired<T> {
  pairs: [T, T][];
  /** In `from` only. */
  removed: T[];
  /** In `to` only. */
  added: T[];
}

/** One to one: by id when asked, then nearest first among those `distance` allows. */
function pair<T extends { readonly id: string }>(
  from: readonly T[],
  to: readonly T[],
  distance: (a: T, b: T) => number | null,
  byId: boolean,
): Paired<T> {
  const pairs: [T, T][] = [];
  const left = new Set(from.keys());
  const right = new Set(to.keys());
  if (byId) {
    for (const [i, a] of from.entries()) {
      const j = to.findIndex((b, index) => right.has(index) && b.id === a.id);
      if (j < 0) continue;
      pairs.push([a, to[j]!]);
      left.delete(i);
      right.delete(j);
    }
  }
  const candidates: { i: number; j: number; d: number }[] = [];
  for (const i of left) {
    for (const j of right) {
      const d = distance(from[i]!, to[j]!);
      if (d !== null) candidates.push({ i, j, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const { i, j } of candidates) {
    if (!left.has(i) || !right.has(j)) continue;
    pairs.push([from[i]!, to[j]!]);
    left.delete(i);
    right.delete(j);
  }
  return {
    pairs,
    removed: [...left].map((i) => from[i]!),
    added: [...right].map((j) => to[j]!),
  };
}

function clock(frame: Frame): string {
  return timecode(frame).slice(0, -3);
}

function span({ start, end }: Range): string {
  return `${clock(start)} to ${clock(end)}`;
}

function shift(from: Frame, to: Frame): string {
  const amount = Math.abs(frameToSeconds(to - from)).toFixed(2);
  return `${amount} s ${to < from ? "earlier" : "later"}, from ${clock(from)} to ${clock(to)}`;
}

function why(decision: Decision): string {
  if (!decision.reason) return "";
  return ` (${decision.origin === "proposer" ? "the proposer's reason" : "his reason"}: ${line(decision.reason)})`;
}

type SpokenWord = { text: string; start: Frame };

class Words {
  /** Turn by turn, so that two hosts talking at once read as two phrases. */
  readonly words: SpokenWord[];
  constructor(talk: Conversation) {
    this.words = talk.turns.flatMap((turn) =>
      turn.words.map(({ text, range }) => ({ text, start: range.start })),
    );
  }

  static quote(words: readonly SpokenWord[]): string {
    if (!words.length) return "nothing";
    const texts = words.map((word) => line(word.text));
    const shown =
      texts.length <= 2 * QUOTE_WORDS
        ? texts
        : [...texts.slice(0, QUOTE_WORDS), "…", ...texts.slice(-QUOTE_WORDS)];
    return `“${shown.join(" ")}”`;
  }

  /** The words that start inside the range; a long stretch by its two ends. */
  within({ start, end }: Range): string {
    return Words.quote(this.words.filter((word) => word.start >= start && word.start < end));
  }

  from(frame: Frame): string {
    const first = this.words.findIndex((word) => word.start >= frame);
    return Words.quote(first < 0 ? [] : this.words.slice(first, first + QUOTE_WORDS));
  }

  until(frame: Frame): string {
    return Words.quote(this.words.filter((word) => word.start < frame).slice(-QUOTE_WORDS));
  }
}

function between(a: Frame, b: Frame): Range {
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

/** The two edges of a range that moved, each as its own line. */
function edgeMoves(
  name: string,
  from: Range,
  to: Range,
  words: Words,
  /** What a range of this kind does to the words in it. */
  inside: "cut" | "kept",
): { text: string; frames: Frame }[] {
  const outside = inside === "cut" ? "kept" : "cut";
  const moves: { text: string; frames: Frame }[] = [];
  if (to.start !== from.start) {
    const grows = to.start < from.start;
    const text = `moved the start of ${name} ${shift(from.start, to.start)}; now ${grows ? inside : outside}: ${words.within(between(from.start, to.start))}`;
    moves.push({ text, frames: Math.abs(to.start - from.start) });
  }
  if (to.end !== from.end) {
    const grows = to.end > from.end;
    const text = `moved the end of ${name} ${shift(from.end, to.end)}; now ${grows ? inside : outside}: ${words.within(between(from.end, to.end))}`;
    moves.push({ text, frames: Math.abs(to.end - from.end) });
  }
  return moves;
}

function single<K extends "show" | "coldOpen">(decisions: readonly Decision[], kind: K) {
  return decisions.find((d): d is Extract<Decision, { kind: K }> => d.kind === kind);
}

function cutDistance(a: CutDecision, b: CutDecision): number {
  return Math.abs(a.range.start - b.range.start) + Math.abs(a.range.end - b.range.end);
}

/** What turns `from` into `to`, for the four kinds of decision a proposer makes. */
export function differences(
  from: readonly Decision[],
  to: readonly Decision[],
  talk: Conversation,
): Correction[] {
  const words = new Words(talk);
  const found: Correction[] = [];

  for (const [kind, name] of [
    ["coldOpen", "the cold open"],
    ["show", "the show"],
  ] as const) {
    const a = single(from, kind);
    const b = single(to, kind);
    if (a && b) {
      for (const move of edgeMoves(name, a.range, b.range, words, "kept")) {
        found.push({ kind: "moved", decision: kind, id: a.id, ...move });
      }
    } else if (a) {
      const text = `removed ${name} of ${span(a.range)}${why(a)}`;
      found.push({ kind: "removed", decision: kind, id: a.id, text });
    } else if (b) {
      const text = `added ${name} of ${span(b.range)}${why(b)}: ${words.within(b.range)}`;
      found.push({ kind: "added", decision: kind, id: b.id, text });
    }
  }

  const segments = pair(
    from.filter((d) => d.kind === "segment"),
    to.filter((d) => d.kind === "segment"),
    (a, b) => (Math.abs(a.at - b.at) <= SEGMENT_PAIR_FRAMES ? Math.abs(a.at - b.at) : null),
    true,
  );
  for (const [a, b] of segments.pairs) {
    if (a.at !== b.at) {
      const text = `moved the segment “${line(a.title)}” ${shift(a.at, b.at)}; it now starts before: ${words.from(b.at)}`;
      found.push({
        kind: "moved",
        decision: "segment",
        id: a.id,
        text,
        frames: Math.abs(b.at - a.at),
      });
    }
    if (a.title !== b.title) {
      const text = `retitled the segment at ${clock(b.at)} from “${line(a.title)}” to “${line(b.title)}”`;
      found.push({ kind: "retitled", decision: "segment", id: a.id, text });
    }
  }
  for (const a of segments.removed) {
    const text = `removed the segment “${line(a.title)}” at ${clock(a.at)}${why(a)}; it started before: ${words.from(a.at)}`;
    found.push({ kind: "removed", decision: "segment", id: a.id, text });
  }
  for (const b of segments.added) {
    const text = `added a segment “${line(b.title)}” at ${clock(b.at)}${why(b)}; after: ${words.until(b.at)} and before: ${words.from(b.at)}`;
    found.push({ kind: "added", decision: "segment", id: b.id, text });
  }

  const cuts = pair(
    from.filter((d) => d.kind === "cut"),
    to.filter((d) => d.kind === "cut"),
    (a, b) =>
      Math.max(a.range.start, b.range.start) < Math.min(a.range.end, b.range.end)
        ? cutDistance(a, b)
        : null,
    true,
  );
  for (const [a, b] of cuts.pairs) {
    const name = `the ${a.certainty} cut of ${span(a.range)}`;
    for (const move of edgeMoves(name, a.range, b.range, words, "cut")) {
      found.push({ kind: "moved", decision: "cut", id: a.id, ...move });
    }
  }
  for (const a of cuts.removed) {
    const text = `removed the ${a.certainty} cut of ${span(a.range)}${why(a)}; now kept: ${words.within(a.range)}`;
    found.push({ kind: "removed", decision: "cut", id: a.id, text });
  }
  for (const b of cuts.added) {
    const length = frameToSeconds(b.range.end - b.range.start).toFixed(1);
    const text = `added a cut of ${span(b.range)} (${length} s)${why(b)}; now cut: ${words.within(b.range)}`;
    found.push({ kind: "added", decision: "cut", id: b.id, text });
  }
  return found;
}

/** What the owner changed after the last applied proposal, in words a model and a person can read. */
export function correctionsOf(state: EpisodeState, episode: Episode): Correction[] {
  return differences(appliedProposal(state).decisions, state.decisions, conversation(episode));
}

// The diff

export interface LineOp {
  readonly tag: " " | "-" | "+";
  readonly line: string;
}

/** Bounds the table below: an instruction file is tens of lines. */
const DIFF_CELLS_MAX = 4_000_000;

/** A shortest edit from one list of lines to the other. */
export function lineOps(before: readonly string[], after: readonly string[]): LineOp[] {
  const rows = before.length;
  const columns = after.length;
  if (rows * columns > DIFF_CELLS_MAX) throw new Error("Text too long to diff");
  // common[i][j]: the longest common subsequence of before[i..] and after[j..].
  const common = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      common[i]![j] =
        before[i] === after[j]
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const ops: LineOp[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && before[i] === after[j]) {
      ops.push({ tag: " ", line: before[i]! });
      i++;
      j++;
    } else if (i < rows && (j === columns || common[i + 1]![j]! >= common[i]![j + 1]!)) {
      ops.push({ tag: "-", line: before[i++]! });
    } else {
      ops.push({ tag: "+", line: after[j++]! });
    }
  }
  return ops;
}

const DIFF_CONTEXT_LINES = 3;

function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** A unified diff of two texts, by line; empty when they are the same. */
export function diffOf(before: string, after: string, name = "proposer.md"): string {
  const ops = lineOps(linesOf(before), linesOf(after));
  if (ops.every((op) => op.tag === " ")) return "";
  const shown = ops.map(() => false);
  for (const [index, op] of ops.entries()) {
    if (op.tag === " ") continue;
    const first = Math.max(0, index - DIFF_CONTEXT_LINES);
    const last = Math.min(ops.length - 1, index + DIFF_CONTEXT_LINES);
    for (let k = first; k <= last; k++) shown[k] = true;
  }
  const out = [`--- ${name}`, `+++ ${name} (proposed)`];
  let beforeLine = 1;
  let afterLine = 1;
  let hunk: { beforeStart: number; afterStart: number; lines: LineOp[] } | null = null;
  const flush = () => {
    if (!hunk) return;
    const beforeCount = hunk.lines.filter((op) => op.tag !== "+").length;
    const afterCount = hunk.lines.filter((op) => op.tag !== "-").length;
    out.push(`@@ -${hunk.beforeStart},${beforeCount} +${hunk.afterStart},${afterCount} @@`);
    out.push(...hunk.lines.map((op) => `${op.tag}${op.line}`));
    hunk = null;
  };
  for (const [index, op] of ops.entries()) {
    if (shown[index]) {
      hunk ??= { beforeStart: beforeLine, afterStart: afterLine, lines: [] };
      hunk.lines.push(op);
    } else {
      flush();
    }
    if (op.tag !== "+") beforeLine++;
    if (op.tag !== "-") afterLine++;
  }
  flush();
  return out.join("\n") + "\n";
}

// The lesson

const lessonSchema = object({
  instructions: { type: "string" },
  reasons: { type: "array", items: { type: "string" } },
});

const TIMECODE = /\b\d{1,3}:\d{2}(?::\d{2})?\b/;
const EPISODE_NUMBER = /\b(?:ep|episode)\.?\s*#?\s*\d+/i;

/** A lesson is about the show. What names a moment or an episode is about one recording. */
function refuseParticulars(texts: readonly string[]) {
  for (const text of texts) {
    const timecode = TIMECODE.exec(text);
    if (timecode) throw new Error(`Lesson refused: it mentions a timecode (${timecode[0]})`);
    const number = EPISODE_NUMBER.exec(text);
    if (number) throw new Error(`Lesson refused: it mentions an episode number (${number[0]})`);
  }
}

function lessonPrompt(
  corrections: readonly Correction[],
  notes: readonly string[],
  instructions: string,
): string {
  const list = (items: readonly string[]) =>
    items.length ? items.map((item, i) => `${i + 1}. ${item}`).join("\n") : "none";
  return [
    "What the owner changed in the proposer's starting edit of one episode:",
    list(corrections.map(({ text }) => text)),
    "",
    "The notes he gave the proposer on that episode:",
    list(notes),
    "",
    "The proposer's standing instructions, between the markers:",
    "<<<INSTRUCTIONS",
    instructions.trimEnd(),
    "INSTRUCTIONS>>>",
  ].join("\n");
}

/** A proposed edit to the proposer's instructions, with the reasons, and nothing written. */
export async function draftLesson(
  corrections: readonly Correction[],
  notes: readonly string[],
  instructions: string,
  options: { runner?: RunnerChoice } = {},
): Promise<{ instructions: string; diff: string; reasons: string[]; log: unknown }> {
  if (!corrections.length && !notes.length) {
    throw new Error("No corrections and no notes: nothing to learn from");
  }
  if (!instructions.trim()) throw new Error("The current instructions are empty");
  const route = routes.learn;
  const runner = options.runner ?? route.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown Learn runner");
  const system = await readFile(new URL("./instructions/learn.md", import.meta.url), "utf8");
  const user = lessonPrompt(corrections, notes, instructions);
  const request = { system, prompt: user, schema: lessonSchema, deadlineMs: route.deadlineMs };
  const { answer, model, raw, elapsedMs } = await route.choices[runner](request);
  const log = { prompt: { system, user }, runner, model, raw, elapsedMs };

  const drafted = answer.instructions.trim();
  if (!drafted) throw new Error("Lesson refused: empty instructions");
  const next = drafted + "\n";
  const reasons = answer.reasons.map(line);
  const previous = linesOf(instructions);
  const written = lineOps(previous, linesOf(next)).flatMap((op) =>
    op.tag === "+" ? [op.line] : [],
  );
  // The instructions as they stood are the owner's; only what the model wrote is checked.
  refuseParticulars([...written, ...reasons]);
  const diff = plainText(diffOf(instructions, next));
  if (diff && !reasons.some(Boolean)) throw new Error("Lesson refused: an edit without a reason");
  return { instructions: next, diff, reasons: reasons.filter(Boolean), log };
}

// The score and the replay

export interface Tally {
  /** Proposed within two seconds of an accepted one. */
  readonly matched: number;
  /** Accepted, and not proposed. */
  readonly missing: number;
  /** Proposed, and not accepted. */
  readonly extra: number;
}

/** How close a proposal is to the accepted decisions. Differences are proposal minus accepted, in frames. */
export interface Score {
  readonly cuts: Tally;
  readonly segments: Tally;
  readonly showStartFrames: number;
  readonly showEndFrames: number;
  readonly coldOpen:
    | { readonly startFrames: number; readonly endFrames: number }
    /** Accepted has one and the proposal none, or the other way round. */
    | "missing"
    | "extra"
    /** Neither has one. */
    | "none";
}

function tally<T extends { readonly id: string }>(
  proposed: readonly T[],
  accepted: readonly T[],
  distance: (a: T, b: T) => number,
): Tally {
  const { pairs, removed, added } = pair(
    proposed,
    accepted,
    (a, b) => (distance(a, b) <= SCORE_TOLERANCE_FRAMES ? distance(a, b) : null),
    false,
  );
  return { matched: pairs.length, missing: added.length, extra: removed.length };
}

export function scoreOf(proposed: readonly Decision[], accepted: readonly Decision[]): Score {
  const show = { proposed: single(proposed, "show"), accepted: single(accepted, "show") };
  if (!show.proposed || !show.accepted) throw new Error("Cannot score decisions without a show");
  const cold = { proposed: single(proposed, "coldOpen"), accepted: single(accepted, "coldOpen") };
  return {
    cuts: tally(
      proposed.filter((d) => d.kind === "cut"),
      accepted.filter((d) => d.kind === "cut"),
      (a, b) =>
        Math.max(Math.abs(a.range.start - b.range.start), Math.abs(a.range.end - b.range.end)),
    ),
    segments: tally(
      proposed.filter((d): d is SegmentDecision => d.kind === "segment"),
      accepted.filter((d): d is SegmentDecision => d.kind === "segment"),
      (a, b) => Math.abs(a.at - b.at),
    ),
    showStartFrames: show.proposed.range.start - show.accepted.range.start,
    showEndFrames: show.proposed.range.end - show.accepted.range.end,
    coldOpen:
      cold.proposed && cold.accepted
        ? {
            startFrames: cold.proposed.range.start - cold.accepted.range.start,
            endFrames: cold.proposed.range.end - cold.accepted.range.end,
          }
        : cold.accepted
          ? "missing"
          : cold.proposed
            ? "extra"
            : "none",
  };
}

/** Every accepted cut and segment proposed, nothing extra, and the three ranges on the frame. */
export function isPerfect(score: Score): boolean {
  const exact = (t: Tally) => t.missing === 0 && t.extra === 0;
  const cold = score.coldOpen;
  return (
    exact(score.cuts) &&
    exact(score.segments) &&
    score.showStartFrames === 0 &&
    score.showEndFrames === 0 &&
    (cold === "none" ||
      (typeof cold === "object" && cold.startFrames === 0 && cold.endFrames === 0))
  );
}

/** Compare two fresh runs. The transcript and runner are the same; neither gets a note. */
export async function replay(
  episode: Episode,
  accepted: readonly Decision[],
  instructions: string,
  options: {
    runner?: RunnerChoice;
    /** The CLI's snapshot of the file the draft was made from. */
    standing?: string;
    /** Older callers pass a stored proposal; it is never evidence for this comparison. */
    proposed?: readonly Decision[];
  } = {},
): Promise<{ before: Score; after: Score; changes: string[] }> {
  const talk = conversation(episode);
  if (!talk.turns.length) throw new Error("Cannot replay without a transcript");
  if (!instructions.trim()) throw new Error("Cannot replay empty instructions");
  const runner = options.runner ?? routes.proposer.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown proposer runner");
  const [{ decisions: before }, { decisions: after }] = await Promise.all([
    propose(episode, { runner, parseDecisions, instructions: options.standing }),
    propose(episode, { runner, parseDecisions, instructions }),
  ]);
  return {
    before: scoreOf(before, accepted),
    after: scoreOf(after, accepted),
    // Two runs never word a title alike or land on the same frame: what the score
    // counts as the same is not a change.
    changes: differences(before, after, talk)
      .filter(
        ({ kind, frames }) =>
          kind !== "retitled" && (frames === undefined || frames > SCORE_TOLERANCE_FRAMES),
      )
      .map(({ text }) => text),
  };
}

function tallyLine(name: string, { matched, missing, extra }: Tally): string {
  return `${name}: ${matched} matched, ${missing} missing, ${extra} extra`;
}

/** A score as a few lines of text. */
export function scoreLines(score: Score): string[] {
  const s = (frames: number) => `${frames >= 0 ? "+" : ""}${frameToSeconds(frames).toFixed(2)} s`;
  const cold = score.coldOpen;
  return [
    tallyLine("cuts", score.cuts),
    tallyLine("segments", score.segments),
    `show: start ${s(score.showStartFrames)}, end ${s(score.showEndFrames)}`,
    `cold open: ${typeof cold === "string" ? cold : `start ${s(cold.startFrames)}, end ${s(cold.endFrames)}`}`,
  ];
}
