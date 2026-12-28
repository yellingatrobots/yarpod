import { readFile } from "node:fs/promises";
import { assert } from "../core/assert.ts";
import { derive } from "../core/derive.ts";
import { range } from "../core/time.ts";
import type { Decision, Episode, Turn } from "../core/types.ts";
import { compact } from "./conversation.ts";
import { heardTurns } from "./heard.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";
import { line } from "./text.ts";

const schema = object({
  topic: { type: "string" },
  bullets: { type: "array", items: { type: "string" } },
});

/**
 * On-air turns on the source clock, in the order they are heard (`heardTurns`), from the
 * segment's mark to the next one's.
 */
export function segmentTurns(
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
): Turn[] {
  if (!decisions.some((decision) => decision.kind === "show")) {
    throw new Error("Cannot set up a segment without a show");
  }
  if (!decisions.some((decision) => decision.kind === "segment" && decision.id === segmentId)) {
    throw new Error(`Unknown segment: ${segmentId}`);
  }
  const timeline = derive(episode, decisions);
  const marks = timeline.markers.filter((marker) => marker.kind === "segment");
  const mark = marks.find((marker) => marker.decision === segmentId);
  assert(mark !== undefined, `segment ${segmentId} is marked on the timeline`);
  // No two segments are marked at one frame: they start at different frames of the show.
  const next = marks.find((marker) => marker.out > mark.out);
  const span = range(mark.out, next?.out ?? timeline.frames);
  return heardTurns(episode, timeline, span).map(({ turn }) => turn);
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
