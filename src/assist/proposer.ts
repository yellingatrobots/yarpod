import { readFile } from "node:fs/promises";
import type { Decision, Episode } from "../core/types.ts";
import { FRAME_RATE } from "../core/time.ts";
import { compact, conversation, seconds, type Conversation } from "./conversation.ts";
import { proposalSchema, repair } from "./decisions.ts";
import { setEdges, type EdgesLog } from "./edges.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";

export interface ProposalLog {
  prompt: { system: string; user: string };
  runner: RunnerChoice;
  model: string;
  raw: string;
  elapsedMs: number;
  dropped: string[];
  clamped: string[];
  /** The second look at the edges of the cuts; null when there were none. */
  edges: EdgesLog | null;
}

export type ParseDecisions = (value: unknown, episode: Episode) => Decision[];

function userPrompt(episode: Episode, talk: Conversation, note?: string): string {
  const ends = talk.turns.flatMap(({ range }, i) =>
    talk.claps.some((clap) => Math.abs(clap - range.end) <= 10 * FRAME_RATE)
      ? [`${i + 1}=${seconds(range.end)}`]
      : [],
  );
  return [
    `Episode ${episode.number}. Recording: ${seconds(episode.frames)} seconds.`,
    ...(note ? [`Owner's note: ${note}`] : []),
    "Return JSON only. Use seconds from the recording start, never minutes or timecodes. End times are exclusive.",
    "Give one show, zero or one coldOpen (as an array), segments and cuts. For every item cite the relevant turn numbers in turns and give a one-line reason. Cite both ends of a range.",
    `Claps (s): ${talk.claps.map(seconds).join(", ") || "none"}`,
    `Turn ends near claps (turn=seconds): ${ends.join(", ") || "none"}`,
    `Both silent over 2 s: ${talk.silences.map((s) => `${seconds(s.start)}–${seconds(s.end)}`).join(", ") || "none"}`,
    "Transcript (turn number, J=Josh or I=Ian, start in seconds, words). Speech can overlap. Transcription can be wrong.",
    compact(talk.turns),
  ].join("\n");
}

export async function propose(
  episode: Episode,
  options: {
    note?: string;
    runner?: RunnerChoice;
    parseDecisions?: ParseDecisions;
    /** Used for this run in place of the standing instructions' text. */
    instructions?: string;
  },
): Promise<{ decisions: Decision[]; log: ProposalLog }> {
  const talk = conversation(episode);
  if (!talk.turns.length) throw new Error("Cannot propose without a transcript");
  const system =
    options.instructions ??
    (await readFile(new URL("./instructions/proposer.md", import.meta.url), "utf8"));
  if (!system.trim()) throw new Error("Cannot propose with empty instructions");
  const user = userPrompt(episode, talk, options.note);
  const route = routes.proposer;
  const runner = options.runner ?? route.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown proposer runner");
  const request = { system, prompt: user, schema: proposalSchema, deadlineMs: route.deadlineMs };
  const { answer, model, raw, elapsedMs } = await route.choices[runner](request);
  const { draft, log: edges } = await setEdges(talk, answer, runner);
  const { decisions, dropped, clamped } = repair(episode, talk, draft);
  const log = { prompt: { system, user }, runner, model, raw, elapsedMs, dropped, clamped, edges };
  return {
    decisions: options.parseDecisions ? options.parseDecisions(decisions, episode) : decisions,
    log,
  };
}
