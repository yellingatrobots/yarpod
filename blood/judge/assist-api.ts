import { fileURLToPath } from "node:url";
import { invokeAsync, response } from "./run.ts";

function call(op: string, fields: object) {
  const reply = response({ op: `assist${op}`, ...fields });
  if (reply.error) throw new Error(reply.message);
  return reply.ok;
}
export const plainText = (text: string) => call("Plain", { text });
export const line = (text: string) => call("Line", { text });
export const modelField = (key: string, value: unknown) => call("Field", { key, value });
export const checkSchema = (schema: unknown) => call("Schema", { schema });
export const object = (value: unknown) => call("Object", { value });
export const checkAnswer = (value: unknown, schema: unknown, path?: string) =>
  call("Check", { value, schema, path });
function runner(name: string) {
  return (request: unknown, still?: string) =>
    invokeAsync({ op: "assistRun", name, request, still });
}
export const claude = runner("claude");
export const codex = runner("codex");
export const pi = runner("pi");
export const proposalSchema = call("ProposalSchema", {});
export const table = (decisions: unknown) => call("Table", { decisions });
export const saveProposal = (dir: string, proposal: unknown) =>
  invokeAsync({ op: "assistSaveProposal", dir, proposal });
export const saveDraft = (dir: string, review: unknown) =>
  invokeAsync({ op: "assistSaveDraft", dir, review });
export const acceptDraft = ({ path, target }: { path: string; target: string }) =>
  invokeAsync({ op: "assistAcceptDraft", path, target });
export async function main(
  args: string[],
  dependencies?: { loadEpisode: (dir: string) => Promise<unknown>; parseDecisions?: unknown },
  path?: string | URL,
) {
  const instructionsPath = path instanceof URL ? fileURLToPath(path) : path;
  const episodes: unknown[] = [];
  if (dependencies) {
    const folders: string[] = call("Folders", { args });
    for (const dir of folders) episodes.push(await dependencies.loadEpisode(dir));
  }
  return invokeAsync({
    op: "assistMain",
    args,
    episodes,
    instructionsPath,
    validate: !dependencies || !!dependencies.parseDecisions,
  });
}
export const readDecisions = (dir: string, episode: unknown) =>
  invokeAsync({ op: "assistReadDecisions", dir, episode });
export const readState = (dir: string, episode: unknown) =>
  invokeAsync({ op: "assistReadState", dir, episode });
export const notesOf = (state: unknown) => call("NotesOf", { state });
export const appliedProposal = (state: unknown) => call("Applied", { state });
export const correctionsOf = (state: unknown, episode: unknown) =>
  call("Corrections", { state, episode });
export const differences = (from: unknown, to: unknown, talk: unknown) =>
  call("Differences", { from, to, talk });
export const scoreOf = (proposed: unknown, accepted: unknown) =>
  call("Score", { proposed, accepted });
export const scoreLines = (score: unknown) => call("ScoreLines", { score });
export const lineOps = (before: unknown, after: unknown) => call("LineOps", { before, after });
export const diffOf = (before: string, after: string, name?: string) =>
  call("Diff", { before, after, name });
export const draftLesson = (
  corrections: unknown,
  notes: unknown,
  instructions: string,
  options?: unknown,
) => invokeAsync({ op: "assistLesson", corrections, notes, instructions, options });
export const replay = (
  episode: unknown,
  accepted: unknown,
  instructions: string,
  options?: unknown,
) => invokeAsync({ op: "assistReplay", episode, accepted, instructions, options });
export const enhance = (text: string, target: string, options?: unknown) =>
  invokeAsync({ op: "assistEnhance", text, target, options });
export const setupFor = (
  episode: unknown,
  decisions: unknown,
  segmentId: string,
  options?: unknown,
) => invokeAsync({ op: "assistSetup", episode, decisions, segmentId, options });
export const writeNotes = (episode: unknown, decisions: unknown, options?: unknown) =>
  invokeAsync({ op: "assistNotes", episode, decisions, options });
export const setEdges = (talk: unknown, draft: unknown, runner: string) =>
  invokeAsync({ op: "assistEdges", talk, draft, runner });
export async function propose(
  episode: unknown,
  options: { parseDecisions?: (value: unknown, episode: unknown) => unknown },
) {
  const proposal = await invokeAsync<{ decisions: unknown; log: unknown }>({
    op: "assistPropose",
    episode,
    options,
  });
  if (options.parseDecisions)
    proposal.decisions = options.parseDecisions(proposal.decisions, episode);
  return proposal;
}
export const compact = (turns: unknown) => call("Compact", { turns });
export const conversation = (episode: unknown) => call("Conversation", { episode });
export const seconds = (at: number) => call("Seconds", { at });
export const snap = (talk: unknown, at: number) => call("Snap", { talk, at });
export const repair = (episode: unknown, talk: unknown, draft: unknown) =>
  call("Repair", { episode, talk, draft });
export const heardTurns = (episode: unknown, timeline: unknown, span: unknown) =>
  call("Heard", { episode, timeline, span });
export const heardKey = (episode: unknown, timeline: unknown) => call("Key", { episode, timeline });
export const segmentTurns = (episode: unknown, decisions: unknown, segmentId: string) =>
  call("Segment", { episode, decisions, segmentId });
