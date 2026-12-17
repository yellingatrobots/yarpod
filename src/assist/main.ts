import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseDecisions as parseSavedDecisions } from "../core/index.ts";
import { timecode } from "../core/time.ts";
import type { Decision, Episode } from "../core/types.ts";
import { propose, type ParseDecisions } from "./proposer.ts";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { acceptDraft, saveDraft } from "./drafts.ts";
import { enhance } from "./enhance.ts";
import {
  appliedProposal,
  correctionsOf,
  draftLesson,
  notesOf,
  readState,
  replay,
  scoreLines,
} from "./learn.ts";
import { isObject } from "./schema.ts";
import { setupFor } from "./setup.ts";
import { line, plainText } from "./text.ts";

type Proposal = Awaited<ReturnType<typeof propose>>;

interface Dependencies {
  loadEpisode: (dir: string, options?: { library?: string }) => Promise<Episode>;
  parseDecisions?: ParseDecisions;
}

async function modules(): Promise<Dependencies> {
  const ingest = new URL("../ingest/index.ts", import.meta.url);
  const core = new URL("../core/index.ts", import.meta.url);
  const { loadEpisode }: Pick<Dependencies, "loadEpisode"> = await import(ingest.href);
  const { parseDecisions }: { parseDecisions: ParseDecisions } = await import(core.href);
  return { loadEpisode, parseDecisions };
}

export function table(decisions: readonly Decision[]): string {
  const rows = ["kind\tsource timecode\ttitle or reason"];
  for (const decision of decisions) {
    if (decision.kind === "segment") {
      rows.push(`segment\t${timecode(decision.at)}\t${line(decision.title)}`);
    } else if ("range" in decision) {
      const kind = decision.kind === "cut" ? `cut (${decision.certainty})` : decision.kind;
      const { start, end } = decision.range;
      rows.push(`${kind}\t${timecode(start)}–${timecode(end)}\t${line(decision.reason)}`);
    }
  }
  return rows.join("\n");
}

async function save(dir: string, proposal: Proposal) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let last = 0;
  for (const name of await readdir(dir)) {
    if (/^\d+\.json$/.test(name)) last = Math.max(last, Number.parseInt(name, 10));
  }
  if (!Number.isSafeInteger(last + 1)) throw new Error(`Invalid proposal number in ${dir}`);
  const path = join(dir, `${last + 1}.json`);
  // The prompt contains the entire conversation. Never overwrite another run.
  await writeFile(path, JSON.stringify(proposal, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  return path;
}

export async function saveProposal(dir: string, proposal: Proposal): Promise<string> {
  try {
    return await save(join(dir, "yarpod", "proposals"), proposal);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error)) throw error;
    if (error.code !== "EROFS" && error.code !== "EACCES" && error.code !== "EPERM") {
      throw error;
    }
    const home = process.env.XDG_STATE_HOME;
    const state = home && isAbsolute(home) ? home : join(homedir(), ".local", "state");
    return save(join(state, "yarpod", basename(resolve(dir)), "proposals"), proposal);
  }
}

const proposerInstructions = new URL("./instructions/proposer.md", import.meta.url);

/** Keep the exact edit shown for review. Only `learn --accept <file>` installs it. */
async function learn(
  folder: string,
  options: { runner?: RunnerChoice; replays: readonly string[] },
  dependencies: Dependencies,
  instructionsPath: string | URL,
): Promise<string> {
  const { loadEpisode, parseDecisions = parseSavedDecisions } = dependencies;
  const { runner } = options;
  const episode = await loadEpisode(resolve(folder));
  const dir = join(episode.dir, "yarpod");
  const state = await readState(dir, episode, parseDecisions);
  const corrections = correctionsOf(state, episode);
  const notes = notesOf(state);
  const list = (items: readonly string[]) =>
    items.length ? items.map((item) => `- ${plainText(item).replace(/\n/g, " ")}`) : ["- none"];
  const source =
    state.applied === undefined
      ? "Applied proposal guessed from decision ids; no proposal-applied event."
      : `Applied proposal: ${state.applied}`;
  const out = [source, "Corrections", ...list(corrections.map(({ text }) => text))];
  out.push("", "Notes", ...list(notes));
  if (!corrections.length && !notes.length)
    return [...out, "", "Nothing to learn from."].join("\n");

  const current = await readFile(instructionsPath, "utf8");
  const lesson = await draftLesson(corrections, notes, current, { runner });
  out.push("", "Reasons", ...list(lesson.reasons));
  out.push("", lesson.diff || "No edit to the instructions is proposed.");
  if (!lesson.diff) return out.join("\n");

  for (const other of options.replays) {
    const earlier = await loadEpisode(resolve(other));
    const there = await readState(join(earlier.dir, "yarpod"), earlier, parseDecisions);
    const prior = there.applied === undefined ? undefined : appliedProposal(there).runner;
    const by = runner ?? (prior && isRunnerChoice(prior) ? prior : routes.proposer.default);
    const result = await replay(earlier, there.decisions, lesson.instructions, {
      runner: by,
      standing: current,
    });
    out.push(`Replay on episode ${earlier.number} (${by})`);
    out.push("  before:", ...scoreLines(result.before).map((line) => `    ${line}`));
    out.push("  after:", ...scoreLines(result.after).map((line) => `    ${line}`));
    out.push("  the starting point would change:", ...list(result.changes).map((l) => `  ${l}`));
    out.push("");
  }
  const path = await saveDraft(join(dir, "lessons"), { base: current, draft: lesson.instructions });
  out.push(`Draft: ${path}`, "To install this draft, run learn --accept <draft file>.");
  return out.join("\n");
}

export async function main(
  args: string[],
  dependencies?: Dependencies,
  /** The file `learn --accept` replaces. */
  instructionsPath: string | URL = proposerInstructions,
): Promise<string> {
  const { positionals, values } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      note: { type: "string" },
      runner: { type: "string" },
      accept: { type: "string" },
      replay: { type: "string", multiple: true, default: [] },
    },
  });
  const [command, folder] = positionals;
  const { runner, note, accept, replay: replays } = values;
  if (command === "learn") {
    if (accept !== undefined) {
      if (
        !accept ||
        positionals.length !== 1 ||
        note !== undefined ||
        runner !== undefined ||
        replays.length
      ) {
        throw new Error("Usage: learn --accept <draft file>");
      }
      const target =
        instructionsPath instanceof URL ? fileURLToPath(instructionsPath) : instructionsPath;
      await acceptDraft({ path: accept, target });
      return `Wrote ${target}`;
    }
    if (
      !folder ||
      positionals.length !== 2 ||
      note !== undefined ||
      (runner !== undefined && !isRunnerChoice(runner))
    ) {
      throw new Error(
        "Usage: learn <episode folder> [--replay <earlier episode folder>]... [--runner claude|codex] or learn --accept <draft file>",
      );
    }
    const options = { runner, replays };
    return learn(folder, options, dependencies ?? (await modules()), instructionsPath);
  }
  if (accept !== undefined || replays.length)
    throw new Error("--accept and --replay belong to learn");
  if (command === "setup" || command === "enhance") {
    const input = positionals[2];
    if (
      !folder ||
      !input ||
      positionals.length !== 3 ||
      note !== undefined ||
      (runner !== undefined && !isRunnerChoice(runner))
    ) {
      throw new Error(
        "Usage: setup <episode folder> <segment id> or enhance still|video <text> [--runner claude|codex]",
      );
    }
    if (command === "enhance") {
      const target = folder;
      if (target !== "still" && target !== "video")
        throw new Error("Usage: enhance still|video <text>");
      return (await enhance(input, target, { runner })).text;
    }
    const { loadEpisode, parseDecisions = parseSavedDecisions } = dependencies ?? (await modules());
    const episode = await loadEpisode(resolve(folder));
    const path = join(episode.dir, "yarpod", "decisions.json");
    const saved: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!isObject(saved)) throw new Error(`Invalid saved decisions: ${path}`);
    const decisions = parseDecisions(saved.decisions, episode);
    const { topic, bullets } = await setupFor(episode, decisions, input, { runner });
    return [topic, ...bullets.map((bullet) => `- ${bullet}`)].join("\n");
  }
  if (
    command !== "propose" ||
    !folder ||
    positionals.length !== 2 ||
    (runner !== undefined && !isRunnerChoice(runner))
  ) {
    throw new Error(
      "Usage: node src/assist/main.ts propose <episode folder> [--note TEXT] [--runner claude|codex]",
    );
  }
  const { loadEpisode, parseDecisions } = dependencies ?? (await modules());
  const episode = await loadEpisode(resolve(folder));
  const proposal = await propose(episode, { note, runner, parseDecisions });
  const path = await saveProposal(episode.dir, proposal);
  return `${table(proposal.decisions)}\nSaved ${path}`;
}

if (import.meta.main) console.log(await main(process.argv.slice(2)));
