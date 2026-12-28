import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { derive } from "../core/derive.ts";
import { chapterClock } from "../core/notes.ts";
import { FRAME_RATE, range } from "../core/time.ts";
import { HOSTS } from "../core/types.ts";
import type { Chapter, Decision, Episode, Timeline } from "../core/types.ts";
import { heardTurns, type HeardTurn } from "./heard.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";
import { line } from "./text.ts";

const schema = object({
  // `text` is the one name that keeps its paragraphs (`modelField`).
  text: { type: "string" },
  opening: { type: "string" },
  segments: { type: "array", items: { type: "string" } },
  others: {
    type: "array",
    items: object({ line: { type: "integer" }, title: { type: "string" } }),
  },
});

/** One nearer than this to a chapter that is there already is about the same change of subject. */
const APART_FRAMES = 45 * FRAME_RATE;

const allOf = (episode: Episode, timeline: Timeline): HeardTurn[] =>
  heardTurns(episode, timeline, range(0, timeline.frames));

/**
 * Names the words of each host that are heard in the show. An edit that takes no word away
 * and brings none back leaves it as it is.
 */
export function heardKey(episode: Episode, timeline: Timeline): string {
  const turns = allOf(episode, timeline);
  const said = HOSTS.map((host) =>
    turns.flatMap(({ turn }) => (turn.host === host ? turn.words.map(({ text }) => text) : [])),
  );
  return createHash("sha256").update(JSON.stringify(said)).digest("hex").slice(0, 16);
}

export interface WrittenNotes {
  readonly summary: string;
  readonly chapters: readonly Chapter[];
  readonly heard: string;
  readonly log: unknown;
}

/**
 * The show notes of the finished show, from what is heard in it. The segments are the
 * owner's: each starts a chapter, at its own place whatever the model says. The model
 * names them, and finds the other changes of subject.
 */
export async function writeNotes(
  episode: Episode,
  decisions: readonly Decision[],
  options: { runner?: RunnerChoice } = {},
): Promise<WrittenNotes> {
  const route = routes.notes;
  const runner = options.runner ?? route.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown notes runner");
  const timeline = derive(episode, decisions);
  const turns = allOf(episode, timeline);
  const [first] = turns;
  if (first === undefined) throw new Error("No transcript to write show notes from");
  const segments = timeline.markers
    .filter(({ kind }) => kind === "segment")
    .toSorted((a, b) => a.out - b.out)
    .map(({ decision: id, out }) => {
      const segment = decisions.find((decision) => decision.id === id);
      if (segment?.kind !== "segment") throw new Error(`No segment ${id}`);
      return { id, out, at: segment.at, title: segment.title };
    });

  const system = await readFile(new URL("./instructions/notes.md", import.meta.url), "utf8");
  const marked = segments.map(
    ({ out, title }, i) => `${i + 1} ${chapterClock(out)} ${line(title) || "(no title)"}`,
  );
  const said = turns.map(({ at, turn: { host, words } }, i) => {
    const text = words.map((word) => word.text).join(" ");
    const who = host === "josh" ? "J" : "I";
    return `${i + 1} ${chapterClock(at)} ${who} ${text.replace(/\s+/g, " ").trim()}`;
  });
  const user = [
    `Length: ${chapterClock(timeline.frames)}`,
    `Segments (${segments.length}):`,
    ...marked,
    "",
    "Transcript:",
    ...said,
  ].join("\n");
  const request = { system, prompt: user, schema, deadlineMs: route.deadlineMs };
  const { answer, model, raw, elapsedMs } = await route.choices[runner](request);

  const summary = answer.text.trim();
  if (!summary) throw new Error("Empty summary in the show notes");
  if (answer.segments.length !== segments.length) {
    throw new Error(
      `The show notes name ${answer.segments.length} segments, and there are ${segments.length}`,
    );
  }
  const chapters = [
    { out: 0, title: line(answer.opening), segment: null, at: first.turn.range.start },
    ...segments.map(({ id, out, at, title }, i) => ({
      out,
      title: line(answer.segments[i]!) || title,
      segment: id,
      at,
    })),
  ];
  for (const { line: number, title } of answer.others) {
    const turn = turns[number - 1];
    // A line that is not there names no place.
    if (turn === undefined || !line(title)) continue;
    if (chapters.some(({ out }) => Math.abs(out - turn.at) < APART_FRAMES)) continue;
    chapters.push({ out: turn.at, title: line(title), segment: null, at: turn.turn.range.start });
  }
  return {
    summary,
    chapters: chapters
      .toSorted((a, b) => a.out - b.out)
      .map(({ title, segment, at }) => ({ title, segment, at })),
    heard: heardKey(episode, timeline),
    log: { prompt: { system, user }, runner, model, raw, elapsedMs },
  };
}
