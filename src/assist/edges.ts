/**
 * The second look at a proposal's cuts. The proposer reads the whole episode with one time a turn, and
 * finds the right passages with edges some seconds off. Here a model sees only what is said around each
 * edge, with the times of every sentence, and sets the two edges again.
 */
import { readFile } from "node:fs/promises";
import { FRAME_RATE, frameToSeconds, type Frame } from "../core/time.ts";
import type { Conversation } from "./conversation.ts";
import type { Draft } from "./decisions.ts";
import { routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";
import { line } from "./text.ts";

const edgesSchema = object({
  cuts: {
    type: "array",
    items: object({
      cut: { type: "integer" },
      start: { type: "number" },
      end: { type: "number" },
      reason: { type: "string" },
    }),
  },
});

/** How much is shown around an edge, in seconds. A cut's start is moved earlier more often than later. */
const SHOWN_BEFORE = 25;
const SHOWN_AFTER = 15;

interface Sentence {
  host: "J" | "I";
  start: Frame;
  end: Frame;
  text: string;
}

function sentencesOf(talk: Conversation): Sentence[] {
  const sentences: Sentence[] = [];
  for (const { host, words } of talk.turns) {
    let current: Sentence | undefined;
    for (const { text, range } of words) {
      if (current && !/[.!?]$/.test(current.text)) {
        current.end = range.end;
        current.text += ` ${text}`;
      } else {
        current = { host: host === "josh" ? "J" : "I", start: range.start, end: range.end, text };
        sentences.push(current);
      }
    }
  }
  return sentences.sort((a, b) => a.start - b.start);
}

function edgesPrompt(talk: Conversation, cuts: Draft["cuts"]): string {
  const sentences = sentencesOf(talk);
  const time = (frame: Frame) => frameToSeconds(frame).toFixed(1);
  const around = (seconds: number) =>
    sentences
      .filter(
        ({ start, end }) =>
          end > (seconds - SHOWN_BEFORE) * FRAME_RATE &&
          start < (seconds + SHOWN_AFTER) * FRAME_RATE,
      )
      .map(({ host, start, end, text }) => `${time(start)}-${time(end)} ${host}: ${text}`)
      .join("\n");
  return cuts
    .map(({ start, end, reason }, i) =>
      [
        `## Cut ${i + 1}: ${start.toFixed(1)} to ${end.toFixed(1)}`,
        `Why: ${line(reason)}`,
        `Around the start:\n${around(start)}`,
        `Around the end:\n${around(end)}`,
      ].join("\n"),
    )
    .join("\n\n");
}

export interface EdgesLog {
  prompt: { system: string; user: string };
  model: string;
  raw: string;
  elapsedMs: number;
}

/** The draft with the edges of its cuts set again. A draft without cuts is returned without a model call. */
export async function setEdges(
  talk: Conversation,
  draft: Draft,
  runner: RunnerChoice,
): Promise<{ draft: Draft; log: EdgesLog | null }> {
  if (!draft.cuts.length) return { draft, log: null };
  const system = await readFile(new URL("./instructions/edges.md", import.meta.url), "utf8");
  const user = edgesPrompt(talk, draft.cuts);
  const { choices, deadlineMs } = routes.edges;
  const request = { system, prompt: user, schema: edgesSchema, deadlineMs };
  const { answer, model, raw, elapsedMs } = await choices[runner](request);
  const cuts = draft.cuts.map((cut, i) => {
    const edges = answer.cuts.find((a) => a.cut === i + 1);
    // Turned around or empty, the answer says nothing about where the edges are.
    return edges && edges.start < edges.end ? { ...cut, start: edges.start, end: edges.end } : cut;
  });
  return { draft: { ...draft, cuts }, log: { prompt: { system, user }, model, raw, elapsedMs } };
}
