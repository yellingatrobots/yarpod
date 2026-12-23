/**
 * The HTTP interface of `docs/design/api.md`. Everything the server needs
 * from the other modules arrives in `deps`, so tests pass stand-ins.
 */
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { RunnerChoice } from "../assist/index.ts";
import type { FilePeaks, FinePeaks } from "../ingest/index.ts";
import { assert } from "../core/assert.ts";
import { CHUNK_FRAMES, OUTPUT_WIDTH, STILLS_COUNT_DEFAULT } from "../core/rules.ts";
import { range, type Frame, type Range } from "../core/time.ts";
import type {
  ChunkRequest,
  Decision,
  Episode,
  Media,
  Peaks,
  Timeline,
  Turn,
  VoiceOver,
} from "../core/types.ts";
import { wholeVoiceOver } from "../core/index.ts";
import {
  episodeViewOf,
  type BakeoffResult,
  type JobKind,
  type Op,
  type ProposalSummary,
  type ServerEvent,
  type State,
  type StillCandidate,
  type StillsTarget,
} from "./api.ts";
import { ART, fileArt, newestArt, type ArtKind } from "./art.ts";
import type { Enhance, SetupFor } from "./deps.ts";
import {
  STILL_EXTENSIONS,
  isInside,
  mediaFileInside,
  mediaTypeOf,
  requireFinalizeFiles,
  requireFinalizedIsNotRecorded,
  requireSlotMediaInside,
} from "./files.ts";
import { createFilePeaks } from "./file-peaks.ts";
import { createFineWindows } from "./fine.ts";
import { trimToEpisode } from "./fit.ts";
import { assetsDirOf, type BakeoffEntry, type GenerateDeps } from "./generation.ts";
import { createJobs, type JobReport } from "./jobs.ts";
import { acceptLesson, openLessons, runLearn, type LearnDeps } from "./learn.ts";
import { RequestError, applyOps, parseChangeRequest } from "./ops.ts";
import { logged, type Ended, type LogLine, type VideoOutcome } from "./lineage.ts";
import { carrySlots, sameButArt, type Proposals } from "./proposals.ts";
import {
  lessonOf,
  parseBakeoff,
  parseEnhance,
  parseLearn,
  parsePick,
  parseRender,
  parseStartingPoint,
  parseStills,
  parseVideo,
  parseVoiceStart,
  revisionOf,
} from "./requests.ts";
import { readSettings, saveSettings } from "./settings.ts";
import { createStatic } from "./static.ts";
import { createStillSets } from "./stills.ts";
import type { Store } from "./store.ts";
import { finalizeKeepDirOf, notFinalized, rawPathOf, type Recording, type Voice } from "./voice.ts";
import { createWithout } from "./without.ts";

export interface AppDeps {
  readonly episode: Episode;
  readonly store: Store;
  readonly derive: (episode: Episode, decisions: readonly Decision[]) => Timeline;
  readonly parseDecisions: (value: unknown, episode: Episode) => Decision[];
  /** What `parseDecisions` throws when the decisions are wrong, as opposed to the program. */
  readonly DecisionError: new (...args: never[]) => Error;
  readonly defaultDecisions: (episode: Episode) => Decision[];
  readonly turnsOf: (episode: Episode) => Turn[];
  readonly peaksOf: (episode: Episode, framesPerPeak: number) => Promise<Peaks>;
  /** Loudness drawn closely, for a window of the source clock, cut down to the episode. */
  readonly finePeaksOf: (episode: Episode, window: Range) => Promise<FinePeaks>;
  /** The loudness of a whole sound file, a value a frame. */
  readonly filePeaksOf: (path: string) => Promise<FilePeaks>;
  readonly renderChunk: (
    episode: Episode,
    timeline: Timeline,
    request: ChunkRequest,
    cacheDir: string,
  ) => Promise<{ path: string; renderMs: number }>;
  readonly renderStill: (
    episode: Episode,
    timeline: Timeline,
    out: Frame,
    width: number,
    cacheDir: string,
  ) => Promise<{ path: string }>;
  readonly renderFinal: (
    episode: Episode,
    timeline: Timeline,
    outPath: string,
    onProgress: (fraction: number) => void,
  ) => Promise<void>;
  /** A starting point for the episode. `log` is kept with the proposal as it comes. */
  readonly propose: (
    episode: Episode,
    options: { note?: string; runner?: RunnerChoice },
  ) => Promise<{ decisions: Decision[]; log: unknown }>;
  readonly setupFor: SetupFor;
  readonly enhance: Enhance;
  readonly generate: GenerateDeps;
  /** `podio master` on a final render; resolves to the mastered file. */
  readonly master: (mov: string) => Promise<string>;
  /** A generated video, measured. */
  readonly probe: (path: string) => Promise<Media>;
  readonly proposals: Proposals;
  /** podio's microphones and recordings, for voice-over. */
  readonly voice: Voice;
  readonly learn: LearnDeps;
  readonly now: () => Date;
  /** Whether an episode with no stored decisions gets a starting point at once, applied. */
  readonly proposeOnFirstOpen: boolean;
  readonly dirs: {
    /** `src/ui`, served at `/` and `/ui/`. */
    readonly ui: string;
    /** `src/core`, served at `/core/`. */
    readonly core: string;
    /** This machine's yarpod settings, shared by every episode. */
    readonly config: string;
    /** Handed to the renderer for chunks and stills. */
    readonly cache: string;
    /** Where a final render is written. */
    readonly final: string;
    /** `<state>/generated`: candidates and results, before any is filed. */
    readonly generated: string;
    /** `$YELLING_AT_ROBOTS_LIBRARY`, where chosen stills and finished videos are filed. */
    readonly library: string;
  };
  /** Where a failure the browser only sees as a 500 is written in full. */
  readonly log: (message: string) => void;
  /** Names this run in its jobs' ids; a real server gives one per start. */
  readonly jobRun?: string;
}

/** A request handler for `http.createServer`, and the way to let go of what it holds open. */
export interface App {
  (request: IncomingMessage, response: ServerResponse): void;
  /** End the event streams, so the server can close. */
  close(): void;
}

/** One loudness value per quarter second: fine enough to see a word, 4 values a second to send. */
export const FRAMES_PER_PEAK: Frame = 6;
/** The longest window of fine peaks one request may ask for: two minutes. */
export const FINE_PEAKS_FRAMES_MAX: Frame = 2880;
export const STILL_WIDTH_DEFAULT = 320;
export const STILL_WIDTH_MIN = 16;
/** A change is a few decisions; a megabyte is far more than any real one. */
const BODY_BYTES_MAX = 1024 * 1024;
/** One per open tab, with room to spare. */
const EVENT_CLIENTS_MAX = 32;
/** A tab that has stopped reading is dropped rather than buffered for without end. */
const EVENT_BACKLOG_BYTES_MAX = 1024 * 1024;

const NO_STORE = { "cache-control": "no-store" } as const;

/** The names a browser on this machine reaches the server by. */
const LOCAL_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

/**
 * Listening on the loopback address does not keep other sites out: a page
 * anywhere can make this machine's browser send a request here. Such a
 * request names another host (a name rebound to 127.0.0.1) or, when it
 * changes something, another origin.
 */
function refuseOtherSites(request: IncomingMessage): void {
  const host = request.headers.host ?? "";
  if (!LOCAL_HOSTS.includes(host.replace(/:\d+$/, ""))) {
    throw new RequestError(403, "this server answers only as localhost");
  }
  const origin = request.headers.origin;
  if (request.method !== "GET" && origin !== undefined && origin !== `http://${host}`) {
    throw new RequestError(403, "a change must come from the editor's own page");
  }
}

interface Current {
  readonly revision: number;
  readonly decisions: readonly Decision[];
  /** Derived once, when the revision was made. */
  readonly timeline: Timeline;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    ...NO_STORE,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

async function sendFile(response: ServerResponse, path: string, headers: Record<string, string>) {
  const info = await stat(path);
  response.writeHead(200, { ...NO_STORE, ...headers, "content-length": info.size });
  await pipeline(createReadStream(path), response);
}

/** The body as JSON. An empty body is `whenEmpty`, when one is given. */
function readJson(request: IncomingMessage, whenEmpty?: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let refused = false;
    request.on("data", (chunk: Buffer) => {
      if (refused) return;
      bytes += chunk.length;
      if (bytes > BODY_BYTES_MAX) {
        refused = true;
        reject(new RequestError(413, `the body is larger than ${BODY_BYTES_MAX} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    request.on("error", reject);
    request.on("end", () => {
      if (refused) return;
      if (bytes === 0 && whenEmpty !== undefined) {
        resolve(whenEmpty);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new RequestError(400, "the body is not JSON"));
      }
    });
  });
}

/** A query value that must be a whole number, or `fallback` when it is absent. */
function wholeParam(query: URLSearchParams, name: string, fallback: number | null): number {
  const text = query.get(name);
  if (text === null) {
    if (fallback === null) throw new RequestError(400, `${name} is missing`);
    return fallback;
  }
  if (!/^\d{1,9}$/.test(text)) throw new RequestError(400, `${name} is not a whole number`);
  return Number(text);
}

/**
 * What a request asks for. The path is taken as sent: a URL parser would
 * resolve `..` before it could be refused.
 */
function askedOf(request: IncomingMessage): {
  path: string;
  query: URLSearchParams;
  method: string;
} {
  const url = request.url ?? "/";
  const mark = url.indexOf("?");
  return {
    path: mark === -1 ? url : url.slice(0, mark),
    query: new URLSearchParams(mark === -1 ? "" : url.slice(mark + 1)),
    method: request.method ?? "GET",
  };
}

/** The kind a chunk route's pattern let through. */
function chunkKindOf(text: string | undefined): ChunkRequest["kind"] {
  assert(text === "video" || text === "audio", `not a kind of chunk: ${text}`);
  return text;
}

export function createApp(deps: AppDeps): App {
  const { episode, store } = deps;
  const episodeView = episodeViewOf(episode);
  const files = createStatic({ ui: deps.dirs.ui, core: deps.dirs.core });

  function parse(value: unknown): Decision[] {
    try {
      return deps.parseDecisions(value, episode);
    } catch (error) {
      if (error instanceof deps.DecisionError) throw new RequestError(422, error.message);
      throw error;
    }
  }

  function start(): Current {
    const saved = store.saved;
    if (saved === null) {
      const decisions = deps.defaultDecisions(episode);
      return { revision: 0, decisions, timeline: deps.derive(episode, decisions) };
    }
    let decisions: Decision[];
    try {
      decisions = parse(saved.decisions);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`the decisions saved in ${store.dir} do not fit the episode: ${message}`, {
        cause: error,
      });
    }
    return { revision: saved.revision, decisions, timeline: deps.derive(episode, decisions) };
  }

  let current = start();
  let closed = false;

  // Events

  const clients = new Set<ServerResponse>();

  function send(client: ServerResponse, event: ServerEvent): void {
    client.write(`data: ${JSON.stringify(event)}\n\n`);
    if (client.writableLength > EVENT_BACKLOG_BYTES_MAX) client.destroy();
  }

  function broadcast(event: ServerEvent): void {
    for (const client of clients) send(client, event);
  }

  const jobs = createJobs({
    tell: broadcast,
    log: deps.log,
    ...(deps.jobRun === undefined ? {} : { run: deps.jobRun }),
  });

  function events(response: ServerResponse): void {
    if (closed) throw new RequestError(503, "the server is closing");
    if (clients.size >= EVENT_CLIENTS_MAX) {
      throw new RequestError(503, `more than ${EVENT_CLIENTS_MAX} event streams are open`);
    }
    response.writeHead(200, { ...NO_STORE, "content-type": "text/event-stream" });
    clients.add(response);
    response.on("close", () => clients.delete(response));
    // A stream that reconnects has missed what happened in between.
    send(response, { type: "state", revision: current.revision });
    for (const event of jobs.list()) send(response, event);
  }

  // State

  function stateOf(now: Current): State {
    return {
      revision: now.revision,
      episode: episodeView,
      decisions: now.decisions,
      timeline: now.timeline,
    };
  }

  /** Changes wait for each other, so each one sees the revision the last one made. */
  let changeLast: Promise<unknown> = Promise.resolve();

  /** Where a slot's media may lie when the browser names it. */
  const slotMediaRoots: readonly string[] = [store.dir, deps.dirs.library];

  function slotMediaPathsOf(decisions: readonly Decision[]): string[] {
    const paths: string[] = [];
    for (const decision of decisions) {
      if (decision.kind !== "segment" && decision.kind !== "closing") continue;
      const { video, voiceOver } = decision.slot;
      for (const media of [video, voiceOver?.recorded ?? null, voiceOver?.finalized ?? null]) {
        if (media !== null) paths.push(media.path);
      }
    }
    return paths;
  }

  /**
   * Refuse slot media the decisions did not hold before, unless it is a file
   * in the state folder or the library. What they held is not asked about
   * again: the server put it there or it passed this check, and its file may
   * have gone since. Whether a voice-over's two files are one file is asked
   * of every voice-over, held before or not: a file can become a link.
   */
  async function requireSlotMediaConfined(
    after: readonly Decision[],
    before: readonly Decision[],
  ): Promise<void> {
    const held = new Set(slotMediaPathsOf(before));
    for (const path of slotMediaPathsOf(after)) {
      if (!held.has(path)) await requireSlotMediaInside(path, slotMediaRoots);
    }
    for (const decision of after) {
      if (decision.kind !== "segment" && decision.kind !== "closing") continue;
      const voiceOver = decision.slot.voiceOver;
      if (voiceOver !== null) await requireFinalizedIsNotRecorded(decision.id, voiceOver);
    }
  }

  /**
   * Change the decisions. `make` sees the decisions as they stand when its
   * turn comes and says what they become; what it throws changes nothing.
   * `from` says whose decisions these are: the browser's slot media is
   * confined, the server's own is not.
   */
  function mutate(
    from: "browser" | "server",
    make: (before: Current) => {
      readonly decisions: readonly { readonly id: string }[];
      readonly ops: readonly Op[];
    },
  ): Promise<State> {
    const result = changeLast.then(async () => {
      const before = current;
      const made = make(before);
      const decisions = parse(made.decisions);
      if (from === "browser") await requireSlotMediaConfined(decisions, before.decisions);
      const timeline = deps.derive(episode, decisions);
      const revision = before.revision + 1;
      await store.commit({ revision, decisions, ops: made.ops });
      assert(current === before, "the decisions changed while a change was being saved");
      current = { revision, decisions, timeline };
      setups.clear();
      broadcast({ type: "state", revision });
      return stateOf(current);
    });
    changeLast = result.catch(() => undefined);
    return result;
  }

  function requireRevision(revision: number, before: Current): void {
    if (revision !== before.revision) {
      throw new RequestError(
        409,
        `revision ${revision} is not the current one, ${before.revision}`,
      );
    }
  }

  function change(body: unknown): Promise<State> {
    const request = parseChangeRequest(body);
    return mutate("browser", (before) => {
      requireRevision(request.revision, before);
      return { decisions: applyOps(before.decisions, request.ops), ops: request.ops };
    });
  }

  // The starting point

  interface Proposal {
    readonly summary: ProposalSummary;
    readonly decisions: readonly Decision[];
    readonly timeline: Timeline;
  }

  /** Proposals as read and derived. A proposal never changes once it is kept. */
  const proposalsRead = new Map<number, Proposal>();

  async function proposalOf(n: number): Promise<Proposal> {
    const known = proposalsRead.get(n);
    if (known !== undefined) return known;
    const stored = await deps.proposals.read(n);
    if (stored === null) throw new RequestError(404, `there is no proposal ${n}`);
    let decisions: Decision[];
    try {
      decisions = parse(stored.decisions);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      // The episode may measure shorter than when the proposal was made. It is
      // read trimmed, as the saved decisions are at the start; the file stays.
      const trimmed = trimToEpisode(stored.decisions, episode.frames);
      if (trimmed.trims.length === 0) {
        throw new RequestError(422, `proposal ${n} does not fit the episode: ${error.message}`);
      }
      try {
        decisions = parse(trimmed.decisions);
      } catch (again) {
        if (!(again instanceof RequestError)) throw again;
        throw new RequestError(422, `proposal ${n} does not fit the episode: ${error.message}`);
      }
    }
    const timeline = deps.derive(episode, decisions);
    const proposal: Proposal = {
      summary: {
        n,
        note: stored.note,
        runner: stored.runner,
        createdAt: stored.createdAt,
        frames: timeline.frames,
        cuts: decisions.filter((decision) => decision.kind === "cut").length,
        segments: decisions.filter((decision) => decision.kind === "segment").length,
      },
      decisions,
      timeline,
    };
    proposalsRead.set(n, proposal);
    return proposal;
  }

  async function proposalList(): Promise<ProposalSummary[]> {
    const summaries: ProposalSummary[] = [];
    for (const n of await deps.proposals.numbers()) summaries.push((await proposalOf(n)).summary);
    return summaries;
  }

  /**
   * Apply a proposal to the decisions at `revision`. With `since`, the
   * decisions that revision held, it is applied to a later revision too when
   * nothing but the art decision has changed since: the art decision is kept
   * by any application, so nothing of the owner's is lost.
   */
  async function applyProposal(
    n: number,
    revision: number,
    since: readonly Decision[] | null = null,
  ): Promise<State> {
    const proposal = await proposalOf(n);
    const state = await mutate("server", (before) => {
      if (since === null || !sameButArt(since, before.decisions)) {
        requireRevision(revision, before);
      }
      const decisions = carrySlots(before.decisions, proposal.decisions);
      const ops: Op[] = [
        ...before.decisions.map((decision): Op => ({ op: "remove", id: decision.id })),
        ...decisions.map((decision): Op => ({ op: "put", decision })),
      ];
      return { decisions, ops };
    });
    await store.record({ type: "proposal-applied", proposal: n, revision: state.revision });
    return state;
  }

  function runnerOf(log: unknown, asked: RunnerChoice | undefined): string {
    const said =
      typeof log === "object" && log !== null && "runner" in log ? log.runner : undefined;
    return typeof said === "string" ? said : (asked ?? "unknown");
  }

  /**
   * Run the proposer as a job and keep what it proposes. With `applyOver`,
   * what the decisions were when it started, the proposal is applied when the
   * owner has changed nothing since but the art prompts.
   */
  function startingPoint(
    request: { note?: string; runner?: RunnerChoice },
    applyOver: Current | null,
  ): { job: string } {
    const running = jobs.running("starting-point");
    if (running !== null) throw new RequestError(409, `${running} is still running`);
    const note = request.note ?? "";
    const job = jobs.start("starting-point", async () => {
      let n: number;
      let runner: string;
      try {
        const proposed = await deps.propose(episode, request);
        runner = runnerOf(proposed.log, request.runner);
        n = await deps.proposals.add({
          note,
          runner,
          createdAt: deps.now().toISOString(),
          decisions: parse(proposed.decisions),
          log: proposed.log,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await store.record({
          type: "proposer",
          note,
          runner: request.runner ?? null,
          error: message,
        });
        throw error;
      }
      await store.record({ type: "proposer", note, runner, proposal: n });
      if (applyOver === null) return { proposal: n };
      try {
        await applyProposal(n, applyOver.revision, applyOver.decisions);
      } catch (error) {
        // The owner changed something while the proposer ran: his edit stands.
        if (error instanceof RequestError && error.status === 409) {
          return { proposal: n, applied: false };
        }
        throw error;
      }
      return { proposal: n, applied: true };
    });
    return { job };
  }

  // Segment setup and Enhance

  /** What was said in a segment, by its decision's id, until the decisions change. */
  const setups = new Map<string, Promise<{ topic: string; bullets: string[] }>>();

  function setup(segmentId: string): Promise<{ topic: string; bullets: string[] }> {
    const { decisions } = current;
    if (!decisions.some((decision) => decision.id === segmentId)) {
      throw new RequestError(404, `no decision with id ${JSON.stringify(segmentId)}`);
    }
    let asked = setups.get(segmentId);
    if (asked === undefined) {
      const asking = deps
        .setupFor(episode, decisions, segmentId)
        .then(({ topic, bullets }) => ({ topic, bullets }));
      asked = asking;
      setups.set(segmentId, asking);
      // A failure is reported to whoever asked and not kept: the next request tries again.
      asking.catch(() => {
        if (setups.get(segmentId) === asking) setups.delete(segmentId);
      });
    }
    return asked;
  }

  /** The folders a path from the browser may lie in. */
  const fileRoots: readonly string[] = [store.dir, assetsDirOf(deps.dirs.library, episode.number)];

  async function stillOf(path: string): Promise<string> {
    const real = await mediaFileInside(path, fileRoots);
    if (!STILL_EXTENSIONS.includes(extname(real).toLowerCase())) {
      throw new RequestError(400, `${path} is not a picture`);
    }
    return real;
  }

  // The event log's lines for what was generated and filed: `./lineage.ts`.

  const record = (line: LogLine): Promise<void> => store.record(line);

  /** Start a job that writes one line to the event log when it ends, well or badly. */
  function startLogged<Result>(
    kind: JobKind,
    job: {
      readonly work: (report: JobReport) => Promise<Result>;
      readonly line: (id: string, end: Ended<Result>) => LogLine;
      readonly made: (result: Result) => string;
      readonly measured?: boolean;
    },
  ): string {
    // The work starts on a later turn, when the id is known.
    const id: string = jobs.start(
      kind,
      (report) =>
        logged({
          record,
          work: () => job.work(report),
          line: (end) => job.line(id, end),
          made: job.made,
        }),
      { measured: job.measured ?? false },
    );
    return id;
  }

  async function enhance(body: unknown): Promise<{ text: string }> {
    const request = parseEnhance(body);
    const still = request.still === undefined ? undefined : await stillOf(request.still);
    const { text } = await logged({
      record,
      work: () => deps.enhance(request.text, request.target, still === undefined ? {} : { still }),
      line: (end) => ({
        type: "enhanced",
        target: request.target,
        before: request.text,
        ...("error" in end ? { error: end.error } : { after: end.result.text }),
      }),
      made: () => "the prompt was enhanced",
    });
    return { text };
  }

  // Generation

  type Slotted = Extract<Decision, { kind: "segment" | "closing" }>;

  function slottedOf(decisions: readonly Decision[], id: string): Slotted | null {
    const decision = decisions.find((candidate) => candidate.id === id);
    if (decision?.kind === "segment" || decision?.kind === "closing") return decision;
    return null;
  }

  function requireSlotted(id: string): Slotted {
    const decision = slottedOf(current.decisions, id);
    if (decision === null) {
      throw new RequestError(404, `no segment or closing with id ${JSON.stringify(id)}`);
    }
    return decision;
  }

  /** A bare file stem for what a slot's decision makes: its title, or else its id. */
  function stemOf(decision: Slotted): string {
    const words = decision.kind === "closing" ? "closing" : decision.title;
    const stem = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48);
    return stem(words) || stem(decision.id) || "slot";
  }

  /** A new folder of its own under `generated`, so no job's files meet another's. */
  async function scratch(kind: string): Promise<string> {
    await mkdir(deps.dirs.generated, { recursive: true });
    return mkdtemp(join(deps.dirs.generated, `${kind}-`));
  }

  /** The newest set of stills for each slot and each kind of art: `./stills.ts`. */
  const stillSets = createStillSets({
    eventsPath: join(store.dir, "events.jsonl"),
    now: deps.now,
    log: deps.log,
  });

  type StillAlternate = Awaited<ReturnType<GenerateDeps["stills"]>>[number];

  function candidateOf(alternate: StillAlternate): StillCandidate {
    if (alternate.kind === "image") return { file: alternate.file, reply: alternate.reply };
    if (alternate.kind === "refused") return { refused: alternate.words };
    return { failed: alternate.error };
  }

  /**
   * A `stills` job: alternates of one kind, each made by its own agent and
   * ending as a picture, a refusal or a failure. The set is shown from the
   * moment it is asked for, and each alternate as its agent ends.
   */
  function stillsJob(
    kind: Parameters<GenerateDeps["stills"]>[0]["kind"],
    name: string,
    request: { prompt: string; count?: number },
    target: StillsTarget,
  ): { job: string } {
    if (stillSets.busy(target)) {
      throw new RequestError(409, "stills for this are still being made");
    }
    const asked = { kind, prompt: request.prompt };
    const count = request.count ?? STILLS_COUNT_DEFAULT;
    // The owner's prompt goes out inside a scaffold; the log keeps both.
    const sent = deps.generate.sent(asked);
    const agents = `${count} ${count === 1 ? "agent" : "agents"}`;
    const job: string = jobs.start(
      "stills",
      async (report) => {
        /** Every agent's end, once all have ended. */
        let made: StillCandidate[] | undefined;
        try {
          const result = await logged({
            record,
            work: async () => {
              report.message(`${agents} waiting for a turn`);
              const alternates = await deps.generate.stills(
                {
                  ...asked,
                  ...(request.count === undefined ? {} : { count: request.count }),
                  outDir: await scratch("stills"),
                  name,
                },
                {
                  started() {
                    set.started();
                    report.message(`${agents} working`);
                  },
                  settled(index, alternate) {
                    set.settled(index, candidateOf(alternate));
                    report.update(set.ended / count, `${set.ended} of ${agents} finished`);
                  },
                },
              );
              made = alternates.map(candidateOf);
              return { candidates: made };
            },
            line: (end) => ({
              type: "stills",
              job,
              for: target,
              prompt: request.prompt,
              sent,
              ...("error" in end ? { error: end.error } : { candidates: end.result.candidates }),
            }),
            made: () => "the stills were made",
          });
          // Only now is the set in the log, from which a later run of the server reads it.
          set.done(result.candidates);
          return result;
        } catch (error) {
          // Pictures that were made stay shown when only their line could not be written.
          set.failed(error instanceof Error ? error.message : String(error), made);
          throw error;
        }
      },
      { measured: true },
    );
    // The work starts on a later turn, so the set is there before it moves.
    const set = stillSets.begin({ for: target, job, prompt: request.prompt, count });
    return { job };
  }

  function stills(decisionId: string, body: unknown): { job: string } {
    const request = parseStills(body);
    const decision = requireSlotted(decisionId);
    const kind = decision.kind === "closing" ? "closing" : "bumper";
    return stillsJob(kind, stemOf(decision), request, { slot: decision.id });
  }

  // The podcast cover and the video thumbnail: the episode's, not a slot's.

  const assetsDir = assetsDirOf(deps.dirs.library, episode.number);

  function artStills(kind: ArtKind, body: unknown): { job: string } {
    return stillsJob(kind, ART[kind].stem, parseStills(body), { art: kind });
  }

  /** File a candidate as the episode's cover or thumbnail. Only a generated still of this episode is taken. */
  async function artPick(kind: ArtKind, body: unknown): Promise<{ file: string }> {
    const { still } = parsePick(body);
    const real = await mediaFileInside(still, [deps.dirs.generated]);
    if (!STILL_EXTENSIONS.includes(extname(real).toLowerCase())) {
      throw new RequestError(400, `${still} is not a picture`);
    }
    const file = await logged({
      record,
      work: () =>
        fileArt({
          assetsDir,
          kind,
          source: real,
          generatedDir: deps.dirs.generated,
          scale: deps.generate.scaleStill,
        }),
      line: (end) => ({
        type: "art-filed",
        kind,
        still,
        ...("error" in end ? { error: end.error } : { file: end.result }),
      }),
      made: (filed) => `the ${kind} is filed at ${filed}`,
    });
    return { file };
  }

  async function art(): Promise<{ cover: string | null; thumbnail: string | null }> {
    return {
      cover: await newestArt(assetsDir, "cover"),
      thumbnail: await newestArt(assetsDir, "thumbnail"),
    };
  }

  function requireModel(id: string, seconds: 8 | 12): void {
    const model = deps.generate.models().find((candidate) => candidate.id === id);
    if (model === undefined) throw new RequestError(400, `no video model with id ${id}`);
    if ((seconds === 8 ? model.credits8 : model.credits12) === null) {
      throw new RequestError(400, `${model.name} does not make ${seconds} s videos`);
    }
  }

  /** Stills filed in the library in this run, by where the candidate was. */
  const stillsFiled = new Map<string, string>();

  /**
   * File a slot's chosen still, once, unless it is in the library already,
   * and write the line that says where the candidate went: the library gives
   * a name that is taken a number, so the name alone does not say.
   */
  async function fileChosenStill(chosen: {
    readonly slot: string;
    /** The still as the browser named it, which is how its candidate is named in the log. */
    readonly asked: string;
    readonly still: string;
    readonly name: string;
  }): Promise<void> {
    const { still } = chosen;
    if (stillsFiled.has(still) || !(await isInside(still, deps.dirs.generated))) return;
    const filed = await logged({
      record,
      work: () =>
        deps.generate.fileStill({
          library: deps.dirs.library,
          episode: episode.number,
          source: still,
          name: chosen.name,
        }),
      line: (end) => ({
        type: "still-filed",
        slot: chosen.slot,
        still: chosen.asked,
        ...("error" in end ? { error: end.error } : { file: end.result }),
      }),
      made: (file) => `the still is filed at ${file}`,
    });
    stillsFiled.set(still, filed);
  }

  /** How a video job ended, for the event log. */
  function videoOutcome(
    end: Ended<{ refused: string } | { media: Media }>,
    credits: number | null,
  ): VideoOutcome {
    if ("error" in end) return { failed: end.error };
    if ("refused" in end.result) return { refused: end.result.refused };
    return { file: end.result.media.path, credits };
  }

  async function video(decisionId: string, body: unknown): Promise<{ job: string }> {
    const request = parseVideo(body);
    const name = stemOf(requireSlotted(decisionId));
    requireModel(request.model, request.seconds);
    const still = await stillOf(request.still);
    // What the video cost, once one was made.
    let credits: number | null = null;
    const job = startLogged<{ refused: string } | { media: Media }>("video", {
      work: async () => {
        const outcome = await deps.generate.video({
          modelId: request.model,
          still,
          motionPrompt: request.prompt,
          seconds: request.seconds,
          outDir: await scratch("video"),
          name,
        });
        if (outcome.kind === "refused") return { refused: outcome.words };
        credits = outcome.credits;
        const filed = await deps.generate.fileVideo({
          library: deps.dirs.library,
          episode: episode.number,
          source: outcome.file,
          name,
        });
        const media = await deps.probe(filed);
        try {
          await mutate("server", (before) => {
            const decision = slottedOf(before.decisions, decisionId);
            if (decision === null) throw new Error(`decision ${decisionId} is gone`);
            const next = { ...decision, slot: { ...decision.slot, video: media } };
            return {
              decisions: applyOps(before.decisions, [{ op: "put", decision: next }]),
              ops: [{ op: "put", decision: next }],
            };
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`the video is filed at ${filed}, but its slot was not set: ${message}`, {
            cause: error,
          });
        }
        try {
          await fileChosenStill({ slot: decisionId, asked: request.still, still, name });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`the video is in its slot, but its still was not filed: ${message}`, {
            cause: error,
          });
        }
        return { media };
      },
      line: (id, end) => ({
        type: "video",
        job: id,
        slot: decisionId,
        model: request.model,
        seconds: request.seconds,
        still: request.still,
        prompt: request.prompt,
        outcome: videoOutcome(end, credits),
      }),
      made: (result) =>
        "media" in result
          ? `the video is filed at ${result.media.path} and in its slot`
          : "the video was refused",
    });
    return { job };
  }

  /**
   * One model's entry of a bake-off's result. A video that cannot be measured
   * is that model's failure, with the file named, and no other model's.
   */
  async function bakeoffResult(entry: BakeoffEntry): Promise<BakeoffResult> {
    const result = { model: entry.model, seconds: entry.elapsedMs / 1000 };
    if (entry.refused !== null) return { ...result, refused: entry.refused };
    if (entry.failed !== null) return { ...result, failed: entry.failed };
    assert(
      entry.file !== null,
      "a bake-off entry that was not refused and did not fail has a file",
    );
    try {
      return { ...result, media: await deps.probe(entry.file) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ...result,
        failed: `the video at ${entry.file} could not be measured: ${message}`,
      };
    }
  }

  async function bakeoff(body: unknown): Promise<{ job: string }> {
    const request = parseBakeoff(body);
    for (const model of request.models) requireModel(model, request.seconds);
    const still = await stillOf(request.still);
    const job = startLogged("bakeoff", {
      work: async () => {
        const entries = await deps.generate.bakeoff({
          modelIds: request.models,
          still,
          motionPrompt: request.prompt,
          seconds: request.seconds,
          outDir: await scratch("bakeoff"),
          name: "bakeoff",
        });
        const results = [];
        for (const entry of entries) results.push(await bakeoffResult(entry));
        return results;
      },
      line: (id, end) => ({
        type: "bakeoff",
        job: id,
        still: request.still,
        prompt: request.prompt,
        seconds: request.seconds,
        models: request.models,
        ...("error" in end ? { error: end.error } : { results: end.result }),
      }),
      made: () => "the bake-off ran",
    });
    return { job };
  }

  async function generatedFile(query: URLSearchParams, response: ServerResponse): Promise<void> {
    const path = query.get("path");
    if (path === null) throw new RequestError(400, "path is missing");
    const real = await mediaFileInside(path, fileRoots);
    await sendFile(response, real, { "content-type": mediaTypeOf(real) });
  }

  // Voice-over
  //
  // idle → starting → recording → finishing → idle. `start` is taken only
  // when idle. `stop`, the limit, podio ending by itself and the server
  // closing are taken only while recording; each ends the job.

  interface Take {
    readonly decisionId: string;
    readonly job: string;
    /** The recording as podio writes it, in a folder of its own. */
    readonly raw: string;
    readonly recording: Recording;
    readonly limit: NodeJS.Timeout;
    /** The two ways the job ends. */
    readonly done: (result: unknown) => void;
    readonly failed: (error: Error) => void;
  }

  type VoiceState =
    | { readonly at: "idle" | "starting" }
    | { readonly at: "recording" | "finishing"; readonly take: Take };

  let voice: VoiceState = { at: "idle" };

  /** Stop a recording that will not be placed, and fail its job with `why`. */
  async function voiceAbandon(take: Take, why: string): Promise<void> {
    if (voice.at !== "recording" || voice.take !== take) return;
    clearTimeout(take.limit);
    voice = { at: "finishing", take };
    let kept = `what was recorded is at ${take.raw}`;
    try {
      await take.recording.stop();
    } catch (error) {
      kept = `podio did not end well: ${error instanceof Error ? error.message : String(error)}`;
    }
    voice = { at: "idle" };
    take.failed(new Error(`${why}; it was not placed; ${kept}`));
  }

  async function voiceStart(decisionId: string, body: unknown): Promise<{ job: string }> {
    const request = parseVoiceStart(body);
    if (closed) throw new RequestError(503, "the server is closing");
    if (voice.at !== "idle") throw new RequestError(409, "a voice-over is being recorded already");
    const stem = stemOf(requireSlotted(decisionId));
    voice = { at: "starting" };
    let raw: string;
    let recording: Recording;
    try {
      const folder = join(deps.dirs.generated, "voice-over");
      await mkdir(folder, { recursive: true });
      raw = join(await mkdtemp(join(folder, `${stem}-`)), `${stem}.wav`);
      // A program that cannot be started at all is thrown from here, not reported by `ended`.
      recording = deps.voice.record(raw, request.device);
    } catch (error) {
      voice = { at: "idle" };
      throw error;
    }
    let done!: Take["done"];
    let failed!: Take["failed"];
    const over = new Promise<unknown>((resolve, reject) => {
      done = resolve;
      failed = reject;
    });
    const job = jobs.start("voice-over", () => over);
    const limitSeconds = deps.voice.limitMs / 1000;
    const limit = setTimeout(() => {
      void voiceAbandon(
        take,
        `the recording passed its limit of ${limitSeconds} s and was stopped`,
      );
    }, deps.voice.limitMs);
    const take: Take = { decisionId, job, raw, recording, limit, done, failed };
    voice = { at: "recording", take };
    void recording.ended.then((error) => {
      if (voice.at !== "recording" || voice.take !== take) return;
      clearTimeout(limit);
      voice = { at: "idle" };
      failed(error ?? new Error(`podio stopped recording before it was told to; see ${raw}`));
    });
    return { job };
  }

  /** Put a slot's decision with its voice-over changed, as any other change to the decisions. */
  function putVoiceOver(decisionId: string, voiceOver: (before: Slotted) => VoiceOver | null) {
    return mutate("server", (before) => {
      const decision = slottedOf(before.decisions, decisionId);
      if (decision === null) {
        throw new RequestError(404, `no segment or closing with id ${JSON.stringify(decisionId)}`);
      }
      const next = { ...decision, slot: { ...decision.slot, voiceOver: voiceOver(decision) } };
      const ops: Op[] = [{ op: "put", decision: next }];
      return { decisions: applyOps(before.decisions, ops), ops };
    });
  }

  async function voiceStop(decisionId: string): Promise<State> {
    if (voice.at === "finishing") {
      throw new RequestError(409, "the recording is being stopped already");
    }
    if (voice.at !== "recording") throw new RequestError(409, "no voice-over is being recorded");
    const { take } = voice;
    if (take.decisionId !== decisionId) {
      throw new RequestError(409, `the recording under way is for ${take.decisionId}`);
    }
    clearTimeout(take.limit);
    voice = { at: "finishing", take };
    // The job ends when the voice-over is placed or was not; its line is written after that.
    const placed = await logged({
      record,
      work: () => voicePlace(take),
      line: (end) => ({
        type: "voice-over",
        slot: decisionId,
        ...("error" in end ? { error: end.error } : { file: end.result.file }),
      }),
      made: (result) => `the voice-over at ${result.file} is in its slot`,
    });
    return placed.state;
  }

  /** Stop the take, prepare it and put it in its slot; its job ends with it, and the microphone is free. */
  async function voicePlace(take: Take): Promise<{ state: State; file: string }> {
    try {
      await take.recording.stop();
      const media = await deps.voice.measure(await deps.voice.prepare(take.raw));
      // Every recording lands whole at the measured offset: a retake is timed anew.
      const state = await putVoiceOver(take.decisionId, () => wholeVoiceOver(media));
      take.done({ media });
      return { state, file: media.path };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const words = `the voice-over was not placed: ${message}; what was recorded is in ${dirname(take.raw)}`;
      take.failed(new Error(words, { cause: error }));
      if (error instanceof RequestError) throw new RequestError(error.status, words);
      throw new Error(words, { cause: error });
    } finally {
      voice = { at: "idle" };
    }
  }

  function voiceRemove(decisionId: string): Promise<State> {
    return putVoiceOver(decisionId, (decision) => {
      if (decision.slot.voiceOver === null) {
        throw new RequestError(404, `${JSON.stringify(decisionId)} has no voice-over`);
      }
      return null;
    });
  }

  // Finalize: podio's whole prep on a recording, placed when the slot still holds it.

  /** The slots a finalize job runs for, each with the microphone's file it works on. */
  const finalizing = new Map<string, string>();

  async function voiceFinalize(decisionId: string): Promise<{ job: string }> {
    if (closed) throw new RequestError(503, "the server is closing");
    const name = JSON.stringify(decisionId);
    const voiceOver = requireSlotted(decisionId).slot.voiceOver;
    if (voiceOver === null) throw new RequestError(404, `${name} has no voice-over`);
    if (voiceOver.finalized !== null) {
      throw new RequestError(409, `the voice-over of ${name} is finalized already`);
    }
    if (finalizing.has(decisionId)) {
      throw new RequestError(409, `the voice-over of ${name} is being finalized already`);
    }
    const recorded = voiceOver.recorded.path;
    const raw = rawPathOf(recorded);
    if (raw === null) {
      throw new RequestError(
        409,
        `${recorded} is not named NAME_prepped.wav, so the file the microphone gave cannot be told`,
      );
    }
    // Two slots can hold one recording; one podio at a time works on it.
    for (const [other, file] of finalizing) {
      if (file === raw) {
        throw new RequestError(409, `${raw} is being finalized for ${JSON.stringify(other)}`);
      }
    }
    finalizing.set(decisionId, raw);
    // Held from here, before the first wait, so a second request meets it.
    try {
      // The browser may put a recording that lies in the library, or a link may lead out.
      await requireFinalizeFiles({ raw, keep: finalizeKeepDirOf(raw) }, store.dir);
    } catch (error) {
      finalizing.delete(decisionId);
      throw error;
    }
    const job = startLogged("finalize", {
      work: async () => {
        try {
          const finished = await deps.voice.finalize(raw);
          const media = await deps.voice.measure(finished.file);
          await putVoiceOver(decisionId, (before) => {
            const held = before.slot.voiceOver;
            if (held === null || held.recorded.path !== recorded) {
              throw new RequestError(
                409,
                `the voice-over of ${name} is no longer the recording at ${recorded}; ` +
                  `nothing was changed, and what podio made of it is at ${finished.file}`,
              );
            }
            // In, Out and the offset are the owner's, as they are now.
            return { ...held, finalized: media };
          });
          return { media, bleeps: finished.bleeps };
        } finally {
          finalizing.delete(decisionId);
        }
      },
      line: (_id, end) => ({
        type: "voice-over-finalized",
        slot: decisionId,
        recorded,
        ...("error" in end
          ? { error: end.error }
          : { file: end.result.media.path, bleeps: end.result.bleeps }),
      }),
      made: (result) => `the finalized voice-over at ${result.media.path} is in its slot`,
    });
    return { job };
  }

  /** The three things a slot's voice-over is asked by POST. */
  async function voicePost(
    action: string | undefined,
    decisionId: string,
    request: IncomingMessage,
  ): Promise<{ job: string } | State> {
    switch (action) {
      case "start":
        return voiceStart(decisionId, await readJson(request, {}));
      case "stop":
        return voiceStop(decisionId);
      case "finalize":
        return voiceFinalize(decisionId);
      default:
        throw new Error(`assertion failed: not asked of a voice-over: ${action}`);
    }
  }

  // Learn

  const lessons = openLessons(join(store.dir, "lessons"));

  function learn(body: unknown): { job: string } {
    const request = parseLearn(body);
    const running = jobs.running("learn");
    if (running !== null) throw new RequestError(409, `${running} is still running`);
    const context = {
      episode,
      stateDir: store.dir,
      parseDecisions: deps.parseDecisions,
      lessons,
      now: deps.now,
    };
    return { job: jobs.start("learn", () => runLearn(deps.learn, context, request)) };
  }

  async function learnAccept(body: unknown): Promise<{ accepted: true }> {
    const lesson = await acceptLesson(deps.learn.instructionsPath, lessons, lessonOf(body));
    await store.record({ type: "lesson-accepted", lesson });
    return { accepted: true };
  }

  // Preview

  /** A timeline chunks are asked of. */
  interface Shown {
    /** Names the timeline among the renders under way: the revision, and the decision left out. */
    readonly key: string;
    readonly timeline: Timeline;
  }

  function theShow(): Shown {
    return { key: String(current.revision), timeline: current.timeline };
  }

  const without = createWithout({
    parse,
    derive: (decisions) => deps.derive(episode, decisions),
  });

  /** The show without one decision, of the revision that is current when it is asked for. */
  function theShowWithout(id: string): Shown & { readonly revision: number } {
    const now = current;
    return {
      key: `${now.revision}/without/${id}`,
      revision: now.revision,
      timeline: without.of(now, id),
    };
  }

  /** Renders under way, by timeline, kind and chunk: a second request for one joins it. */
  const renders = new Map<string, Promise<{ path: string; renderMs: number }>>();

  async function chunk(
    shown: Shown,
    kind: ChunkRequest["kind"],
    n: number,
    response: ServerResponse,
  ) {
    const { timeline } = shown;
    const start = n * CHUNK_FRAMES;
    if (start >= timeline.frames) {
      throw new RequestError(404, `chunk ${n} is past the end of the show`);
    }
    const end = Math.min(start + CHUNK_FRAMES, timeline.frames);
    // An id may hold a slash; the kind and the number, last, cannot.
    const key = `${shown.key}/${kind}/${n}`;
    let rendering = renders.get(key);
    if (rendering === undefined) {
      const request: ChunkRequest = { range: range(start, end), kind, quality: "preview" };
      rendering = deps
        .renderChunk(episode, timeline, request, deps.dirs.cache)
        .finally(() => renders.delete(key));
      renders.set(key, rendering);
    }
    const { path, renderMs } = await rendering;
    await sendFile(response, path, {
      "content-type": kind === "video" ? "video/mp4" : "audio/mp4",
      "x-render-ms": String(Math.round(renderMs)),
    });
  }

  async function frame(query: URLSearchParams, response: ServerResponse) {
    const { timeline } = current;
    const out = wholeParam(query, "out", null);
    const width = wholeParam(query, "width", STILL_WIDTH_DEFAULT);
    if (width < STILL_WIDTH_MIN || width > OUTPUT_WIDTH) {
      throw new RequestError(400, `width is not from ${STILL_WIDTH_MIN} to ${OUTPUT_WIDTH}`);
    }
    if (out >= timeline.frames) throw new RequestError(404, `frame ${out} is past the end`);
    const { path } = await deps.renderStill(episode, timeline, out, width, deps.dirs.cache);
    await sendFile(response, path, { "content-type": "image/jpeg" });
  }

  // Words and sound: the episode does not change, so each is worked out once.

  let turns: Turn[] | null = null;
  let peaks: Promise<Peaks> | null = null;

  function peaksOnce(): Promise<Peaks> {
    if (peaks === null) {
      const measuring = deps.peaksOf(episode, FRAMES_PER_PEAK);
      peaks = measuring;
      // A failure is reported to whoever asked and not kept: the next request tries again.
      measuring.catch(() => {
        if (peaks === measuring) peaks = null;
      });
    }
    return peaks;
  }

  const fineWindows = createFineWindows((window) => deps.finePeaksOf(episode, window));
  const filePeaks = createFilePeaks(deps.filePeaksOf);

  /** A file's sound, for a lane. Only what the timeline plays, so no path is a way to read the disk. */
  function filePeaksAsked(query: URLSearchParams): Promise<FilePeaks> {
    const path = query.get("path");
    if (path === null) throw new RequestError(400, "path is missing");
    return filePeaks.of(current.timeline, path);
  }

  /** Decoded a few at a time and kept: see fine.ts. A response that closes has stopped waiting. */
  function finePeaks(query: URLSearchParams, response: ServerResponse): Promise<FinePeaks> {
    const start = wholeParam(query, "start", null);
    const end = wholeParam(query, "end", null);
    if (end < start) throw new RequestError(400, `the window ends at ${end}, before ${start}`);
    if (end - start > FINE_PEAKS_FRAMES_MAX) {
      throw new RequestError(
        400,
        `the window is ${end - start} frames, more than ${FINE_PEAKS_FRAMES_MAX}`,
      );
    }
    const gone = new AbortController();
    response.once("close", () => gone.abort());
    return fineWindows.of(range(start, end), gone.signal);
  }

  // The final render

  function render(body: unknown): { job: string } {
    const { master } = parseRender(body);
    const running = jobs.running("render");
    if (running !== null) throw new RequestError(409, `${running} is still running`);
    const { revision, timeline, decisions } = current;
    const waiting = notFinalized(timeline, decisions);
    if (waiting.length > 0) {
      throw new RequestError(
        409,
        `a voice-over that plays in the show is not finalized: ${waiting.join(", ")}. ` +
          "Finalize each, or remove it, and render again",
      );
    }
    const mov = join(deps.dirs.final, `episode-${episode.number}-revision-${revision}.mov`);
    const job = startLogged<{ mov: string; path: string; revision: number; mastered?: string }>(
      "render",
      {
        measured: true,
        work: async (report) => {
          await mkdir(deps.dirs.final, { recursive: true });
          await deps.renderFinal(episode, timeline, mov, (fraction) => report.progress(fraction));
          // `path` is what the first interface reads; `mov` is the name in api.md.
          const rendered = { mov, path: mov, revision };
          if (!master) return rendered;
          report.message("mastering");
          try {
            return { ...rendered, mastered: await deps.master(mov) };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`the render is at ${mov}, but it was not mastered: ${message}`, {
              cause: error,
            });
          }
        },
        line: (_id, end) => ({
          type: "rendered",
          revision,
          mov,
          ...("error" in end ? { error: end.error } : {}),
          ...("result" in end && end.result.mastered !== undefined
            ? { mastered: end.result.mastered }
            : {}),
        }),
        made: () => `the render is at ${mov}`,
      },
    );
    return { job };
  }

  // Routes

  type Method = "GET" | "POST" | "DELETE" | "PUT";
  const routes: Readonly<Record<string, Method | readonly Method[]>> = {
    "/api/state": "GET",
    "/api/decisions": "POST",
    "/api/frame": "GET",
    "/api/turns": "GET",
    "/api/peaks": "GET",
    "/api/peaks/fine": "GET",
    "/api/peaks/file": "GET",
    "/api/render": "POST",
    "/api/events": "GET",
    "/api/jobs": "GET",
    "/api/stills": "GET",
    "/api/starting-point": "POST",
    "/api/proposals": "GET",
    "/api/enhance": "POST",
    "/api/models": "GET",
    "/api/ledger": "GET",
    "/api/bakeoff": "POST",
    "/api/file": "GET",
    "/api/art": "GET",
    "/api/devices": "GET",
    "/api/settings": ["GET", "PUT"],
    "/api/learn": "POST",
    "/api/learn/accept": "POST",
  };

  /** The routes with a name in their path. The first group is the name, still encoded. */
  const patterns = [
    { name: "chunk", method: "GET", pattern: /^\/api\/chunk\/(video|audio)\/(\d{1,9})$/ },
    { name: "without", method: "GET", pattern: /^\/api\/without\/([^/]+)$/ },
    {
      name: "withoutChunk",
      method: "GET",
      pattern: /^\/api\/without\/([^/]+)\/chunk\/(video|audio)\/(\d{1,9})$/,
    },
    { name: "proposal", method: "GET", pattern: /^\/api\/proposals\/([1-9]\d{0,8})$/ },
    { name: "apply", method: "POST", pattern: /^\/api\/proposals\/([1-9]\d{0,8})\/apply$/ },
    { name: "setup", method: "GET", pattern: /^\/api\/setup\/([^/]+)$/ },
    { name: "slot", method: "POST", pattern: /^\/api\/slots\/([^/]+)\/(stills|video)$/ },
    { name: "art", method: "POST", pattern: /^\/api\/art\/(cover|thumbnail)\/(stills|pick)$/ },
    {
      name: "voice",
      method: "POST",
      pattern: /^\/api\/slots\/([^/]+)\/voice-over\/(start|stop|finalize)$/,
    },
    { name: "voiceRemove", method: "DELETE", pattern: /^\/api\/slots\/([^/]+)\/voice-over$/ },
  ] as const;

  function named(text: string): string {
    try {
      return decodeURIComponent(text);
    } catch {
      throw new RequestError(400, "the path is not percent-encoded text");
    }
  }

  function matchRoute(request: IncomingMessage, response: ServerResponse) {
    const { path, query, method } = askedOf(request);
    refuseOtherSites(request);

    let matched: { name: (typeof patterns)[number]["name"]; groups: RegExpExecArray } | null = null;
    let expected = routes[path];
    for (const { name, method: takes, pattern } of patterns) {
      const groups = pattern.exec(path);
      if (groups === null) continue;
      matched = { name, groups };
      expected = takes;
    }
    if (expected === undefined && path.startsWith("/api/")) {
      throw new RequestError(404, `no such route: ${path}`);
    }
    const allowed: readonly string[] =
      typeof expected === "string" ? [expected] : (expected ?? ["GET"]);
    if (!allowed.includes(method)) {
      const methods = allowed.join(", ");
      response.setHeader("allow", methods);
      throw new RequestError(405, `${path} takes ${methods}, not ${method}`);
    }
    return { path, query, method, matched };
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { path, query, method, matched } = matchRoute(request, response);
    if (matched !== null) {
      const first = matched.groups[1] ?? "";
      switch (matched.name) {
        case "chunk":
          return chunk(theShow(), chunkKindOf(first), Number(matched.groups[2]), response);
        case "without": {
          const { revision, timeline } = theShowWithout(named(first));
          return sendJson(response, 200, { revision, timeline });
        }
        case "withoutChunk":
          return chunk(
            theShowWithout(named(first)),
            chunkKindOf(matched.groups[2]),
            Number(matched.groups[3]),
            response,
          );
        case "proposal": {
          const { summary, decisions, timeline } = await proposalOf(Number(first));
          return sendJson(response, 200, { n: summary.n, note: summary.note, decisions, timeline });
        }
        case "apply": {
          const revision = revisionOf(await readJson(request));
          return sendJson(response, 200, await applyProposal(Number(first), revision));
        }
        case "setup":
          return sendJson(response, 200, await setup(named(first)));
        case "slot": {
          const body = await readJson(request);
          const started =
            matched.groups[2] === "stills"
              ? stills(named(first), body)
              : await video(named(first), body);
          return sendJson(response, 200, started);
        }
        case "art": {
          const kind: ArtKind = first === "cover" ? "cover" : "thumbnail";
          const body = await readJson(request);
          const answer =
            matched.groups[2] === "stills" ? artStills(kind, body) : await artPick(kind, body);
          return sendJson(response, 200, answer);
        }
        case "voice":
          return sendJson(response, 200, await voicePost(matched.groups[2], named(first), request));
        case "voiceRemove":
          return sendJson(response, 200, await voiceRemove(named(first)));
      }
    }
    switch (path) {
      case "/api/state":
        return sendJson(response, 200, stateOf(current));
      case "/api/decisions":
        return sendJson(response, 200, await change(await readJson(request)));
      case "/api/frame":
        return frame(query, response);
      case "/api/turns":
        turns ??= deps.turnsOf(episode);
        return sendJson(response, 200, turns);
      case "/api/peaks":
        return sendJson(response, 200, await peaksOnce());
      case "/api/peaks/fine":
        return sendJson(response, 200, await finePeaks(query, response));
      case "/api/peaks/file":
        return sendJson(response, 200, await filePeaksAsked(query));
      case "/api/render":
        return sendJson(response, 200, render(await readJson(request, {})));
      case "/api/events":
        return events(response);
      case "/api/jobs":
        return sendJson(response, 200, jobs.list());
      case "/api/stills":
        return sendJson(response, 200, await stillSets.list());
      case "/api/starting-point":
        return sendJson(
          response,
          200,
          startingPoint(parseStartingPoint(await readJson(request, {})), null),
        );
      case "/api/proposals":
        return sendJson(response, 200, await proposalList());
      case "/api/enhance":
        return sendJson(response, 200, await enhance(await readJson(request)));
      case "/api/models":
        return sendJson(response, 200, deps.generate.models());
      case "/api/ledger":
        return sendJson(response, 200, deps.generate.ledger());
      case "/api/bakeoff":
        return sendJson(response, 200, await bakeoff(await readJson(request)));
      case "/api/file":
        return generatedFile(query, response);
      case "/api/art":
        return sendJson(response, 200, await art());
      case "/api/devices":
        return sendJson(response, 200, await deps.voice.devices());
      case "/api/settings": {
        const settings =
          method === "GET"
            ? await readSettings(deps.dirs.config)
            : await saveSettings(deps.dirs.config, await readJson(request));
        return sendJson(response, 200, settings);
      }
      case "/api/learn":
        return sendJson(response, 200, learn(await readJson(request, {})));
      case "/api/learn/accept":
        return sendJson(response, 200, await learnAccept(await readJson(request)));
    }

    const file = await files.file(path);
    if (file === null) throw new RequestError(404, `no such route: ${path}`);
    response.writeHead(200, {
      ...NO_STORE,
      "content-type": file.contentType,
      "content-length": Buffer.byteLength(file.body),
    });
    response.end(file.body);
  }

  function fail(request: IncomingMessage, response: ServerResponse, error: unknown): void {
    if (response.headersSent) {
      // Part of an answer is out already; all that is left is to cut it short.
      if (!request.destroyed) deps.log(`${request.method} ${request.url}: ${String(error)}`);
      response.destroy();
      return;
    }
    if (error instanceof RequestError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    deps.log(
      `${request.method} ${request.url}: ${error instanceof Error ? (error.stack ?? message) : message}`,
    );
    sendJson(response, 500, { error: message });
  }

  const app = (request: IncomingMessage, response: ServerResponse): void => {
    route(request, response).catch((error: unknown) => fail(request, response, error));
  };
  if (deps.proposeOnFirstOpen && store.saved === null) startingPoint({}, current);
  app.close = (): void => {
    closed = true;
    if (voice.at === "recording") void voiceAbandon(voice.take, "the server closed");
    for (const client of clients) client.end();
    clients.clear();
  };
  return app;
}
