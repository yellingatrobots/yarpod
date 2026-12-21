import { readFile } from "node:fs/promises";
import { assert } from "../core/assert.ts";
import { derive } from "../core/derive.ts";
import { intersect, lengthOf, overlaps, range, type Frame, type Range } from "../core/time.ts";
import type { Decision, Episode, HostId, Timeline, Turn } from "../core/types.ts";
import { turnsOf } from "../ingest/index.ts";
import { compact } from "./conversation.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";
import { line } from "./text.ts";

const schema = object({
  topic: { type: "string" },
  bullets: { type: "array", items: { type: "string" } },
});

/** Audio of one host as it is heard: `source` of the source clock plays at `out`, frame for frame. */
interface Heard {
  readonly out: Range;
  readonly source: Range;
}

/**
 * What one host is heard saying in `span` of the output clock, in the order it is heard.
 * Sounds that follow each other on both clocks are one piece: a word that runs from one
 * into the next is heard whole.
 */
function heardBy(episode: Episode, timeline: Timeline, host: HostId, span: Range): Heard[] {
  const offsets = new Map(episode.parts.map((part) => [part.id, part.offset]));
  const sounds: Heard[] = [];
  for (const { out, source } of timeline.sounds) {
    if (source.kind !== "host" || source.host !== host) continue;
    const heard = intersect(out, span);
    if (heard === null) continue;
    const offset = offsets.get(source.part);
    assert(offset !== undefined, `a sound of ${host} is from a part of the episode`);
    const start = offset + source.start + (heard.start - out.start);
    sounds.push({ out: heard, source: range(start, start + lengthOf(heard)) });
  }
  const pieces: Heard[] = [];
  for (const sound of sounds.sort((a, b) => a.out.start - b.out.start)) {
    const last = pieces.at(-1);
    if (last && last.out.end === sound.out.start && last.source.end === sound.source.start) {
      pieces[pieces.length - 1] = {
        out: range(last.out.start, sound.out.end),
        source: range(last.source.start, sound.source.end),
      };
    } else {
      pieces.push(sound);
    }
  }
  return pieces;
}

/**
 * On-air turns on the source clock, in the order they are heard. On air is what derive says
 * each host is heard saying from the segment's mark to the next one's: where a cut has
 * audio of its own, a host's words that his audio leaves out are not on air, and words of
 * the cut that his audio brings back are. A cut starts a fresh turn even for the same host.
 * A word is on air only when all of it is heard, as the recognizer timed it: one timed past
 * the end of its part is not, however much of the part's last frames is heard.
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
  const heard = {
    josh: heardBy(episode, timeline, "josh", span),
    ian: heardBy(episode, timeline, "ian", span),
  };
  const kept: { readonly at: Frame; readonly turn: Turn }[] = [];
  // Held inside its part, a word timed past it would pass for one heard whole.
  for (const turn of turnsOf(episode, { pastPart: "left-out" })) {
    for (const piece of heard[turn.host]) {
      if (!overlaps(turn.range, piece.source)) continue;
      // A split word would disclose cut or neighbouring speech. Keep only complete words.
      const words = turn.words.filter(
        ({ range }) => piece.source.start <= range.start && range.end <= piece.source.end,
      );
      const first = words[0];
      if (!first) continue;
      const end = words.reduce((max, word) => Math.max(max, word.range.end), first.range.end);
      kept.push({
        at: piece.out.start + (first.range.start - piece.source.start),
        turn: { host: turn.host, words, range: range(first.range.start, end) },
      });
    }
  }
  // Trimming the floor holder can put an interjection first.
  return kept.sort((a, b) => a.at - b.at).map(({ turn }) => turn);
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
