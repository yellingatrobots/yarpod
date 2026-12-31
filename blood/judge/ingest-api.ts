// Only test imports cross this bridge. All file and process work happens in Blood.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { invokeAsync, response } from "./run.ts";
import type { StreamOptions, Stretch } from "../../src/ingest/run.ts";
import type { Range } from "../../src/core/time.ts";

export class ScanError extends Error {}
export const episodeNumberOf = (dir: string) => call("ingestNumber", { dir });
export const cachePathsOf = (dir: string, cacheHome: string) =>
  call("ingestCachePaths", { dir, cacheHome });
export const cacheKeyOf = (dir: string, files: unknown) => call("ingestCacheKey", { dir, files });
export const parseCachedEpisode = (episode: unknown) => call("ingestParseCached", { episode });
export const readCache = (dir: string, cacheHome: string, key: string) =>
  invokeAsync({ op: "ingestReadCache", dir, cacheHome, key });
export const writeCache = (dir: string, cacheHome: string, key: string, episode: unknown) =>
  invokeAsync({ op: "ingestWriteCache", dir, cacheHome, key, episode });
export const writeWhole = async (path: string, content: string, suffixOf?: () => string) => {
  await invokeAsync({ op: "ingestWriteWhole", path, content, suffix: suffixOf?.() });
};
export const loadEpisode = (dir: string, options = {}) =>
  invokeAsync({ op: "ingestLoad", dir, ...options }, 900000);
export const recordingOf = (dir: string, first?: string) =>
  invokeAsync({ op: "ingestRecording", dir, first }, 7200000);
export const joinedLines = (joined: unknown) => call("ingestJoinedLines", { joined });
export const listEpisode = (dir: string) => invokeAsync({ op: "ingestList", dir });
export const readPodio = (files: unknown) => invokeAsync({ op: "ingestReadPodio", files });
export async function runPodioPrep(
  dir: string,
  options: import("../../src/ingest/podio.ts").PodioPrepOptions,
) {
  type Event = string | { part: string; hosts: ("josh" | "ian")[]; prepDir: string };
  const { events, prepared } = await invokeAsync<{ events: Event[]; prepared: unknown[] }>(
    { op: "ingestPrep", dir, deadlineMs: options.deadlineMs },
    options.deadlineMs + 5000,
  );
  for (const event of events) {
    if (typeof event === "string") options.onProgress(event);
    else options.onPart(event.part, event.hosts, event.prepDir);
  }
  return prepared;
}
export const scan = (files: unknown) => call("ingestScan", { files });
export const filesOf = (part: unknown) => call("ingestFiles", { part });
export const audioDelayFramesOf = (analysis: string, where: string) =>
  call("ingestDelay", { analysis, where });
export const wordsOfTranscript = (value: unknown, delay: number, where: string) =>
  call("ingestWords", { value, delay, where });
export const bleepsOfManifest = (value: unknown, delay: number, where: string) =>
  call("ingestBleeps", { value, delay, where });
function call(op: string, fields: object) {
  const r = response({ op, ...fields });
  if (r.error === "ScanError") throw new ScanError(r.message);
  if (r.error) throw new Error(r.message);
  return r.ok;
}
export const run = (program: string, args: string[], options: StreamOptions) =>
  invokeAsync({ op: "ingestRun", program, args, ...options }, options.deadlineMs + 5000);
export async function runStreaming(program: string, args: string[], options: StreamOptions) {
  const child = spawn(new URL("../out/yarpod", import.meta.url).pathname, [], {
    timeout: options.deadlineMs + 5000,
  });
  const ended = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  let errors = "";
  child.stderr.on("data", (b) => {
    errors += b;
  });
  child.stdin.end(JSON.stringify({ op: "ingestStream", program, args, ...options }));
  let finished = false;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const r = JSON.parse(line);
      if (r.error) throw new Error(r.message);
      if (r.chunk !== undefined) options.onStdout?.(Buffer.from(r.chunk, "hex"));
      else {
        for (const text of r.ok) options.onStderrLine?.(text);
        finished = true;
      }
    }
  } finally {
    if (!finished) child.kill();
    await ended;
  }
  if (!finished || (await ended) !== 0) throw new Error(`stream failed: ${errors}`);
}
export async function decodeSound(
  path: string,
  rate: number,
  deadlineMs: number,
  receive: (samples: Int16Array) => void,
  stretch?: Stretch,
) {
  const window = stretch && { start: stretch.start, end: stretch.start + stretch.frames };
  const samples = await invokeAsync<number[]>(
    { op: "ingestDecode", path, rate, deadlineMs, window },
    deadlineMs + 5000,
  );
  receive(Int16Array.from(samples));
}
export const mediaOfProbe = (path: string, probed: unknown, role: string) =>
  call("ingestMedia", { path, probed, role });
export const probe = (path: string, role: string) => invokeAsync({ op: "ingestProbe", path, role });
export const firstChangeOf = (frames: unknown) => call("ingestChange", { frames });
export const framesOfScan = (path: string, scan: string) => call("ingestFrames", { path, scan });
export const scanArgsOf = (path: string, codec: string) => call("ingestScanArgs", { path, codec });
export const refusalOf = (path: string, change: unknown) => call("ingestRefusal", { path, change });
export const requireSteadyPicture = async (path: string) => {
  await invokeAsync({ op: "ingestSteady", path }, 940000);
};
export const activeRangesOf = (log: string, frames: number) =>
  call("ingestActive", { log, frames });
export const activeRangesOfShare = (media: unknown) =>
  invokeAsync({ op: "ingestActiveShare", media });
export function clapDetector() {
  const samples: number[] = [];
  return {
    push(chunk: Int16Array) {
      for (const x of chunk) samples.push(x);
    },
    finish() {
      return call("ingestClapTimes", { samples });
    },
  };
}
export const levelsOf = async (path: string) =>
  Float32Array.from(await invokeAsync<number[]>({ op: "ingestLevels", path }, 620000));
export const talkingOf = (levels: Float32Array) =>
  Uint8Array.from(call("ingestTalking", { levels: [...levels] }));
export const firstOf = ([a, b]: [Uint8Array, Uint8Array], other: Uint8Array) =>
  call("ingestFirst", { a: [...a], b: [...b], other: [...other] });
export const turnsOf = (episode: unknown, options = {}) =>
  call("ingestTurns", { episode, ...options });
export const FILE_FRAMES_PER_PEAK = 1;
export const filePeaksOf = (path: string) => invokeAsync({ op: "ingestFilePeaks", path });
export const peaksOf = (episode: unknown, framesPerPeak: number) =>
  invokeAsync({ op: "ingestPeaks", episode, framesPerPeak }, 620000);
export const finePeaksOf = (episode: unknown, window: Range) =>
  invokeAsync({ op: "ingestFinePeaks", episode, window });
