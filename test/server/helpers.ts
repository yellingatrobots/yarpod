// Stand-ins for the modules the server is given, and a server on an ephemeral
// port to ask through real HTTP.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import type { Frame, Range } from "../../src/core/time.ts";
import type {
  ChunkRequest,
  Decision,
  Episode,
  Media,
  Peaks,
  Slot,
  Take,
  Timeline,
  Turn,
} from "../../src/core/types.ts";
import type { ModelView } from "../../src/server/api.ts";
import { createApp, type AppDeps } from "../../src/server/app.ts";
import type { ArtSize } from "../../src/server/art.ts";
import { fitSaved } from "../../src/server/fit.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";
import { openProposals } from "../../src/server/proposals.ts";
import { VideoOverError } from "../../src/generate/index.ts";
import { openStore } from "../../src/server/store.ts";

export function media(path: string, frames: Frame): Media {
  return { path, frames, width: 1280, height: 720, hasVideo: true, hasAudio: true };
}

function take(host: Take["host"]): Take {
  return {
    host,
    media: media(`/nowhere/${host}.mov`, 1000),
    words: [{ text: `secret-word-of-${host}`, start: 1, end: 2, confidence: 1 }],
    bleeps: [],
    away: [],
  };
}

export const EPISODE_FRAMES = 1000;

export const episode: Episode = {
  number: 99,
  dir: "/nowhere",
  frames: EPISODE_FRAMES,
  parts: [
    {
      id: "pt1",
      offset: 0,
      frames: EPISODE_FRAMES,
      takes: { josh: take("josh"), ian: take("ian") },
      shares: [
        {
          id: "screenshare1",
          media: media("/nowhere/s.mp4", 500),
          active: [{ start: 10, end: 200 }],
        },
      ],
      claps: [30],
    },
  ],
  assets: {
    opening: media("/nowhere/opening.mp4", 529),
    codingOpening: media("/nowhere/coding.mp4", 940),
    closing: media("/nowhere/closing.mp4", 295),
    transitionMusic: media("/nowhere/music.aif", 6000),
  },
};

export class StandInDecisionError extends Error {}

export function show(start: Frame, end: Frame): Decision {
  return { id: "show", kind: "show", origin: "user", reason: "", range: { start, end } };
}

export function cut(id: string, start: Frame, end: Frame): Decision {
  return {
    id,
    kind: "cut",
    origin: "user",
    reason: "",
    range: { start, end },
    cover: null,
    certainty: "certain",
    audio: defaultCutAudio(),
  };
}

export function slot(video: Media | null = null): Slot {
  return {
    video,
    voiceOver: null,
    musicHeadFrames: 149,
    still: null,
    model: null,
    seconds: null,
    stillPrompt: "",
    motionPrompt: "",
  };
}

export function segment(id: string, at: Frame, title: string, filled: Slot = slot()): Decision {
  const audio = defaultCutAudio();
  return {
    id,
    kind: "segment",
    origin: "user",
    reason: "",
    stop: at,
    at,
    title,
    slot: filled,
    audio,
  };
}

export function closing(filled: Slot = slot()): Decision {
  return { id: "closing", kind: "closing", origin: "user", reason: "", slot: filled };
}

/** Stands in for core's parser: one show, cuts inside the episode, slots and art as they come, ids unique. */
export function parseDecisions(value: unknown, of: Episode): Decision[] {
  if (!Array.isArray(value)) throw new StandInDecisionError("decisions is not a list");
  const decisions = value as Decision[];
  const ids = new Set<string>();
  let shows = 0;
  for (const decision of decisions) {
    if (ids.has(decision.id))
      throw new StandInDecisionError(`two decisions have id ${decision.id}`);
    ids.add(decision.id);
    if (decision.kind === "segment" || decision.kind === "closing") continue;
    if (decision.kind === "art" || decision.kind === "notes") continue;
    if (decision.kind === "show") shows += 1;
    else if (decision.kind !== "cut") throw new StandInDecisionError(`kind ${decision.kind}`);
    const { start, end } = decision.range;
    if (!(Number.isInteger(start) && Number.isInteger(end) && 0 <= start && start <= end)) {
      throw new StandInDecisionError(`${decision.id}: not a range`);
    }
    if (end > of.frames) throw new StandInDecisionError(`${decision.id} ends after the episode`);
  }
  if (shows !== 1) throw new StandInDecisionError(`${shows} show decisions, not one`);
  return decisions;
}

/** Stands in for core's derive: the show's length in black. */
export function derive(_episode: Episode, decisions: readonly Decision[]): Timeline {
  const theShow = decisions.find((decision) => decision.kind === "show");
  if (theShow === undefined) throw new Error("assertion failed: no show");
  const frames = theShow.range.end - theShow.range.start;
  return {
    frames,
    shots:
      frames === 0
        ? []
        : [{ out: { start: 0, end: frames }, source: { kind: "black" }, decision: null }],
    sounds: [],
    markers: decisions.map((decision) => ({ decision: decision.id, kind: decision.kind, out: 0 })),
  };
}

export const turns: Turn[] = [
  {
    host: "josh",
    range: { start: 24, end: 48 },
    words: [{ text: "hello", range: { start: 24, end: 48 } }],
  },
];

export interface Calls {
  chunks: { request: ChunkRequest; timeline: Timeline; cacheDir: string }[];
  stills: { out: Frame; width: number }[];
  finals: { outPath: string; timeline: Timeline }[];
  peaks: number[];
  /** The windows fine peaks were asked for. */
  finePeaks: Range[];
  log: string[];
  proposes: { note?: string; runner?: string }[];
  setups: { segmentId: string; decisions: readonly Decision[] }[];
  enhances: { text: string; target: string; still?: string }[];
  stillSets: Parameters<GenerateDeps["stills"]>[0][];
  videos: Parameters<GenerateDeps["video"]>[0][];
  bakeoffs: Parameters<GenerateDeps["bakeoff"]>[0][];
  /** What was given back because it was never sent. */
  released: string[];
  filed: string[];
  scales: { source: string; target: string; size: ArtSize }[];
  masters: string[];
}

export const MODELS: ModelView[] = [
  {
    id: "seedance",
    name: "Seedance",
    provider: "ByteDance",
    gate: "blocks-real-people",
    gateNote: "flagged content returns an error",
    credits8: 560.8,
    credits10: 700,
    credits12: 840,
    output: "720p, silent",
  },
  {
    id: "short-only",
    name: "Short Only",
    provider: "Nobody",
    gate: "none",
    gateNote: "",
    credits8: 100,
    credits10: null,
    credits12: null,
    output: "720p, with sound",
  },
];

/** What the stand-in proposer proposes. */
export const PROPOSED: Decision[] = [show(0, 60), cut("proposed-cut", 10, 20)];

export interface Harness {
  readonly url: string;
  readonly port: number;
  readonly stateDir: string;
  /** The stand-in library; its folder for the episode is `ASSETS/episode99`. */
  readonly libraryDir: string;
  /** The episode's own folder. */
  readonly assetsDir: string;
  /** Everything the harness made lies under this. */
  readonly root: string;
  readonly uiDir: string;
  readonly coreDir: string;
  readonly calls: Calls;
  close(): Promise<void>;
}

export interface HarnessOptions {
  /** Reuse a state folder, as a restart does. */
  stateDir?: string;
  /** The Comfy key this machine has, which no line of the event log may hold. */
  secret?: string;
  /** The show a new episode starts with. */
  showFrames?: Frame;
  overrides?: Partial<AppDeps>;
}

/** For what a test did not stand in for: using it is that test's mistake. */
function notStoodIn(name: string): () => never {
  return () => {
    throw new Error(`${name} has no stand-in in this test`);
  };
}

export async function tempDir(name: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `yarpod-${name}-`));
}

export async function startServer(options: HarnessOptions = {}): Promise<Harness> {
  const root = await tempDir("server");
  const stateDir = options.stateDir ?? join(root, "state");
  const uiDir = join(root, "ui");
  const coreDir = join(root, "core");
  const cacheDir = join(root, "cache");
  const libraryDir = join(root, "library");
  const assetsDir = join(root, "ep99");
  for (const dir of [stateDir, uiDir, coreDir, cacheDir, libraryDir]) {
    await mkdir(dir, { recursive: true });
  }
  await writeFile(join(uiDir, "index.html"), "<!doctype html><title>yarpod</title>");

  const calls: Calls = {
    chunks: [],
    stills: [],
    finals: [],
    peaks: [],
    finePeaks: [],
    log: [],
    proposes: [],
    setups: [],
    enhances: [],
    stillSets: [],
    videos: [],
    bakeoffs: [],
    released: [],
    filed: [],
    scales: [],
    masters: [],
  };

  // Files into the stand-in library as generate's filing does, without its numbering.
  const fileInto = (folder: string) => async (filing: Parameters<GenerateDeps["fileVideo"]>[0]) => {
    const dir = join(filing.folder, folder);
    await mkdir(dir, { recursive: true });
    const target = join(dir, `${filing.name}${extname(filing.source)}`);
    await copyFile(filing.source, target);
    calls.filed.push(target);
    return target;
  };
  const generate: GenerateDeps = {
    models: () => MODELS,
    ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 560.8 }),
    balance: async () => ({ credits: 2190 }),
    sent: (request) => `the ${request.kind} scaffold around: ${request.prompt}`,
    // As many alternates as asked for: a picture, a refusal, a failure, and round again.
    stills: async (request, watch) => {
      calls.stillSets.push(request);
      watch?.started?.();
      const alternates: Awaited<ReturnType<GenerateDeps["stills"]>> = [];
      for (let index = 0; index < (request.count ?? 3); index += 1) {
        const file = join(request.outDir, `${request.name}_${index + 1}.png`);
        if (index % 3 === 0) await writeFile(file, "png");
        const alternate = (
          [
            { kind: "image", file, reply: "A hand.", threadId: "t-1" },
            { kind: "refused", words: "I can't create that image." },
            { kind: "failed", error: "codex exited with 1" },
          ] as const
        )[index % 3]!;
        alternates.push(alternate);
        watch?.settled?.(index, alternate);
      }
      return alternates;
    },
    video: async (request, watch) => {
      calls.videos.push(request);
      await watch?.submitting?.();
      await watch?.submitted?.(`comfy-${calls.videos.length}`, 560.8);
      const file = join(request.outDir, `${request.name}.mp4`);
      await writeFile(file, "mp4");
      return { kind: "accepted", modelId: request.modelId, file, credits: 560.8 };
    },
    collect: notStoodIn("generate.collect"),
    // The first model makes a video, the second refuses, any other loses contact.
    bakeoff: async (request, watch) => {
      calls.bakeoffs.push(request);
      for (const [index, model] of request.modelIds.entries()) {
        await watch.submitting(model);
        await watch.submitted(model, `comfy-${model}`, 100);
        const file = join(request.outDir, `${request.name}_${model}.mp4`);
        if (index === 0) {
          await writeFile(file, "mp4");
          await watch.ended(model, { kind: "accepted", modelId: model, file, credits: 100 });
        } else if (index === 1) {
          const words = "No real people.";
          await watch.ended(model, { kind: "refused", modelId: model, stage: "execution", words });
        } else {
          await watch.ended(model, { kind: "failed", error: new VideoOverError("lost contact") });
        }
      }
    },
    releaseUnsent: async (model, label) => void calls.released.push(`${model}/${label}`),
    fileStill: fileInto("GFX"),
    fileVideo: fileInto("BUMPERS"),
    // Writes what it was asked for instead of a picture, so a test can read the size back.
    scaleStill: async (source, target, size) => {
      calls.scales.push({ source, target, size });
      await writeFile(target, `${size.width}x${size.height} of ${await readFile(source, "utf8")}`);
    },
  };
  let clock = Date.UTC(2026, 11, 16);
  // As `serve` in main.ts opens it.
  const store = await fitSaved({
    store: await openStore({
      dir: stateDir,
      now: () => new Date((clock += 1000)),
      secret: async () => options.secret ?? null,
      defaults: [show(0, options.showFrames ?? 100)],
      log: (message) => calls.log.push(message),
    }),
    episode: options.overrides?.episode ?? episode,
    parseDecisions: options.overrides?.parseDecisions ?? parseDecisions,
    DecisionError: options.overrides?.DecisionError ?? StandInDecisionError,
    log: (message) => calls.log.push(message),
  });

  const app = createApp({
    episode,
    store,
    derive,
    parseDecisions,
    DecisionError: StandInDecisionError,
    defaultDecisions: () => [show(0, options.showFrames ?? 100)],
    turnsOf: () => turns,
    peaksOf: async (_episode, framesPerPeak): Promise<Peaks> => {
      calls.peaks.push(framesPerPeak);
      return { framesPerPeak, hosts: { josh: [0, 0.5], ian: [1, 0.25] } };
    },
    // One value per frame, the frame's own number in hundredths, for both hosts.
    finePeaksOf: async (_episode, window) => {
      calls.finePeaks.push(window);
      const values = Array.from(
        { length: window.end - window.start },
        (_, at) => (window.start + at) / 100,
      );
      return { peaksPerFrame: 1, range: window, hosts: { josh: values, ian: values } };
    },
    filePeaksOf: notStoodIn("filePeaksOf"),
    renderChunk: async (_episode, timeline, request, dir) => {
      calls.chunks.push({ request, timeline, cacheDir: dir });
      const path = join(dir, `${request.kind}-${request.range.start}-${request.range.end}`);
      await writeFile(path, `${request.kind} ${request.range.start}..${request.range.end}`);
      return { path, renderMs: 12.4 };
    },
    renderStill: async (_episode, _timeline, out, width, dir) => {
      calls.stills.push({ out, width });
      const path = join(dir, `still-${out}-${width}.jpg`);
      await writeFile(path, `jpeg ${out} ${width}`);
      return { path };
    },
    renderShare: async (share, frame, dir) => {
      const path = join(dir, `share-${frame}.jpg`);
      await writeFile(path, `jpeg of ${share.path} at ${frame}`);
      return { path };
    },
    renderFinal: async (_episode, timeline, outPath, onProgress) => {
      calls.finals.push({ outPath, timeline });
      onProgress(0.5);
      onProgress(1);
    },
    propose: async (_episode, options) => {
      calls.proposes.push(options);
      return { decisions: PROPOSED, log: { runner: options.runner ?? "claude", raw: "{}" } };
    },
    setupFor: async (_episode, decisions, segmentId) => {
      calls.setups.push({ segmentId, decisions });
      return { topic: `About ${segmentId}`, bullets: ["One.", "Two."], log: { secret: true } };
    },
    enhance: async (text, target, options) => {
      calls.enhances.push({ text, target, ...options });
      return { text: `${text}, in detail`, log: { secret: true } };
    },
    writeNotes: async () => ({
      summary: "They talk.",
      chapters: [{ title: "Talk", segment: null, at: 0 }],
      heard: "words",
      log: { secret: true },
    }),
    heardKey: () => "words",
    generate,
    master: async (mov) => {
      calls.masters.push(mov);
      const mastered = `${mov.slice(0, -extname(mov).length)}_mastered.mp4`;
      await writeFile(mastered, `the master of ${basename(mov)}`);
      return mastered;
    },
    probe: async (path) => media(path, basename(path).length),
    proposals: openProposals(join(stateDir, "proposals")),
    voice: {
      limitMs: 1000,
      devices: notStoodIn("voice.devices"),
      record: notStoodIn("voice.record"),
      measure: notStoodIn("voice.measure"),
      finalize: notStoodIn("voice.finalize"),
      speech: notStoodIn("voice.speech"),
    },
    learn: {
      readState: notStoodIn("learn.readState"),
      correctionsOf: notStoodIn("learn.correctionsOf"),
      notesOf: notStoodIn("learn.notesOf"),
      draftLesson: notStoodIn("learn.draftLesson"),
      replay: notStoodIn("learn.replay"),
      instructionsPath: join(root, "no-instructions.md"),
    },
    now: () => new Date(Date.UTC(2026, 11, 16, 12)),
    proposeOnFirstOpen: false,
    dirs: {
      ui: uiDir,
      core: coreDir,
      config: join(root, "config"),
      cache: cacheDir,
      final: join(root, "final"),
      generated: join(stateDir, "generated"),
      assets: assetsDir,
      library: libraryDir,
    },
    log: (message) => calls.log.push(message),
    ...options.overrides,
  });

  const server = createServer(app);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    stateDir,
    libraryDir,
    assetsDir,
    root,
    uiDir,
    coreDir,
    calls,
    close: () =>
      new Promise((done, fail) => {
        app.close();
        server.close((error) => (error ? fail(error) : done()));
        server.closeAllConnections();
      }),
  };
}

export async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url);
  return { status: response.status, body: await response.json() };
}

export async function postJson(
  url: string,
  value: unknown,
): Promise<{ status: number; body: any }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });
  return { status: response.status, body: await response.json() };
}

/** A GET whose path goes out exactly as written, which `fetch` would normalise. */
export function getRaw(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const request = httpRequest(
      { host: "127.0.0.1", port, path, method: "GET", headers },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          done({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    request.on("error", fail);
    request.end();
  });
}

/**
 * Open the event stream and collect its messages. `next()` resolves with the
 * next message, and fails when none comes in time.
 */
export function openEvents(harness: Harness): Promise<{ next(): Promise<any>; close(): void }> {
  return new Promise((opened, fail) => {
    const request = httpRequest(
      { host: "127.0.0.1", port: harness.port, path: "/api/events", method: "GET" },
      (response) => {
        const received: unknown[] = [];
        const waiting: ((event: unknown) => void)[] = [];
        let buffer = "";
        response.setEncoding("utf8");
        response.on("data", (text: string) => {
          buffer += text;
          for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
            const message = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (!message.startsWith("data: ")) throw new Error(`not an event: ${message}`);
            const event: unknown = JSON.parse(message.slice("data: ".length));
            const waiter = waiting.shift();
            if (waiter) waiter(event);
            else received.push(event);
          }
        });
        opened({
          next: () =>
            new Promise((done, late) => {
              if (received.length > 0) return done(received.shift());
              const timer = setTimeout(() => late(new Error("no event within 2 s")), 2000);
              waiting.push((event) => {
                clearTimeout(timer);
                done(event);
              });
            }),
          close: () => request.destroy(),
        });
      },
    );
    request.on("error", (error: Error & { code?: string }) => {
      if (error.code !== "ECONNRESET") fail(error);
    });
    request.end();
  });
}

/** Wait for a job to end, by asking `/api/jobs`, and return its last event. */
export async function jobEnd(harness: Harness, job: string): Promise<any> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const listed = (await getJson(`${harness.url}/api/jobs`)).body as any[];
    const found = listed.find((event) => event.job === job);
    if (found !== undefined && found.state !== "running") return found;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`${job} did not end within 2 s`);
}
