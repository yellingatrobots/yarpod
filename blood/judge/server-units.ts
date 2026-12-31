// The archived suites supply the generators, temporary files, stand-ins and
// assertions. Redirect their direct calls as well as the HTTP harness. The
// executable is a distinct entry point, not a debug API on the public server.
import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import type { Decision, Episode } from "../../src/core/types.ts";
import { episode } from "../../test/server/helpers.ts";
import { RequestError } from "../../src/server/ops.ts";
import { trimToEpisode as originalTrim, trimLine } from "../../src/server/fit.ts";
import { carriedSlots, carrySlots as originalCarry } from "../../src/server/proposals.ts";
import { openVoice as standIn } from "../../src/server/voice.ts";
import type { StoreOptions, Change } from "../../src/server/store.ts";
import type { Asset } from "../../src/server/save.ts";
import type { ArtSize } from "../../src/server/art.ts";

// Expected values, injected dependencies and Node-specific interfaces.
export { ART, ART_BYTES_MAX } from "../../src/server/art.ts";
export { FILE_PEAKS_WAITING_MAX, createFilePeaks } from "../../src/server/file-peaks.ts";
export { listen } from "../../src/server/main.ts";
export { prepare } from "../../src/server/prepare.ts";
export { finalizePathsOf, preppedPathOf } from "../../src/server/voice.ts";
export { trimLine, carriedSlots };

const binary = fileURLToPath(new URL("../out/server-fixture", import.meta.url));
type Settings = { argv?: string[]; env?: NodeJS.ProcessEnv; log?: (line: string) => void };
function call(method: string, input: object, settings: Settings = {}) {
  const child = spawnSync(binary, settings.argv ?? [], {
    input: JSON.stringify({ method, ...input }),
    env: settings.env,
    timeout: method === "finalize" ? 180_000 : 60_000,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  });
  if (child.error) throw child.error;
  deepStrictEqual(child.status, 0, `${method}: ${child.signal}: ${child.stderr}`);
  if (child.stderr) {
    ok(settings.log, child.stderr);
    for (const line of child.stderr.trimEnd().split("\n")) settings.log(line);
  }
  const reply = JSON.parse(child.stdout);
  if ("error" in reply) throw new Error(reply.error);
  ok("ok" in reply);
  return reply.ok;
}
function options(of = episode, dir = tmpdir(), defaults: readonly Decision[] = []) {
  const dirs = {
    ui: dir,
    config: dir,
    library: dir,
    assets: dir,
    cache: dir,
    generated: dir,
    final: dir,
  };
  return { episode: of, dir, defaults, dirs, rpc: 1, nativeCore: true };
}
export const sameButOwners = (before: Decision[], after: Decision[]) =>
  call("sameExceptOwners", { before, after });
export const isFilled = (slot: object) => call("filled", { slot });
export const stateWithApplied = (state: object, applied: number) =>
  call("appliedProposal", { state, applied });
export const playsFile = (timeline: object, path: string) => call("playsFile", { timeline, path });
export const isInside = async (path: string, root: string) => call("inside", { path, root });
export const recordingNameOf = (path: string) => call("recordingName", { path });
export const notFinalized = (timeline: object, decisions: Decision[]) =>
  call("unfinished", { options: options(), timeline, decisions });
export const artNumberOf = (path: string, kind: string) => call("artNumber", { path, kind });
export const masterArguments = (path: string) => call("masterArgs", { path });
export const masteredPathOf = (path: string) => call("masterTarget", { path });
export const master = async (
  path: string,
  { command, deadlineMs = 1800000 }: { command: string[]; deadlineMs?: number },
) => call("master", { path, command, deadlineMs });
export const configDirOf = (env: NodeJS.ProcessEnv) => call("configDir", {}, { env });
export const parseCommand = (argv: string[]) => call("arguments", {}, { argv });
export const parseArguments = (argv: string[]) => parseCommand(argv).args;
export const elapsedOf = (ms: number) => call("elapsed", { ms });
export const checkPreparedLoaded = (episode: Episode, takes: unknown[]) =>
  call("checkPrepared", { episode, takes });
export function wordlessTakes(episode: Episode) {
  const lines: string[] = [];
  call("checkPrepared", { episode, takes: [] }, { log: (line) => lines.push(line) });
  return lines;
}
export const episodeViewOf = (episode: Episode) => call("episodeView", { episode });
export const scoreText = (score: object) => call("score", { score });
export const stateDirOf = async (path: string, env: NodeJS.ProcessEnv) =>
  call("stateDir", { path }, { env });
export function writeWhole(path: string, body: string) {
  // The competing writers must actually be concurrent.
  return new Promise<void>((resolve, reject) => {
    const child = spawn(binary, [], { timeout: 10000 });
    let answer = "";
    child.stdout.on("data", (s) => {
      answer += s;
    });
    child.stderr.on("data", (s) => {
      answer += s;
    });
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", (status) => {
      if (status === 0 && answer === '{"ok":null}') resolve();
      else reject(Error(`writeWhole: ${status} ${answer}`));
    });
    child.stdin.end(JSON.stringify({ method: "writeWhole", path, body }));
  });
}
export async function openStore({ dir, now, secret, defaults, log }: StoreOptions) {
  const base = options(episode, dir, defaults);
  const opened = call("store", { options: base, action: "open" }, { log });
  let events = opened.events;
  async function send(action: string, payload: object) {
    const options = { ...base, clock: now().getTime() - 1000, secret: await secret() };
    events = call("store", { options, action, ...payload }, { log }).events;
  }
  return {
    dir,
    saved: opened.saved,
    size: opened.size,
    events: () => events,
    adopt: (decisions: Decision[]) => send("adopt", { decisions }),
    commit: (change: Change) => send("commit", change),
    record: (...events: object[]) => send("record", { events }),
  };
}
export async function fitSaved({
  episode,
  store,
  log,
}: {
  episode: Episode;
  store: Awaited<ReturnType<typeof openStore>>;
  log: Settings["log"];
}) {
  // fitSaved returned the original object for an unrepairable set. In
  // Blood fitting and the subsequent refusal at startup are one operation.
  try {
    const result = call("store", { options: options(episode, store.dir), action: "fit" }, { log });
    return { ...store, saved: result.saved };
  } catch (e) {
    if (
      e instanceof Error &&
      e.message.startsWith(`the decisions saved in ${store.dir} do not fit the episode:`)
    )
      return store;
    throw e;
  }
}
export function trimToEpisode(saved: unknown[], frames: number) {
  const expected = originalTrim(saved, frames);
  const result = call("trim", { saved, frames });
  // Compare before handing the test its original object identities. The
  // wire has no undefined or NaN, and a dropped range has no target.
  const trims = result.trims.map((t: object) => ({ to: null, audio: [], ...t }));
  deepStrictEqual({ decisions: result.decisions, trims }, JSON.parse(JSON.stringify(expected)));
  deepStrictEqual(
    result.messages,
    expected.trims.map((t) => trimLine(t, frames)),
  );
  return expected;
}
export function carrySlots(before: Decision[], proposed: Decision[], used = new Set<string>()) {
  // In Node the slot map is reconstructed by object identity. Blood
  // returns it explicitly, so check both outputs before restoring identity.
  const decisions = originalCarry(before, proposed, used);
  const slots = carriedSlots(before, decisions, used);
  deepStrictEqual(call("carry", { before, proposed, used: [...used] }), { decisions, slots });
  return decisions;
}
export function createWithout({
  episode,
  revisions,
  asks,
}: {
  episode: Episode;
  revisions: Decision[][];
  asks: object[];
}) {
  const answers = call("without", { options: options(episode), revisions, asks });
  deepStrictEqual(answers.length, asks.length);
  return {
    of({ revision }: { revision: number }, id: string) {
      const answer = answers.shift();
      deepStrictEqual([answer.id, answer.revision], [id, revision]);
      if (answer.error) throw new RequestError(answer.status, answer.error);
      return answer.timeline;
    },
  };
}
export const savedBefore = (results: object[]) =>
  new Map(Object.entries(call("savedBefore", { results })));
export async function saveAssets(
  assets: Asset[],
  { saved, keep }: { saved: Map<string, string>; keep: Set<string> },
) {
  const target = assets[0]?.target ?? saved.keys().next().value;
  const library = target ? dirname(dirname(target)) : tmpdir();
  return call("save", {
    save: { revision: 0, assets, saved: Object.fromEntries(saved), keep: [...keep], library },
  });
}
export function withTargets(wanted: { kind: string; folder: string; source: string }[]) {
  const { kind, folder } = wanted[0]!;
  ok(wanted.every((x) => x.kind === kind && x.folder === folder));
  return call("targets", { kind, path: folder, sources: wanted.map((x) => x.source) });
}
export const finalNameOf = (number: number) =>
  call("finalName", { options: options({ ...episode, number }) });
export const newestArt = async (path: string, kind: string) => call("art", { path, kind });
export const scaleArguments = (path: string, target: string, size: ArtSize) =>
  call("scaleArgs", { path, target, ...size });
export const scaleUnder = async (path: string, target: string, size: ArtSize, limit: number) =>
  call("scale", {
    path,
    target,
    ...size,
    limit: limit === Infinity ? Number.MAX_SAFE_INTEGER : limit,
  });
export const scaleStill = (path: string, target: string, size: ArtSize) =>
  scaleUnder(path, target, size, 2_000_000);
export const videoOfProbe = (path: string, probed: object) => call("video", { path, ...probed });
export const probeVideo = async (path: string) => call("probe", { path });
export const devicesOf = (printed: string) => call("devices", { printed });
export const soundOfProbe = (path: string, probed: object) => call("sound", { path, ...probed });
export const rawPathOf = (path: string) => call("raw", { path });
export function openVoice(injected?: Parameters<typeof standIn>[0]) {
  if (injected) return standIn(injected);
  return {
    finalize: async (path: string) => call("finalize", { path }),
    measure: async (path: string) => call("measure", { path }),
  };
}
