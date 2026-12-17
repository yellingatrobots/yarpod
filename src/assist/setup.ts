import { readFile } from "node:fs/promises";
import { overlaps, range, type Range } from "../core/time.ts";
import type { Decision, Episode, Turn } from "../core/types.ts";
import { turnsOf } from "../ingest/index.ts";
import { compact } from "./conversation.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";
import { line } from "./text.ts";

const schema = object({
  topic: { type: "string" },
  bullets: { type: "array", items: { type: "string" } },
});

// A split word would disclose cut or neighbouring speech. Keep only complete words.
function turnsIn(turns: readonly Turn[], span: Range): Turn[] {
  const kept: Turn[] = [];
  for (const turn of turns) {
    if (!overlaps(turn.range, span)) continue;
    const words = turn.words.filter(
      ({ range }) => span.start <= range.start && range.end <= span.end,
    );
    const first = words[0];
    if (!first) continue;
    const end = words.reduce((max, word) => Math.max(max, word.range.end), first.range.end);
    kept.push({ host: turn.host, words, range: range(first.range.start, end) });
  }
  // Trimming the floor holder can put an interjection first.
  return kept.sort((a, b) => a.range.start - b.range.start);
}

/** On-air turns on the source clock. A cut starts a fresh turn even for the same host. */
export function segmentTurns(
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
): Turn[] {
  const show = decisions.find((decision) => decision.kind === "show");
  if (!show) throw new Error("Cannot set up a segment without a show");
  const segments = decisions
    .filter((decision) => decision.kind === "segment")
    .sort((a, b) => a.at - b.at);
  const index = segments.findIndex((segment) => segment.id === segmentId);
  const segment = segments[index];
  if (!segment) throw new Error(`Unknown segment: ${segmentId}`);
  const span = range(segment.at, segments[index + 1]?.at ?? show.range.end);
  const cuts = decisions
    .filter((decision) => decision.kind === "cut")
    .map((cut) => cut.range)
    .filter((cut) => overlaps(span, cut))
    .sort((a, b) => a.start - b.start);
  const turns = turnsOf(episode);
  const kept: Turn[] = [];
  let start = span.start;
  for (const cut of cuts) {
    if (start < cut.start) kept.push(...turnsIn(turns, range(start, cut.start)));
    start = cut.end;
  }
  if (start < span.end) kept.push(...turnsIn(turns, range(start, span.end)));
  return kept;
}

/** What a segment is about, for the owner to write a prompt from. */
export async function setupFor(
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
  options: { runner?: RunnerChoice } = {},
): Promise<{ topic: string; bullets: string[]; log: unknown }> {
  const route = routes.setup;
  const runner = options.runner ?? route.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown setup runner");
  const turns = segmentTurns(episode, decisions, segmentId);
  if (!turns.length) throw new Error(`No transcript for segment ${segmentId}`);
  const system = await readFile(new URL("./instructions/setup.md", import.meta.url), "utf8");
  const user = compact(turns);
  const request = { system, prompt: user, schema, deadlineMs: route.deadlineMs };
  const { answer, model, raw, elapsedMs } = await route.choices[runner](request);
  const topic = line(answer.topic);
  const bullets = answer.bullets.map(line);
  if (!topic) throw new Error("Empty setup topic");
  if (bullets.length < 3 || bullets.length > 5 || bullets.includes("")) {
    throw new Error("Setup needs three to five nonempty bullets");
  }
  return { topic, bullets, log: { prompt: { system, user }, runner, model, raw, elapsedMs } };
}
