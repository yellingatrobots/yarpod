/**
 * The HTTP interface of `docs/design/api.md`. Everything the server needs
 * from the other modules arrives in `deps`, so tests pass stand-ins.
 */
import { createReadStream } from "node:fs";
import { copyFile, link, mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { isDeepStrictEqual } from "node:util";
import type { RunnerChoice } from "../assist/index.ts";
import type { FilePeaks, FinePeaks } from "../ingest/index.ts";
import { assert } from "../core/assert.ts";
import {
  filedStill,
  placeOf,
  projectBakeoffs,
  isFirstSet,
  projectStills,
  type StillsSet,
  projectVideos,
  recordingChanged,
  slotCarried,
  slotNames,
  slotNow,
  type BakeoffEntry,
  type BakeoffResult,
  type BakeoffWork,
  type StillsTarget,
  type VideoWork,
} from "../core/generation.ts";
import {
  STILL_REFERENCES_MAX,
  CHUNK_FRAMES,
  OUTPUT_WIDTH,
  STILLS_COUNT_DEFAULT,
  SHOW_TITLE,
} from "../core/rules.ts";
import { range, type Frame, type Range } from "../core/time.ts";
import type {
  ChunkRequest,
  Decision,
  Episode,
  Media,
  NotesDecision,
  Peaks,
  Timeline,
  Turn,
  VoiceOver,
} from "../core/types.ts";
import { ART_ID, emptyNotes } from "../core/defaults.ts";
import { chaptersNow, notesOf, notesText } from "../core/notes.ts";
import type { VideoSeconds } from "../core/rules.ts";
import { VARIETY_RANDOM } from "../core/variety.ts";
import { projectHistory, swapOf, type Keep } from "../core/history.ts";
import { projectPlace, projectUndo, type Place, type PromptName } from "../core/editor.ts";
import { projectDecisionsAt } from "../core/events.ts";
import { sameTiming, speechRange, wholeVoiceOver } from "../core/index.ts";
import { projectSetups, setupContext, type Setup } from "../core/setups.ts";
import { projectWork, STALLED_NEXT, type Work } from "../core/work.ts";
import {
  episodeViewOf,
  type Op,
  type ProposalSummary,
  type ServerEvent,
  type State,
  type BakeoffView,
  type CharactersView,
  type HistoryStep,
  type JobEvent,
  type StillsView,
  type VideosView,
  type VideoView,
} from "./api.ts";
import { ART, ART_KINDS, fileArt, newestArt, type ArtKind } from "./art.ts";
import { CASTS, readCast, referencesFor } from "./characters.ts";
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
import {
  stillDirections,
  UnrecordedJobError,
  VideoOverError,
  type BakeoffEnd,
} from "../generate/index.ts";
import { assetsDirOf, type GenerateDeps } from "./generation.ts";
import { createJobs, type JobReport } from "./jobs.ts";
import { acceptLesson, lessonsInLog, openLessons, runLearn, type LearnDeps } from "./learn.ts";
import { RequestError, applyOps, parseChangeRequest } from "./ops.ts";
import { logged, type LogLine, type PlainKind } from "./lineage.ts";
import {
  carriedSlots,
  carrySlots,
  keepSlotted,
  refitSegments,
  proposalInLog,
  proposalsInLog,
  sameButOwners,
  type Proposals,
} from "./proposals.ts";
import { isPlaced, parsePlaces, type PlaceEvent } from "./place.ts";
import {
  learnJobOf,
  lessonOf,
  pickOf,
  parseBakeoff,
  parseEnhance,
  parseLearn,
  parsePick,
  parseRender,
  parseStartingPoint,
  parseStills,
  type StillsAsked,
  parseVideo,
  parseVoiceStart,
  revisionOf,
} from "./requests.ts";
import {
  finalNameOf,
  NOTES_FILE,
  saveAssets,
  savedBefore,
  withTargets,
  type Asset,
  type SaveResult,
} from "./save.ts";
import { readSettings, saveSettings } from "./settings.ts";
import { createStatic } from "./static.ts";
import {
  endInterrupted,
  isFile,
  keepPictures,
  pathFromLog,
  pathInLog,
  stillsViews,
} from "./stills.ts";
import type { ChangeBy, Store } from "./store.ts";
import {
  finalizeKeepDirOf,
  notFinalized,
  rawPathOf,
  recordingNameOf,
  type Recording,
  type Voice,
} from "./voice.ts";
import { createWithout } from "./without.ts";

/** The result of a render that was mastered. One from before 2026-12-27 has no `final`. */
interface Mastered {
  readonly revision: number;
  readonly mastered: string;
  readonly final?: string;
}
function isMastered(result: unknown): result is Mastered {
  if (typeof result !== "object" || result === null) return false;
  const { revision, mastered, final } = result as Record<string, unknown>;
  const named = final === undefined || typeof final === "string";
  return typeof revision === "number" && typeof mastered === "string" && named;
}

/** A video is made, and its slot has one the owner picked since: no failure of the video. */
class NotPlacedError extends Error {
  override readonly name = "NotPlacedError";
}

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
  /** One frame of a screen share as it was recorded. */
  readonly renderShare: (share: Media, frame: Frame, cacheDir: string) => Promise<{ path: string }>;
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
  /** The show notes of the show as it is decided. */
  readonly writeNotes: (
    episode: Episode,
    decisions: readonly Decision[],
  ) => Promise<Pick<NotesDecision, "summary" | "chapters"> & { heard: string; log: unknown }>;
  /** Names the words that are heard in the show: another name, other words. */
  readonly heardKey: (episode: Episode, timeline: Timeline) => string;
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
    /** The episode's own folder, where all that is picked or finished is filed. */
    readonly assets: string;
    /** `$YELLING_AT_ROBOTS_LIBRARY`, which only Save writes to. */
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

/** Said of a video that was asked for and that no event says Comfy took. */
const NOT_KNOWN_TAKEN =
  "the server stopped before Comfy was known to have taken this video. A job may be " +
  "running and be billed; its credits stay reserved.";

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
    taken: (job) => store.events().some(({ fields }) => fields.job === job),
  });

  function events(response: ServerResponse): void {
    if (closed) throw new RequestError(503, "the server is closing");
    if (clients.size >= EVENT_CLIENTS_MAX) {
      throw new RequestError(503, `more than ${EVENT_CLIENTS_MAX} event streams are open`);
    }
    response.writeHead(200, { ...NO_STORE, "content-type": "text/event-stream" });
    clients.add(response);
    response.on("close", () => clients.delete(response));
    // A stream that reconnects has missed what happened in between. What has
    // ended is in `/api/jobs`: it is not told again as if it ended now.
    send(response, { type: "state", revision: current.revision });
    for (const event of jobs.list()) if (event.state === "running") send(response, event);
  }

  /** The slot that a job is for, as it is called now. */
  function slotOfJob(job: string): string | null {
    const work = projectWork(store.events()).find((each) => each.job === job);
    return work?.slot === undefined ? null : slotNow(store.events())(work.slot, work.line);
  }

  /** The slots that anything was made for since a line of the log, or is just being asked for. */
  function slotsUsed(since = 0): Set<string> {
    const now = slotNow(store.events());
    return new Set(
      [...projectWork(store.events()).filter((work) => work.line > since), ...claims].flatMap(
        ({ slot, line }) => (slot === undefined ? [] : [now(slot, line)]),
      ),
    );
  }

  /** Every job of this episode, the oldest first. One of this run says how it stands now. */
  function jobList(): JobEvent[] {
    const live = new Map(jobs.list().map((event) => [event.job, event]));
    const now = slotNow(store.events());
    return projectWork(store.events()).map(
      ({ request: _request, steps: _steps, line, ...work }) => ({
        type: "job",
        ...work,
        ...live.get(work.job),
        ...(work.slot === undefined ? {} : { slot: now(work.slot, line) }),
      }),
    );
  }

  // State

  function stateOf(now: Current): State {
    const history = projectHistory(store.events());
    return {
      revision: now.revision,
      episode: episodeView,
      decisions: now.decisions,
      timeline: now.timeline,
      undo: projectUndo(store.events()),
      history: {
        undo: history.undo.at(-1)?.label ?? null,
        redo: history.redo.at(-1)?.label ?? null,
      },
    };
  }

  /** Changes wait for each other, so each one sees the revision the last one made. */
  let changeLast: Promise<unknown> = Promise.resolve();

  /** Where a slot's media may lie when the browser names it. */
  const slotMediaRoots: readonly string[] = [store.dir, deps.dirs.assets, deps.dirs.library];

  function slotMediaPathsOf(decisions: readonly Decision[]): string[] {
    const paths: string[] = [];
    for (const decision of decisions) {
      if (decision.kind !== "segment" && decision.kind !== "closing") continue;
      const { video, voiceOver } = decision.slot;
      for (const media of [video, voiceOver?.recorded ?? null, voiceOver?.finalized ?? null]) {
        if (media !== null) paths.push(media.path);
      }
      if (decision.slot.still !== null) paths.push(decision.slot.still);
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
    by?: ChangeBy,
  ): Promise<State> {
    const result = changeLast.then(async () => {
      const before = current;
      const made = make(before);
      const decisions = parse(made.decisions);
      if (from === "browser") await requireSlotMediaConfined(decisions, before.decisions);
      const timeline = deps.derive(episode, decisions);
      const revision = before.revision + 1;
      const change = { revision, decisions, ops: made.ops };
      await store.commit(by === undefined ? change : { ...change, by });
      assert(current === before, "the decisions changed while a change was being saved");
      current = { revision, decisions, timeline };
      broadcast({ type: "state", revision });
      return stateOf(current);
    });
    changeLast = result.catch(() => undefined);
    return result;
  }

  /** The line of the event that made the decisions what they are now; 0 when that is the start. */
  const currentLine = (): number =>
    store
      .events()
      .findLast(({ type, fields }) => type === "change" && fields.revision === current.revision)
      ?.line ?? 0;

  /** The slots something is being asked for in, as they were called at a line, until it is written. */
  const claims = new Set<{ readonly slot: string; readonly line: number }>();

  /**
   * Ask for something in a slot: `prepare` makes what it needs and writes the
   * request, in turn with the changes. A proposal applied meanwhile can give
   * the slot another name: it is carried as one that is used, and the request
   * has the name it has when it is written. One that was being applied before
   * this was asked did not carry it, and the request is refused.
   */
  async function askFor<Result>(
    slot: string,
    prepare: (write: (event: (slot: string) => LogLine) => Promise<void>) => Promise<Result>,
  ): Promise<Result> {
    const claim = { slot, line: currentLine() };
    claims.add(claim);
    try {
      return await prepare((event) => {
        const written = changeLast.then(() => {
          const now = slotCarried(store.events(), claim.slot, claim.line);
          if (now === null) {
            throw new RequestError(
              409,
              "a proposal was applied meanwhile; ask again in its segment",
            );
          }
          return store.record(event(now));
        });
        changeLast = written.catch(() => undefined);
        return written;
      });
    } finally {
      claims.delete(claim);
    }
  }

  function requireRevision(revision: number, before: Current): void {
    if (revision !== before.revision) {
      throw new RequestError(
        409,
        `revision ${revision} is not the current one, ${before.revision}`,
      );
    }
  }

  async function change(body: unknown): Promise<State> {
    // As the log will hold it: what is checked, served and replayed is one thing.
    const request = parseChangeRequest(await store.safely(body));
    return mutate("browser", (before) => {
      requireRevision(request.revision, before);
      return { decisions: applyOps(before.decisions, request.ops), ops: request.ops };
    });
  }

  /** Undo the owner's last change, or do again the last one he undid. It is a change like any other. */
  async function stepHistory(direction: "undo" | "redo", body: unknown): Promise<HistoryStep> {
    const revision = revisionOf(body);
    const by: { undoes?: number; redoes?: number; carried?: Readonly<Record<string, string>> } = {};
    let done: Omit<HistoryStep, "state"> | undefined;
    const state = await mutate(
      "server",
      (before) => {
        requireRevision(revision, before);
        const entry = projectHistory(store.events())[direction].at(-1);
        if (entry === undefined) throw new RequestError(409, `there is nothing to ${direction}`);
        const { label } = entry;
        const states = { before: parse(entry.before), after: parse(entry.after) };
        const keep: Keep = (decisions, decision) => {
          const kept = before.decisions.find(({ id }) => id === decision.id);
          assert(kept?.kind === "segment" || kept?.kind === "closing", "what is kept has a slot");
          return keepSlotted(parse(decisions), kept);
        };
        const swap = swapOf(
          { ...entry, ...states },
          direction,
          before.decisions,
          slotsUsed(entry.line),
          keep,
        );
        const { carried, kept } = swap;
        // A segment that stayed can be where a cut comes back: it makes way. What the
        // ops give are decisions as they were or are; `mutate` checks them as a whole.
        const swapped = applyOps(before.decisions, swap.ops) as unknown as Decision[];
        const placed = refitSegments(swapped);
        const moved = new Map(
          placed.filter((each, index) => each !== swapped[index]).map((each) => [each.id, each]),
        );
        const steps = swap.ops.map((op): Op => {
          const held = op.op === "put" ? moved.get(op.decision.id) : undefined;
          return held === undefined ? op : { op: "put", decision: held };
        });
        const named = new Set(steps.flatMap((op) => (op.op === "put" ? [op.decision.id] : [])));
        const ops: Op[] = [
          ...[...moved.values()]
            .filter(({ id }) => !named.has(id))
            .map((decision): Op => ({ op: "put", decision })),
          ...steps,
        ];
        // A change that left all as it was, but for fields it did not name, takes a step too.
        if (ops.length === 0) ops.push({ op: "put", decision: before.decisions[0]! });
        by[direction === "undo" ? "undoes" : "redoes"] = entry.revision;
        if (carried !== undefined) by.carried = carried;
        const last = carried === undefined && swap.ops.length > 0 ? ops.at(-1) : undefined;
        done = { label, kept, decision: last?.op === "put" ? last.decision.id : null };
        return { decisions: applyOps(before.decisions, ops), ops };
      },
      by,
    );
    assert(done !== undefined, "a change that was made says what it was");
    return { state, ...done };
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
    const stored = proposalInLog(store.events(), n) ?? (await deps.proposals.read(n));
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
    const numbers = new Set([
      ...proposalsInLog(store.events()),
      ...(await deps.proposals.numbers()),
    ]);
    const summaries: ProposalSummary[] = [];
    for (const n of [...numbers].toSorted((a, b) => a - b)) {
      summaries.push((await proposalOf(n)).summary);
    }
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
    const by = { proposal: n, carried: {} as Record<string, string> };
    const state = await mutate(
      "server",
      (before) => {
        if (since === null || !sameButOwners(since, before.decisions)) {
          requireRevision(revision, before);
        }
        const used = slotsUsed();
        const decisions = carrySlots(before.decisions, proposal.decisions, used);
        by.carried = carriedSlots(before.decisions, decisions, used);
        const ops: Op[] = [
          ...before.decisions.map((decision): Op => ({ op: "remove", id: decision.id })),
          ...decisions.map((decision): Op => ({ op: "put", decision })),
        ];
        return { decisions, ops };
      },
      by,
    );
    await store.record({ type: "proposal-applied", proposal: n, revision: state.revision });
    return state;
  }

  function runnerOf(log: unknown, asked: RunnerChoice | undefined): string {
    const said =
      typeof log === "object" && log !== null && "runner" in log ? log.runner : undefined;
    return typeof said === "string" ? said : (asked ?? "unknown");
  }

  // Work that takes time. Its request is in the log before it is answered, and
  // how it ended is in the log when it has: what is asked for and has not
  // ended is what the next start goes on with (`resumeWork`).

  interface PlainWork<Result> {
    readonly kind: PlainKind;
    readonly job: string;
    readonly work: (report: JobReport) => Promise<Result>;
    /** What exists when it is done, for when that cannot be written down. */
    readonly made: (result: Result) => string;
    readonly slot?: string;
    readonly measured?: boolean;
  }

  function runWork<Result>(plain: PlainWork<Result>): void {
    const { kind, job, work, made, slot, measured = false } = plain;
    jobs.start(
      kind,
      (report) =>
        logged({
          record,
          work: () => work(report),
          line: (end): LogLine => ({ type: `${kind}-ended`, job, ...end }),
          made,
        }),
      { job, measured, ...(slot === undefined ? {} : { slot }) },
    );
  }

  /** The kinds of which one runs at a time, while one is being asked for. */
  const asking = new Map<PlainKind, string>();

  /** Ask for work of which one runs at a time: `begin` writes the request down and starts it. */
  async function askAlone(
    kind: PlainKind,
    begin: (job: string) => Promise<void>,
  ): Promise<{ job: string }> {
    const running = jobs.running(kind) ?? asking.get(kind);
    if (running !== undefined) throw new RequestError(409, `${running} is still running`);
    const job = jobs.name(kind);
    asking.set(kind, job);
    try {
      await begin(job);
      return { job };
    } finally {
      asking.delete(kind);
    }
  }

  interface ProposerRequest {
    readonly note: string;
    readonly runner?: RunnerChoice;
    /** The revision the proposal is applied over, when it is to be applied; null when it is not. */
    readonly applyOver: number | null;
  }

  /**
   * Run the proposer as a job and keep what it proposes. With `applyOver` the
   * proposal is applied when the owner has changed nothing since that
   * revision but the art prompts.
   */
  function runProposer(job: string, request: ProposerRequest): void {
    const { note, runner: asked, applyOver } = request;
    async function work(): Promise<{ proposal: number; applied?: boolean }> {
      const proposed = await deps.propose(episode, {
        ...(note === "" ? {} : { note }),
        ...(asked === undefined ? {} : { runner: asked }),
      });
      const about = {
        note,
        runner: runnerOf(proposed.log, asked),
        createdAt: deps.now().toISOString(),
        decisions: parse(proposed.decisions),
      };
      const last = Math.max(0, ...proposalsInLog(store.events()));
      const n = await deps.proposals.add({ ...about, log: proposed.log }, last);
      await record({ type: "proposal-made", job, n, ...about });
      if (applyOver === null) return { proposal: n };
      try {
        await applyProposal(n, applyOver, decisionsAt(applyOver));
      } catch (error) {
        // The owner changed something while the proposer ran: his edit stands.
        if (error instanceof RequestError && error.status === 409) {
          return { proposal: n, applied: false };
        }
        throw error;
      }
      return { proposal: n, applied: true };
    }
    runWork({
      kind: "starting-point",
      job,
      work,
      made: ({ proposal }) => `proposal ${proposal} was made`,
    });
  }

  async function startingPoint(
    request: { note?: string; runner?: RunnerChoice },
    applyOver: number | null,
  ): Promise<{ job: string }> {
    const { note = "", runner } = request;
    const asked = { note, ...(runner === undefined ? {} : { runner }), applyOver };
    return askAlone("starting-point", async (job) => {
      await record({ type: "starting-point-requested", job, ...asked });
      runProposer(job, asked);
    });
  }

  /** The decisions as they were at a revision, replayed from the log. */
  function decisionsAt(revision: number): Decision[] {
    const past = projectDecisionsAt(store.events(), deps.defaultDecisions(episode), revision);
    if (past === null) throw new Error(`the event log has no revision ${revision}`);
    return parse(past.decisions);
  }

  // Segment setup and Enhance

  /** Setups being asked for, by the key of what is heard in the segment. */
  const setupsAsked = new Map<string, Promise<Setup>>();

  /** What was said in a segment: asked of a model once for the words as they are, and kept in the log. */
  function setup(segmentId: string): Promise<Setup> {
    const { decisions } = current;
    const segment = slottedOf(decisions, segmentId);
    const context = segment === null ? null : setupContext(decisions, segment);
    if (context === null) {
      throw new RequestError(404, `no segment with id ${JSON.stringify(segmentId)}`);
    }
    const { key } = context;
    const kept = projectSetups(store.events())[key];
    if (kept !== undefined) return Promise.resolve(kept);
    let asked = setupsAsked.get(key);
    if (asked === undefined) {
      asked = (async () => {
        const { topic, bullets } = await deps.setupFor(episode, decisions, context.segment);
        await record({ type: "setup-made", segment: context.segment, key, topic, bullets });
        return { topic, bullets };
      })();
      setupsAsked.set(key, asked);
      // Made, it is in the log. Failed, it is told to whoever asked and the next request tries again.
      const forget = () => void setupsAsked.delete(key);
      asked.then(forget, forget);
    }
    return asked;
  }

  // Show notes

  function writeNotes(): Promise<{ job: string }> {
    return askAlone("notes", async (job) => {
      const { revision } = current;
      await record({ type: "notes-requested", job, revision });
      runNotes(job, revision);
    });
  }

  /** Have the notes written for the show as it is when this runs. What the owner wrote since `asked` stays. */
  function runNotes(job: string, asked: number): void {
    async function work(): Promise<{ chapters: number }> {
      const written = store
        .events()
        .some(({ type, fields }) => type === "change" && fields.written === job);
      // Written already: only the end was not.
      if (written) return { chapters: notesOf(current.decisions)?.chapters.length ?? 0 };
      const { decisions } = current;
      const before = notesOf(decisionsAt(asked));
      const { summary, chapters, heard } = await deps.writeNotes(episode, decisions);
      await mutate(
        "server",
        (now) => {
          if (!isDeepStrictEqual(notesOf(now.decisions), before)) {
            throw new RequestError(
              409,
              "the show notes changed while they were written: what was there since is kept",
            );
          }
          const decision = { ...emptyNotes(), summary, chapters, heard };
          const ops: Op[] = [{ op: "put", decision }];
          return { decisions: applyOps(now.decisions, ops), ops };
        },
        { written: job },
      );
      return { chapters: chapters.length };
    }
    runWork({ kind: "notes", job, work, made: () => "the show notes are written" });
  }

  let heardLast: { readonly timeline: Timeline; readonly heard: string } | null = null;

  /** Names what is heard in the show, for the page to tell whether the notes still fit. */
  function heardIn({ timeline }: Current): string {
    if (heardLast?.timeline !== timeline) {
      heardLast = { timeline, heard: deps.heardKey(episode, timeline) };
    }
    return heardLast.heard;
  }

  /**
   * The show notes as a file in the state folder, for Save. Their times are those of `show`,
   * so they go with its master and not with an older one.
   */
  async function notesFor(
    show: Current,
    hasMaster: boolean,
  ): Promise<{ source: string | null; notes: string[] }> {
    const decision = notesOf(show.decisions);
    if (decision === undefined) return { source: null, notes: [] };
    const { parts } = episode;
    const text = notesText(decision.summary, chaptersNow(parts, show.timeline, decision.chapters));
    if (text === "") return { source: null, notes: [] };
    if (!hasMaster) {
      return {
        source: null,
        notes: [
          "The show notes were not saved: their times go with a master of the show as it is.",
        ],
      };
    }
    const source = join(store.dir, NOTES_FILE);
    const partial = `${source}.${deps.jobRun ?? "run"}.partial`;
    await writeFile(partial, `${text}\n`);
    await rename(partial, source);
    const isStale = decision.heard !== null && decision.heard !== heardIn(show);
    const notes = isStale
      ? ["What is said in the show changed since the show notes were written: read them again."]
      : [];
    return { source, notes };
  }

  /** The folders a path from the browser may lie in. */
  const fileRoots: readonly string[] = [
    store.dir,
    deps.dirs.assets,
    assetsDirOf(deps.dirs.library, episode.number),
  ];

  async function stillOf(path: string): Promise<string> {
    const real = await mediaFileInside(path, fileRoots);
    if (!STILL_EXTENSIONS.includes(extname(real).toLowerCase())) {
      throw new RequestError(400, `${path} is not a picture`);
    }
    return real;
  }

  // The event log's lines for what was generated and filed: `./lineage.ts`.

  const record = (...lines: LogLine[]): Promise<void> => store.record(...lines);

  /** Put an enhanced prompt in its box, unless the owner wrote something else there meanwhile. */
  function putEnhanced(
    box: { readonly decision: string; readonly prompt: PromptName },
    line: number,
    before: string,
    after: string,
  ): Promise<State> {
    const { prompt } = box;
    return mutate(
      "server",
      ({ decisions }) => {
        // A proposal applied or undone meanwhile can have moved the slot the prompt is in.
        const holder =
          box.decision === ART_ID ? ART_ID : slotCarried(store.events(), box.decision, line);
        const decision = decisions.find(({ id }) => id === holder);
        const held: Record<string, unknown> =
          decision === undefined ? {} : { ...("slot" in decision ? decision.slot : decision) };
        if (decision === undefined || held[prompt] !== before) {
          throw new RequestError(
            409,
            "the prompt changed while it was enhanced: what was written since is kept",
          );
        }
        const next =
          "slot" in decision
            ? { ...decision, slot: { ...decision.slot, [prompt]: after } }
            : { ...decision, [prompt]: after };
        const ops: Op[] = [{ op: "put", decision: next }];
        return { decisions: applyOps(decisions, ops), ops };
      },
      { enhanced: true },
    );
  }

  /**
   * The owner's own words in a prompt. One that is as Enhance left it goes back
   * to what it was made from, so that Enhance again is another take of his
   * words, and not a rewrite of a rewrite.
   */
  function ownWords(text: string): string {
    const last = store
      .events()
      .findLast(({ type, fields }) => type === "enhanced" && fields.after === text);
    return typeof last?.fields.before === "string" ? last.fields.before : text;
  }

  /**
   * Make a prompt more explicit. With the box it is from, the server puts the
   * answer in it: a page that was loaded again meanwhile loses nothing.
   */
  async function enhance(body: unknown): Promise<{ text: string; state?: State }> {
    const request = parseEnhance(await store.safely(body));
    const { box } = request;
    const own = ownWords(request.text);
    const line = currentLine();
    const still = request.still === undefined ? undefined : await stillOf(request.still);
    const { text } = await logged({
      record,
      work: () =>
        deps.enhance(own, request.target, {
          ...(still === undefined ? {} : { still }),
          ...(request.seconds === undefined ? {} : { seconds: request.seconds }),
        }),
      line: (end) => ({
        type: "enhanced",
        target: request.target,
        ...box,
        before: own,
        ...("error" in end ? { error: end.error } : { after: end.result.text }),
      }),
      made: () => "the prompt was enhanced",
    });
    if (box === undefined || text === request.text) return { text };
    return { text, state: await putEnhanced(box, line, request.text, text) };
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

  type StillAlternate = Awaited<ReturnType<GenerateDeps["stills"]>>[number];

  const inLog = (path: string): string => pathInLog(store.dir, path);

  /** The event for one alternate that ended. */
  function stillEvent(job: string, index: number, alternate: StillAlternate): LogLine {
    if (alternate.kind === "image") {
      const { file, reply, threadId } = alternate;
      return { type: "still-made", job, index, file: inLog(file), reply, thread: threadId };
    }
    if (alternate.kind === "refused") {
      return { type: "still-refused", job, index, words: alternate.words };
    }
    return { type: "still-failed", job, index, error: alternate.error };
  }

  /** The candidates of a set as the page is shown them. */
  async function candidatesOf(job: string): Promise<StillsView["candidates"]> {
    const set = (await stillsViews(store)).find((view) => view.job === job);
    assert(set !== undefined, `${job} is in the log`);
    return set.candidates;
  }

  /** Which scaffold a set of stills is made in. */
  function stillKindOf(
    target: StillsTarget,
    line: number,
  ): Parameters<GenerateDeps["stills"]>[0]["kind"] {
    if ("art" in target) return target.art;
    const slot = slotNow(store.events())(target.slot, line);
    return slottedOf(current.decisions, slot)?.kind === "closing" ? "closing" : "bumper";
  }

  /** The names of the characters there are pictures of: plush ones for the cover, real ones for the rest. */
  async function characters(): Promise<CharactersView> {
    const [plushies, normal] = await Promise.all(
      CASTS.map(async (cast) =>
        (await readCast(deps.dirs.library, cast)).map(({ name }) => ({ name })),
      ),
    );
    return { plushies: plushies!, normal: normal! };
  }

  /** The earlier sets of stills of a target. */
  function setsBefore(target: StillsTarget): StillsSet[] {
    const now = slotNow(store.events());
    const isSame = (set: StillsSet) =>
      "art" in target
        ? "art" in set.for && set.for.art === target.art
        : "slot" in set.for && now(set.for.slot, set.line) === target.slot;
    return projectStills(store.events()).filter(isSame);
  }

  /**
   * Ask for a set of stills: alternates of one kind, each made by its own
   * agent and ending as a picture, a refusal or a failure. Any number of sets
   * can be asked for, also for one slot: they wait for their turn, and none
   * takes the place of another. With `from` each is that still, altered as the
   * prompt says: a set like any other, and the still it is from stays.
   */
  async function askStills(
    name: string,
    request: StillsAsked,
    target: StillsTarget,
  ): Promise<{ job: string }> {
    const { prompt, count = STILLS_COUNT_DEFAULT, variety = VARIETY_RANDOM } = request;
    const kind = stillKindOf(target, Infinity);
    if (request.from !== undefined) await stillOf(request.from);
    const altered = request.from === undefined ? {} : { alters: request.from };
    // A seed for a video has no title, and of a still that is altered only what he says changes.
    const isTitled = request.title === true && "art" in target && request.from === undefined;
    const title = isTitled ? { title: SHOW_TITLE } : {};
    const job = jobs.name("stills");
    async function asked() {
      const references = await referencesFor(deps.dirs.library, kind, prompt);
      const most = STILL_REFERENCES_MAX - (request.from === undefined ? 0 : 1);
      if (references.length > most) {
        throw new RequestError(
          422,
          `the prompt names ${references.length} characters, and the image model takes the ` +
            `pictures of ${most}${request.from === undefined ? "" : " beside the still"}: name fewer`,
        );
      }
      // The owner's prompt goes out inside a scaffold; the log keeps both, and what makes each differ.
      const sent = deps.generate.sent({ kind, prompt, references, ...title, ...altered });
      const dir = inLog(await scratch("stills"));
      const from = request.from === undefined ? {} : { from: inLog(request.from) };
      const what = {
        job,
        prompt,
        sent,
        references,
        ...from,
        ...title,
        count,
        dir,
        name,
      };
      return { type: "stills-requested" as const, ...what };
    }
    /** What each is told, from the sets there are when the request is written: one after another. */
    function directionsFor(place: StillsTarget): string[] {
      // Variety is for other pictures of a scene: here all but the change is to stay.
      if (request.from !== undefined) return [];
      const before = setsBefore(place);
      // What was told before is not told again. The first set starts with his prompt as it is.
      const earlier = before.flatMap(({ directions }) => directions);
      return stillDirections({ kind, count, variety, earlier, firstAsWritten: isFirstSet(before) });
    }
    if ("art" in target) {
      const event = await asked();
      const written = changeLast.then(() =>
        record({ ...event, directions: directionsFor(target), for: target }),
      );
      changeLast = written.catch(() => undefined);
      await written;
    } else {
      await askFor(target.slot, async (write) => {
        const event = await asked();
        await write((slot) => ({ ...event, directions: directionsFor({ slot }), for: { slot } }));
      });
    }
    runStills(job);
    return { job };
  }

  /** Make the alternates of a set in the log that have not ended: all of a new one. */
  function runStills(job: string): void {
    const set = projectStills(store.events()).find((one) => one.job === job);
    assert(set !== undefined && set.files !== null, `${job} is in the log, with its folder`);
    const { prompt, candidates, directions, references, files } = set;
    const count = candidates.length;
    const only = candidates.flatMap((candidate, index) => (candidate === null ? [index] : []));
    const agents = `${count} ${count === 1 ? "agent" : "agents"}`;

    async function work(report: JobReport): Promise<{ candidates: StillsView["candidates"] }> {
      let ended = count - only.length;
      report.update(ended / count, `${agents} waiting for a turn`);
      /** The events of the set, one after another, until its generation is over. */
      let written: Promise<void> = Promise.resolve();
      let over = false;
      let unwritten: string | undefined;
      function write(event: LogLine, then: () => void): void {
        if (over) return;
        written = written
          .then(() => record(event))
          .then(then, (failure: unknown) => {
            unwritten ??= failure instanceof Error ? failure.message : String(failure);
          });
      }
      let error: string | undefined;
      try {
        const outDir = pathFromLog(store.dir, files!.dir);
        await deps.generate.stills(
          {
            kind: stillKindOf(set!.for, set!.line),
            prompt,
            count,
            only,
            directions,
            references,
            ...(set!.title === undefined ? {} : { title: set!.title }),
            ...(set!.from === undefined ? {} : { alters: pathFromLog(store.dir, set!.from) }),
            outDir,
            name: files!.name,
          },
          {
            started: () =>
              write({ type: "stills-started", job }, () => report.message(`${agents} working`)),
            settled: (index, alternate) =>
              write(stillEvent(job, index, alternate), () => {
                ended += 1;
                report.update(ended / count, `${ended} of ${agents} finished`);
              }),
          },
        );
      } catch (thrown) {
        error = thrown instanceof Error ? thrown.message : String(thrown);
      }
      over = true;
      await written;
      if (unwritten !== undefined) {
        // What could not be written then may be written now; the next start tries again.
        await endInterrupted(store, job);
        throw new Error(`not every still could be written to the event log: ${unwritten}`);
      }
      await record({ type: "stills-ended", job, ...(error === undefined ? {} : { error }) });
      if (error !== undefined) throw new Error(error);
      return { candidates: await candidatesOf(job) };
    }

    const slot = "slot" in set.for ? { slot: set.for.slot } : {};
    jobs.start("stills", work, { measured: true, job, ...slot });
  }

  /** Go on with the sets that an earlier run of the server left: with the agents that had not ended. */
  async function resumeStills(): Promise<void> {
    for (const { job, state, files } of projectStills(store.events())) {
      if ((state !== "waiting" && state !== "running") || files === null) continue;
      try {
        await keepPictures(store, job);
        deps.log(`yarpod: ${job} is picked up where the server left it`);
        runStills(job);
      } catch (error) {
        notPickedUp(job, error);
      }
    }
  }

  /** One piece of work that a start could not go on with. The others are not held up by it. */
  function notPickedUp(job: string, error: unknown): void {
    const why = error instanceof Error ? error.message : String(error);
    deps.log(`yarpod: ${job} could not be picked up, and the next start tries again: ${why}`);
  }

  function stills(decisionId: string, body: unknown): Promise<{ job: string }> {
    const request = parseStills(body);
    const decision = requireSlotted(decisionId);
    return askStills(stemOf(decision), request, { slot: decision.id });
  }

  // The podcast cover and the video thumbnail: the episode's, not a slot's.

  const assetsDir = assetsDirOf(deps.dirs.library, episode.number);

  function artStills(kind: ArtKind, body: unknown): Promise<{ job: string }> {
    return askStills(ART[kind].stem, parseStills(body), { art: kind });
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
          folder: deps.dirs.assets,
          kind,
          source: real,
          generatedDir: deps.dirs.generated,
          scale: deps.generate.scaleStill,
        }),
      line: (end) => ({
        type: "art-filed",
        kind,
        still: inLog(still),
        ...("error" in end ? { error: end.error } : { file: end.result }),
      }),
      made: (filed) => `the ${kind} is filed at ${filed}`,
    });
    return { file };
  }

  async function art(): Promise<{ cover: string | null; thumbnail: string | null }> {
    // Before 2026-12-27 they were filed in the library and nowhere else.
    const newest = async (kind: ArtKind) =>
      (await newestArt(deps.dirs.assets, kind)) ?? (await newestArt(assetsDir, kind));
    return { cover: await newest("cover"), thumbnail: await newest("thumbnail") };
  }

  function requireModel(id: string, seconds: VideoSeconds): void {
    const model = deps.generate.models().find((candidate) => candidate.id === id);
    if (model === undefined) throw new RequestError(400, `no video model with id ${id}`);
    if (model[`credits${seconds}`] === null) {
      throw new RequestError(400, `${model.name} does not make ${seconds} s videos`);
    }
  }

  let filing: Promise<void> = Promise.resolve();
  function fileChosenStill(chosen: Parameters<typeof fileStillOnce>[0]): Promise<void> {
    // One after another: two videos can start from one still, which is filed for the first.
    const filed = filing.then(() => fileStillOnce(chosen));
    filing = filed.catch(() => undefined);
    return filed;
  }

  /**
   * File a slot's chosen still, once, unless it is filed already, and write
   * the line that says where the candidate went: a name that is taken gets a
   * number, so the name alone does not say.
   */
  async function fileStillOnce(chosen: {
    readonly slot: string;
    /** The still as the browser named it, which is how its candidate is named in the log. */
    readonly asked: string;
    readonly still: string;
    readonly name: string;
  }): Promise<void> {
    const { still } = chosen;
    if (!(await isInside(still, deps.dirs.generated))) return;
    const named = new Set([still, chosen.asked, inLog(still), inLog(chosen.asked)]);
    if (filedStill(store.events(), named) !== null) return;
    await logged({
      record,
      work: () =>
        deps.generate.fileStill({
          folder: deps.dirs.assets,
          source: still,
          name: chosen.name,
        }),
      line: (end) => ({
        type: "still-filed",
        slot: chosen.slot,
        still: inLog(chosen.asked),
        ...("error" in end ? { error: end.error } : { file: end.result }),
      }),
      made: (file) => `the still is filed at ${file}`,
    });
  }

  /** Every video, each for the slot that has its place now. */
  function videosNow(): VideoWork[] {
    const now = slotNow(store.events());
    return projectVideos(store.events()).map((video) => ({
      ...video,
      slot: now(video.slot, video.line),
    }));
  }

  /** The video from its model: asked for now, or picked up where an earlier run left it. */
  async function videoFromModel(work: VideoWork) {
    const { job, model: modelId, seconds, name, submitted } = work;
    const outDir = await scratch("video");
    if (submitted !== null) {
      return deps.generate.collect({ ...submitted, modelId, seconds, outDir, name });
    }
    // Checked again: the wait since it was asked for can have been long.
    const still = await stillOf(pathFromLog(store.dir, work.still));
    return deps.generate.video(
      { modelId, still, motionPrompt: work.prompt, seconds, outDir, name, label: job },
      {
        submitting: () => record({ type: "video-submitting", job }),
        submitted: (comfyJob, credits) =>
          record({ type: "video-submitted", job, comfyJob, credits }),
      },
    );
  }

  /** Put a video in its slot, once, and never in place of one that came after it was asked for. */
  async function placeVideo(work: VideoWork, filed: string): Promise<Media> {
    const media = await deps.probe(filed);
    const placeNow = (decision: Slotted | null) =>
      placeOf(store.events(), work.job, decision?.slot.video?.path ?? null);
    if (placeNow(null) === "placed") return media;
    const at = `the video is filed at ${filed}, but its slot was not set`;
    try {
      await mutate(
        "server",
        (before) => {
          // A proposal that was applied meanwhile can have moved the slot's contents.
          const { slot } = videoWork(work.job);
          const decision = slottedOf(before.decisions, slot);
          if (decision === null) throw new VideoOverError(`${at}: decision ${slot} is gone`);
          // He picked another since this one was asked for: it is one more to pick from.
          if (placeNow(decision) !== "free") throw new NotPlacedError();
          const next = { ...decision, slot: { ...decision.slot, video: media } };
          const ops: Op[] = [{ op: "put", decision: next }];
          return { decisions: applyOps(before.decisions, ops), ops };
        },
        { job: work.job },
      );
      return media;
    } catch (error) {
      if (error instanceof NotPlacedError) return media;
      if (error instanceof VideoOverError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${at}: ${message}`, { cause: error });
    }
  }

  /**
   * Take a video from where the log says it is to its slot. Each step is an
   * event, so a run that stops leaves the next one only what is left to do.
   */
  async function makeVideo(work: VideoWork): Promise<VideoEnd> {
    const { job, name } = work;
    let credits = work.submitted?.credits ?? null;
    let filed = work.filed === null ? null : pathFromLog(store.dir, work.filed);
    if (filed === null) {
      let made = work.made === null ? null : pathFromLog(store.dir, work.made);
      if (made === null || !(await isFile(made))) {
        const outcome = await videoFromModel(work);
        if (outcome.kind === "refused") return { refused: outcome.words };
        made = outcome.file;
        credits = outcome.credits;
        await record({ type: "video-made", job, file: inLog(made) });
      }
      filed = await deps.generate.fileVideo({ folder: deps.dirs.assets, source: made, name });
      await record({ type: "video-filed", job, file: inLog(filed) });
    }
    const media = await placeVideo(work, filed);
    try {
      const still = pathFromLog(store.dir, work.still);
      const real = await stillOf(still);
      await fileChosenStill({ slot: videoWork(job).slot, asked: still, still: real, name });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`the video is in its slot, but its still was not filed: ${message}`, {
        cause: error,
      });
    }
    return { media, credits };
  }

  type VideoEnd = { refused: string } | { media: Media; credits: number | null };

  /**
   * Whether a video that could not be gone on with is lost. Before Comfy took
   * it nothing was made. After that it is paid for, and only Comfy or the slot
   * can say that it is over; a full disk, a missing key or a folder that is
   * not there cannot.
   */
  function isOver(job: string, error: unknown): boolean {
    return error instanceof VideoOverError || videoWork(job).submitted === null;
  }

  /** Run a video that is asked for in the log, from its start or from where it was left. */
  function runVideo(work: VideoWork): void {
    const { job } = work;
    async function run(): Promise<{ refused: string } | { media: Media }> {
      let end: VideoEnd;
      try {
        end = await makeVideo(work);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof UnrecordedJobError) {
          // What could not be written then may be written now. If not, the job ends here
          // without an end in the log, and its message names Comfy's job.
          const { comfyJob, credits } = error;
          await record({ type: "video-submitted", job, comfyJob, credits });
        }
        if (isOver(job, error)) {
          await record({ type: "video-ended", job, outcome: { failed: message } });
          throw error;
        }
        await record({ type: "video-stalled", job, error: message });
        throw new Error(`${message}. ${STALLED_NEXT}`, { cause: error });
      }
      if ("refused" in end) {
        await record({ type: "video-ended", job, outcome: { refused: end.refused } });
        return { refused: end.refused };
      }
      const { media, credits } = end;
      await record({ type: "video-ended", job, outcome: { file: inLog(media.path), credits } });
      return { media };
    }
    jobs.start("video", run, { job, slot: work.slot });
  }

  const videoWork = (job: string): VideoWork => {
    const work = videosNow().find((video) => video.job === job);
    assert(work !== undefined, `${job} is in the log`);
    return work;
  };

  async function video(decisionId: string, body: unknown): Promise<{ job: string }> {
    const { model, seconds, prompt, ...request } = parseVideo(body);
    const name = stemOf(requireSlotted(decisionId));
    requireModel(model, seconds);
    const job = jobs.name("video");
    const still = inLog(request.still);
    const asked = { type: "video-requested" as const, job, model, seconds, still, prompt, name };
    await askFor(decisionId, async (write) => {
      await stillOf(request.still);
      await write((slot) => ({ ...asked, slot }));
    });
    runVideo(videoWork(job));
    return { job };
  }

  /**
   * Go on with the videos that an earlier run of the server left. One that
   * Comfy took is picked up by its job, and one that was never sent is sent.
   * One that was about to be sent, and never known to be taken, is not sent
   * again: it may be running, and it would be paid for twice.
   */
  async function resumeVideos(left: readonly VideoWork[]): Promise<void> {
    for (const work of left) {
      const { job, model, sending, submitted } = work;
      try {
        if (sending && submitted === null) {
          await record({ type: "video-ended", job, outcome: { failed: NOT_KNOWN_TAKEN } });
          deps.log(`yarpod: ${job}: ${NOT_KNOWN_TAKEN}`);
          continue;
        }
        if (submitted === null) await deps.generate.releaseUnsent(model, job);
        deps.log(`yarpod: ${job} is picked up where the server left it`);
        runVideo(work);
      } catch (error) {
        notPickedUp(job, error);
      }
    }
  }

  // The bake-off: one still and one prompt through several models. Each model's
  // video is paid for by itself, and picked up by itself.

  const bakeoffWork = (job: string): BakeoffWork => {
    const work = projectBakeoffs(store.events()).find((bakeoff) => bakeoff.job === job);
    assert(work !== undefined, `${job} is in the log`);
    return work;
  };

  /** Write down how one model ended. A video that cannot be measured is that model's failure, with its file named. */
  async function endModel(work: BakeoffWork, model: string, end: BakeoffEnd): Promise<void> {
    const { job } = work;
    const seconds = (deps.now().getTime() - Date.parse(work.time)) / 1000;
    const write = (how: { media: Media } | { refused: string } | { failed: string }) =>
      record({ type: "bakeoff-result", job, result: { model, seconds, ...how } });
    if (end.kind === "refused") return write({ refused: end.words });
    if (end.kind === "failed") {
      if (end.error instanceof UnrecordedJobError) {
        const { comfyJob, credits } = end.error;
        await record({ type: "bakeoff-submitted", job, model, comfyJob, credits });
      }
      const entry = bakeoffWork(job).entries.find((each) => each.model === model);
      const over = end.error instanceof VideoOverError || entry?.submitted === null;
      if (over) return write({ failed: end.error.message });
      return record({ type: "bakeoff-stalled", job, model, error: end.error.message });
    }
    const { file } = end;
    if (bakeoffWork(job).entries.every((each) => each.model !== model || each.made === null)) {
      await record({ type: "bakeoff-made", job, model, file: inLog(file) });
    }
    let media: Media;
    try {
      media = await deps.probe(file);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return write({ failed: `the video at ${file} could not be measured: ${message}` });
    }
    return write({ media });
  }

  /** What an earlier run left of one model: fetched, measured, or known to be lost. */
  async function resumeModel(work: BakeoffWork, entry: BakeoffEntry): Promise<BakeoffEnd> {
    const { model, submitted, made } = entry;
    const credits = submitted?.credits ?? 0;
    const file = made === null ? null : pathFromLog(store.dir, made);
    if (file !== null && (await isFile(file))) {
      return { kind: "accepted", modelId: model, file, credits };
    }
    if (submitted === null) return { kind: "failed", error: new VideoOverError(NOT_KNOWN_TAKEN) };
    try {
      return await deps.generate.collect({
        ...submitted,
        modelId: model,
        seconds: work.seconds,
        outDir: await scratch("bakeoff"),
        name: `bakeoff_${model}`,
      });
    } catch (error) {
      return { kind: "failed", error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  /** Run a bake-off that is in the log: from its start, or with the models that an earlier run left. */
  function runBakeoff(job: string): void {
    const work = bakeoffWork(job);
    const left = work.entries.filter(({ result }) => result === null);
    /** Those that nothing was sent for yet: all of a new one. */
    const unsent = left.filter(({ sending, submitted }) => !sending && submitted === null);
    const sent = left.filter((entry) => !unsent.includes(entry));

    async function send(): Promise<void> {
      if (unsent.length === 0) return;
      const { seconds, prompt } = work;
      for (const { model } of unsent) await deps.generate.releaseUnsent(model, job);
      const still = await stillOf(pathFromLog(store.dir, work.still));
      /** An event that could not be written fails the job; the next start goes on from what was. */
      let unwritten: unknown;
      const held = async (write: Promise<void>): Promise<void> => {
        await write.catch((error: unknown) => (unwritten ??= error));
      };
      await deps.generate.bakeoff(
        {
          modelIds: unsent.map(({ model }) => model),
          still,
          motionPrompt: prompt,
          seconds,
          outDir: await scratch("bakeoff"),
          name: "bakeoff",
          label: job,
        },
        {
          submitting: (model) => record({ type: "bakeoff-submitting", job, model }),
          submitted: (model, comfyJob, credits) =>
            record({ type: "bakeoff-submitted", job, model, comfyJob, credits }),
          ended: (model, end) => held(endModel(work, model, end)),
        },
      );
      if (unwritten !== undefined) throw unwritten;
    }
    async function fetchSent(): Promise<void> {
      const ends = sent.map(async (entry) =>
        endModel(work, entry.model, await resumeModel(work, entry)),
      );
      for (const end of await Promise.allSettled(ends)) {
        if (end.status === "rejected") throw end.reason;
      }
    }
    async function run(): Promise<BakeoffResult[]> {
      try {
        // Beside each other, and each to its end: what one lacks says nothing about the other.
        const [sending, fetching] = await Promise.allSettled([send(), fetchSent()]);
        if (sending.status === "rejected") throw sending.reason;
        if (fetching.status === "rejected") throw fetching.reason;
      } catch (error) {
        // Before any model was sent the bake-off is over. After that each model is by itself.
        const untouched = bakeoffWork(job).entries.every(
          ({ sending, result }) => !sending && result === null,
        );
        if (untouched) {
          const message = error instanceof Error ? error.message : String(error);
          await record({ type: "bakeoff-ended", job, error: message });
        }
        throw error;
      }
      const { entries } = bakeoffWork(job);
      const stalled = entries.flatMap(({ model, stalled: why }) =>
        why === null ? [] : [`${model}: ${why}`],
      );
      if (stalled.length > 0) throw new Error(`${stalled.join("; ")}. ${STALLED_NEXT}`);
      await record({ type: "bakeoff-ended", job });
      return entries.flatMap(({ result }) => (result === null ? [] : [result]));
    }
    jobs.start("bakeoff", run, { job, ...(work.slot === null ? {} : { slot: work.slot }) });
  }

  async function bakeoff(body: unknown): Promise<{ job: string }> {
    const { slot, still, prompt, seconds, models } = parseBakeoff(body);
    requireSlotted(slot);
    for (const model of models) requireModel(model, seconds);
    const job = jobs.name("bakeoff");
    const asked = { still: inLog(still), prompt, seconds, models };
    await askFor(slot, async (write) => {
      await stillOf(still);
      await write((now) => ({ type: "bakeoff-requested", job, slot: now, ...asked }));
    });
    runBakeoff(job);
    return { job };
  }

  /**
   * File a video of a bake-off that was picked, once, with the still it was
   * made from, as a video of its own is filed when it is made.
   */
  async function fileTake(
    slotId: string,
    take: { readonly job: string; readonly model: string | null; readonly made: string },
  ): Promise<string> {
    const { job, model, made } = take;
    assert(model !== null, "a video of a bake-off has a model");
    if (!(await isInside(made, deps.dirs.generated))) return made;
    const name = stemOf(requireSlotted(slotId));
    const still = pathFromLog(store.dir, bakeoffWork(job).still);
    const file = await deps.generate.fileVideo({ folder: deps.dirs.assets, source: made, name });
    const from = { still: inLog(still), made: inLog(made) };
    await record({ type: "take-filed", job, model, ...from, file: inLog(file) });
    // The video is what he picked: a still that is gone is no reason not to have it.
    if (await isFile(still)) {
      await fileChosenStill({ slot: slotId, asked: still, still: await stillOf(still), name });
    }
    return file;
  }

  /** Put a video that was made in a slot: the owner picked it, from a job of its own or from a bake-off. */
  async function pickVideo(slotId: string, body: unknown): Promise<State> {
    const { job, model } = pickOf(body);
    const { videos, bakeoffs } = videosView();
    const made = videos.find((video) => video.job === job)?.file;
    const result = bakeoffs
      .find((bakeoff) => bakeoff.job === job)
      ?.results.find((each) => each.model === model);
    const picked = made ?? (result !== undefined && "media" in result ? result.media.path : null);
    if (picked === null) throw new RequestError(404, `${job} has no such video`);
    if (!(await isFile(picked))) throw new RequestError(404, `the video is no longer at ${picked}`);
    const file = made ?? (await fileTake(slotId, { job, model, made: picked }));
    const media = await deps.probe(file);
    return mutate("server", (before) => {
      const decision = slottedOf(before.decisions, slotId);
      if (decision === null) {
        throw new RequestError(404, `no segment or closing with id ${JSON.stringify(slotId)}`);
      }
      const next = { ...decision, slot: { ...decision.slot, video: media } };
      const ops: Op[] = [{ op: "put", decision: next }];
      return { decisions: applyOps(before.decisions, ops), ops };
    });
  }

  /** Every video and bake-off there ever was, the newest first, with the paths the page can ask for. */
  function videosView(): VideosView {
    const events = store.events();
    const now = slotNow(events);
    const path = (inside: string) => pathFromLog(store.dir, inside);
    const taken = new Map(
      events.flatMap(({ type, fields: { made, file } }) =>
        type === "take-filed" && typeof made === "string" && typeof file === "string"
          ? [[path(made), path(file)]]
          : [],
      ),
    );
    /** One that was picked is where it was filed, which is what its slot names. */
    const whereFiled = (result: BakeoffResult): BakeoffResult => {
      if (!("media" in result)) return result;
      const file = taken.get(result.media.path);
      return file === undefined ? result : { ...result, media: { ...result.media, path: file } };
    };
    const videos = videosNow().map((work): VideoView => {
      const { job, slot, model, seconds, prompt, time, outcome, stalled } = work;
      const still = path(work.still);
      const filed =
        outcome !== null && "file" in outcome ? { ...outcome, file: path(outcome.file) } : outcome;
      const inside = work.filed ?? work.made;
      const file = inside === null ? null : path(inside);
      const base = { job, slot, model, seconds, prompt, time, still, outcome: filed, file };
      if (outcome !== null) return { ...base, state: "done" };
      return stalled === null
        ? { ...base, state: "running" }
        : { ...base, state: "stalled", error: `${stalled}. ${STALLED_NEXT}` };
    });
    const bakeoffs = projectBakeoffs(events).map(({ entries, line, ...work }): BakeoffView => {
      const left = entries.filter(({ result }) => result === null);
      const stalled = left.flatMap(({ model, stalled: why }) =>
        why === null ? [] : [`${model}: ${why}`],
      );
      // Nothing works on it when every model that is left has stalled.
      const waits = work.state === "running" && left.length > 0 && stalled.length === left.length;
      return {
        ...work,
        ...(waits
          ? { state: "stalled" as const, error: `${stalled.join("; ")}. ${STALLED_NEXT}` }
          : {}),
        slot: work.slot === null ? null : now(work.slot, line),
        still: path(work.still),
        models: entries.map(({ model }) => model),
        results: entries.flatMap(({ result }) => (result === null ? [] : [whereFiled(result)])),
      };
    });
    return { videos: videos.toReversed(), bakeoffs: bakeoffs.toReversed() };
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

  /** A recording in its slot. */
  interface Placed {
    readonly media: Media;
  }

  interface Take {
    readonly decisionId: string;
    readonly job: string;
    /** The recording as podio writes it, in a folder of its own. */
    readonly raw: string;
    readonly recording: Recording;
    readonly limit: NodeJS.Timeout;
    /** The two ways the job ends. */
    readonly done: (result: Placed) => void;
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
    const job = jobs.name("voice-over");
    let asked = false;
    let raw: string;
    let recording: Recording;
    try {
      raw = await askFor(decisionId, async (write) => {
        const folder = join(deps.dirs.generated, "voice-over");
        await mkdir(folder, { recursive: true });
        const file = join(await mkdtemp(join(folder, `${stem}-`)), recordingNameOf(stem));
        const device = request.device ?? null;
        await write((slot) => ({
          type: "voice-over-requested",
          job,
          slot,
          raw: inLog(file),
          device,
        }));
        return file;
      });
      asked = true;
      // A program that cannot be started at all is thrown from here, not reported by `ended`.
      recording = deps.voice.record(raw, request.device);
    } catch (error) {
      voice = { at: "idle" };
      const message = error instanceof Error ? error.message : String(error);
      if (asked) await record({ type: "voice-over-ended", job, error: message });
      throw error;
    }
    let done!: Take["done"];
    let failed!: Take["failed"];
    const over = new Promise<Placed>((resolve, reject) => {
      done = resolve;
      failed = reject;
    });
    runWork({ kind: "voice-over", job, slot: decisionId, work: () => over, made: placedWords });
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

  const placedWords = ({ media }: Placed): string =>
    `the voice-over at ${media.path} is in its slot`;

  /**
   * Put a slot's decision with its voice-over changed, as any other change to
   * the decisions. The slot is looked up when the change is made: a proposal
   * applied just before it can have given it another name.
   */
  function putVoiceOver(
    slotId: () => string,
    voiceOver: (before: Slotted) => VoiceOver | null,
    by?: ChangeBy,
  ) {
    const make = (before: Current) => {
      const decisionId = slotId();
      const decision = slottedOf(before.decisions, decisionId);
      if (decision === null) {
        throw new RequestError(404, `no segment or closing with id ${JSON.stringify(decisionId)}`);
      }
      const next = { ...decision, slot: { ...decision.slot, voiceOver: voiceOver(decision) } };
      const ops: Op[] = [{ op: "put", decision: next }];
      return { decisions: applyOps(before.decisions, ops), ops };
    };
    return mutate("server", make, by);
  }

  /**
   * Put a recording that was stopped in its slot, whole and as the microphone
   * gave it. Its speech is looked for only when the owner asks for that, and
   * nothing is done to its sound before Finalize. `still` throws when the slot
   * is no longer to have it.
   */
  async function placeRecording(job: string, slot: string, raw: string, still?: () => void) {
    const media = await deps.voice.measure(raw);
    // Every recording lands at the measured offset: a retake is timed anew.
    const put = (): VoiceOver => {
      still?.();
      return wholeVoiceOver(media);
    };
    const state = await putVoiceOver(() => slotOfJob(job) ?? slot, put, { job });
    return { state, placed: { media } };
  }

  async function voiceStop(decisionId: string): Promise<State> {
    if (voice.at === "finishing") {
      throw new RequestError(409, "the recording is being stopped already");
    }
    if (voice.at !== "recording") throw new RequestError(409, "no voice-over is being recorded");
    const { take } = voice;
    // Each proposal applied meanwhile can have given the slot another name, and a
    // page can know it by any of them. One recording runs at a time: it is this one.
    const asked = projectWork(store.events()).find(({ job }) => job === take.job);
    assert(asked?.slot !== undefined, `${take.job} is in the log, with its slot`);
    const names = slotNames(store.events(), asked.slot, asked.line);
    if (take.decisionId !== decisionId && !names.includes(decisionId)) {
      throw new RequestError(409, `the recording under way is for ${take.decisionId}`);
    }
    clearTimeout(take.limit);
    voice = { at: "finishing", take };
    return voicePlace(take);
  }

  /** Stop the take and put it in its slot; its job ends with it, and the microphone is free. */
  async function voicePlace(take: Take): Promise<State> {
    try {
      await take.recording.stop();
      // The recording is whole from here: a server that stops now places it when it starts.
      await record({ type: "voice-over-stopped", job: take.job });
      const { state, placed } = await placeRecording(take.job, take.decisionId, take.raw);
      take.done(placed);
      return state;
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
    return putVoiceOver(
      () => decisionId,
      (decision) => {
        if (decision.slot.voiceOver === null) {
          throw new RequestError(404, `${JSON.stringify(decisionId)} has no voice-over`);
        }
        return null;
      },
    );
  }

  /**
   * Trim to speech: a voice-over's In and Out are set to hold the speech
   * podio finds in its recording. Its offset stays, and nothing plays. The
   * trim is of the voice-over as it was when it was asked for: one that was
   * moved while podio ran keeps that move, and the trim is refused.
   */
  async function voiceTrim(decisionId: string): Promise<State> {
    const name = JSON.stringify(decisionId);
    const asked = requireSlotted(decisionId).slot.voiceOver;
    if (asked === null) throw new RequestError(404, `${name} has no voice-over`);
    const recorded = asked.recorded.path;
    // Either file has the speech at the same place: podio changes a recording's sound, never its length.
    const speech = await deps.voice.speech(recorded);
    if (speech === null) {
      throw new RequestError(
        409,
        `podio found no speech in the voice-over of ${name}; its In and Out are as they were`,
      );
    }
    return putVoiceOver(
      () => decisionId,
      (before) => {
        const held = before.slot.voiceOver;
        if (held === null || held.recorded.path !== recorded) {
          throw new RequestError(
            409,
            `the voice-over of ${name} is no longer the recording at ${recorded}; nothing was changed`,
          );
        }
        if (!sameTiming(held, asked)) {
          throw new RequestError(
            409,
            `the In, Out or position of the voice-over of ${name} was changed while podio ` +
              "looked for its speech; it is as that change left it. Press Trim to speech again to trim it",
          );
        }
        return { ...held, range: speechRange(held.recorded, speech) };
      },
      { trimmed: speech },
    );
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
        `${recorded} is not a .wav file, so it is no recording a microphone gave`,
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
    const job = jobs.name("finalize");
    try {
      await askFor(decisionId, async (write) => {
        // The browser may put a recording that lies in the library, or a link may lead out.
        await requireFinalizeFiles({ raw, keep: finalizeKeepDirOf(raw) }, store.dir);
        const file = inLog(recorded);
        await write((slot) => ({ type: "finalize-requested", job, slot, recorded: file }));
      });
    } catch (error) {
      finalizing.delete(decisionId);
      throw error;
    }
    runFinalize(job, { slot: decisionId, recorded, raw });
    return { job };
  }

  /** Whether a job has changed the decisions already: an earlier run stopped just after that. */
  const changedBy = (job: string): boolean =>
    store.events().some(({ type, fields }) => type === "change" && fields.job === job);

  /** What podio made of a recording in an earlier run of the same job. */
  function finalizedBefore(job: string): { file: string; bleeps: number } | null {
    const made = store
      .events()
      .find(({ type, fields }) => type === "finalize-made" && fields.job === job)?.fields;
    if (typeof made?.file !== "string" || typeof made.bleeps !== "number") return null;
    return { file: pathFromLog(store.dir, made.file), bleeps: made.bleeps };
  }

  /** Finish a recording and put it in the slot that still holds it. `finalizing` has it until it ends. */
  function runFinalize(
    job: string,
    request: { readonly slot: string; readonly recorded: string; readonly raw: string },
  ): void {
    const { slot, recorded, raw } = request;
    runWork({
      kind: "finalize",
      job,
      slot,
      async work() {
        try {
          const finished = finalizedBefore(job) ?? (await deps.voice.finalize(raw));
          const { file, bleeps } = finished;
          if (finalizedBefore(job) === null) {
            await record({ type: "finalize-made", job, file: inLog(file), bleeps });
          }
          const media = await deps.voice.measure(finished.file);
          const put = (before: Slotted): VoiceOver => {
            const held = before.slot.voiceOver;
            if (held === null || held.recorded.path !== recorded) {
              throw new RequestError(
                409,
                `the voice-over of ${JSON.stringify(slot)} is no longer the recording at ` +
                  `${recorded}; nothing was changed, and what podio made of it is at ${finished.file}`,
              );
            }
            // In, Out and the offset are the owner's, as they are now.
            return { ...held, finalized: media };
          };
          if (!changedBy(job)) await putVoiceOver(() => slotOfJob(job) ?? slot, put, { job });
          return { media, bleeps: finished.bleeps };
        } finally {
          finalizing.delete(slot);
        }
      },
      made: ({ media }) => `the finalized voice-over at ${media.path} is in its slot`,
    });
  }

  /** The four things a slot's voice-over is asked by POST. */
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
      case "trim":
        return voiceTrim(decisionId);
      default:
        throw new Error(`assertion failed: not asked of a voice-over: ${action}`);
    }
  }

  // Learn

  const lessons = lessonsInLog(store, openLessons(join(store.dir, "lessons")));

  type LearnRequest = ReturnType<typeof parseLearn>;

  function learn(body: unknown): Promise<{ job: string }> {
    const request = parseLearn(body);
    return askAlone("learn", async (job) => {
      await record({ type: "learn-requested", job, ...request });
      runLearning(job, request);
    });
  }

  function runLearning(job: string, request: LearnRequest): void {
    const context = {
      episode,
      stateDir: store.dir,
      parseDecisions: deps.parseDecisions,
      lessons,
      now: deps.now,
    };
    runWork({
      kind: "learn",
      job,
      work: () => runLearn(deps.learn, context, request),
      made: ({ lesson }) => (lesson === "" ? "nothing was learned" : `draft ${lesson} was made`),
    });
  }

  /** No Learn runs or starts while a lesson is accepted: it would draft from the instructions it replaces. */
  async function learnAccept(body: unknown): Promise<{ accepted: true }> {
    const named = lessonOf(body);
    const running = jobs.running("learn") ?? asking.get("learn");
    if (running !== undefined) throw new RequestError(409, `${running} is still running`);
    asking.set("learn", `accepting draft ${named}`);
    try {
      return await acceptWaiting(named);
    } finally {
      asking.delete("learn");
    }
  }

  async function acceptWaiting(named: string): Promise<{ accepted: true }> {
    const waiting = lessonWaiting().job?.result;
    const waits =
      typeof waiting === "object" &&
      waiting !== null &&
      "lesson" in waiting &&
      waiting.lesson === named;
    // Accepting an older draft would leave the one that waits, or is being made, without its base.
    if (!waits && (await lessons.read(named)) !== null) {
      throw new RequestError(
        409,
        `draft ${named} no longer waits: it was closed, or Learn ran again. Dismiss it here`,
      );
    }
    const lesson = await acceptLesson(deps.learn.instructionsPath, lessons, named);
    await store.record({ type: "lesson-accepted", lesson });
    return { accepted: true };
  }

  /** The last Learn job, while the owner has neither accepted nor dismissed what it drafted. */
  function lessonWaiting(): { job: JobEvent | null } {
    const events = store.events();
    const last = events.findLast(({ type }) => type === "learn-ended");
    if (last === undefined) return { job: null };
    const { job: name, result } = last.fields;
    const lesson =
      typeof result === "object" && result !== null && "lesson" in result ? result.lesson : null;
    // An older page can close an older lesson: this one still waits.
    const closed = events
      .slice(events.indexOf(last) + 1)
      .some(
        ({ type, fields }) =>
          (type === "lesson-dismissed" && fields.job === name) ||
          (type === "lesson-accepted" && String(fields.lesson) === lesson),
      );
    const job = jobList().find((each) => each.job === name);
    return { job: closed || job?.state !== "done" ? null : job };
  }

  /** Dismiss the lesson of a Learn job. The answer is the one that waits after that. */
  async function learnDismiss(body: unknown): Promise<{ job: JobEvent | null }> {
    const named = learnJobOf(body);
    if (lessonWaiting().job?.job === named) await record({ type: "lesson-dismissed", job: named });
    return lessonWaiting();
  }

  // Where the owner is in the editor

  /** Whether the editor can be at a decision: the art and the notes have no place in the show, and panels of their own. */
  const isPlace = (id: string): boolean =>
    current.decisions.some(
      (each) => each.id === id && each.kind !== "art" && each.kind !== "notes",
    );

  function placeNow(): Place {
    return projectPlace(store.events(), isPlace);
  }

  /**
   * Write down where the owner went, step by step, in one write: all of it or
   * nothing. A step to where he is by then adds nothing to the log.
   */
  async function placeSet(body: unknown): Promise<Place> {
    const steps = parsePlaces(body);
    for (const event of steps) {
      if (event.type === "decision-selected" && !isPlace(event.decision)) {
        throw new RequestError(404, `no decision with id ${JSON.stringify(event.decision)}`);
      }
    }
    const added: PlaceEvent[] = [];
    let line = store.events().at(-1)?.line ?? 0;
    const events = [...store.events()];
    for (const event of steps) {
      if (isPlaced(projectPlace(events, isPlace), event)) continue;
      const { type, ...fields } = event;
      line += 1;
      events.push({ type, fields, line });
      added.push(event);
    }
    if (added.length > 0) await record(...added);
    return placeNow();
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

  /** A frame of a screen share as it was recorded, for the page to place while the owner drags. */
  async function shareFrame(query: URLSearchParams, response: ServerResponse) {
    const part = episode.parts.find(({ id }) => id === query.get("part"));
    const share = part?.shares.find(({ id }) => id === query.get("share"));
    if (share === undefined) throw new RequestError(404, "there is no such screen share");
    const at = wholeParam(query, "frame", null);
    if (at >= share.media.frames) throw new RequestError(404, `frame ${at} is past the end`);
    const { path } = await deps.renderShare(share.media, at, deps.dirs.cache);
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

  async function render(body: unknown): Promise<{ job: string }> {
    const { master } = parseRender(body);
    const { revision, timeline, decisions } = current;
    const waiting = notFinalized(timeline, decisions);
    if (waiting.length > 0) {
      throw new RequestError(
        409,
        `a voice-over that plays in the show is not finalized: ${waiting.join(", ")}. ` +
          "Finalize each, or remove it, and render again",
      );
    }
    // Save copies the master: it is not to change under it.
    const saving = jobs.running("save") ?? asking.get("save");
    if (saving !== undefined) throw new RequestError(409, `${saving} is still running`);
    return askAlone("render", async (job) => {
      await record({ type: "render-requested", job, revision, master });
      runRender(job, { revision, master });
    });
  }

  /** Render the show as it was at a revision, whatever it is now, and master it. */
  function runRender(
    job: string,
    request: { readonly revision: number; readonly master: boolean },
  ): void {
    const { revision, master } = request;
    const mov = join(deps.dirs.final, `episode-${episode.number}-revision-${revision}.mov`);
    async function work(report: JobReport) {
      // `path` is what the first interface reads; `mov` is the name in api.md.
      const rendered = { mov, path: mov, revision };
      const made = store
        .events()
        .some(({ type, fields }) => type === "render-made" && fields.job === job);
      if (!made || !(await isFile(mov))) {
        const timeline =
          revision === current.revision
            ? current.timeline
            : deps.derive(episode, decisionsAt(revision));
        await mkdir(deps.dirs.final, { recursive: true });
        await deps.renderFinal(episode, timeline, mov, (fraction) => report.progress(fraction));
        await record({ type: "render-made", job, mov: inLog(mov) });
      }
      if (!master) return rendered;
      report.message("mastering");
      let mastered: string;
      try {
        mastered = await deps.master(mov);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`the render is at ${mov}, but it was not mastered: ${message}`, {
          cause: error,
        });
      }
      return { ...rendered, mastered, final: await fileFinal(mastered) };
    }
    runWork({ kind: "render", job, measured: true, work, made: () => `the render is at ${mov}` });
  }

  /**
   * The master in the episode's folder, under the name it is published by, in
   * place of the one before it. Every revision's own stays where it was made.
   */
  async function fileFinal(mastered: string): Promise<string> {
    const target = join(deps.dirs.assets, finalNameOf(episode.number));
    await mkdir(deps.dirs.assets, { recursive: true });
    const partial = `${target}.${deps.jobRun ?? "run"}.partial`;
    await rm(partial, { force: true });
    try {
      // A second name for the same gigabyte, where the file system has them.
      await link(mastered, partial).catch(() => copyFile(mastered, partial));
      await rename(partial, target);
    } finally {
      await rm(partial, { force: true });
    }
    return target;
  }

  // Save: the finished episode to its places in the library

  /** The last master there is, and why it is not the show as it is now, when it is not. */
  async function finalNow(): Promise<{ mastered: string } | { note: string }> {
    const last = projectWork(store.events())
      .filter(({ kind, state }) => kind === "render" && state === "done")
      .map(({ result }) => result)
      .findLast(isMastered);
    if (last === undefined) {
      return { note: "There is no master yet. Render & master, then save again." };
    }
    const { mastered, revision } = last;
    const then =
      revision === current.revision
        ? current.timeline
        : deps.derive(episode, decisionsAt(revision));
    if (!isDeepStrictEqual(then, current.timeline)) {
      return {
        note:
          `The master is of revision ${revision}, and the show has changed since. ` +
          "It was not saved. Render & master, then save again.",
      };
    }
    if (last.final !== undefined && (await isFile(last.final))) return { mastered: last.final };
    if (!(await isFile(mastered))) {
      return { note: `The master is no longer at ${mastered}. Render & master, then save again.` };
    }
    return { mastered: await fileFinal(mastered) };
  }

  /** The still that a video was made from, where it is filed, or as it was made; null when nobody knows. */
  function seedOf(video: string): string | null {
    const events = store.events();
    const path = (inside: string) => pathFromLog(store.dir, inside);
    const made = projectVideos(events).findLast(
      ({ filed }) => filed !== null && path(filed) === video,
    );
    const take = events.findLast(
      ({ type, fields }) =>
        type === "take-filed" && typeof fields.file === "string" && path(fields.file) === video,
    );
    const still = made?.still ?? take?.fields.still;
    if (typeof still !== "string") return null;
    const filed = filedStill(events, new Set([still, path(still), inLog(path(still))]));
    return path(filed ?? still);
  }

  /** What the episode uses as it is decided in `show`, each with its folder in the library. */
  async function assetsNow(
    show: Current,
    final: { mastered: string } | { note: string },
  ): Promise<{ assets: Asset[]; notes: string[] }> {
    const notes = "note" in final ? [final.note] : [];
    const { library, assets } = deps.dirs;
    const videos = new Set(
      show.decisions.flatMap((decision) =>
        "slot" in decision && decision.slot.video !== null ? [decision.slot.video.path] : [],
      ),
    );
    const stills = new Set<string>();
    for (const video of videos) {
      const still = seedOf(video);
      if (still === null) continue;
      // It is not in the show: the rest is saved without it.
      if (await isFile(still)) stills.add(still);
      else notes.push(`The still at ${still} is gone and was not saved.`);
    }
    const wanted = [
      ...[...videos].map((source) => ({
        kind: "bumper" as const,
        source,
        folder: join(assetsDir, "BUMPERS"),
      })),
      ...[...stills].map((source) => ({
        kind: "still" as const,
        source,
        folder: join(assetsDir, "GFX"),
      })),
    ];
    const art: Asset[] = [];
    for (const kind of ART_KINDS) {
      const { stem, extension } = ART[kind];
      const source = join(assets, `${stem}${extension}`);
      // One that is not in the episode's folder was filed in the library before there was a Save.
      if (await isFile(source)) {
        art.push({ kind, source, target: join(assetsDir, `${stem}${extension}`) });
      }
    }
    const shownotes = await notesFor(show, "mastered" in final);
    notes.push(...shownotes.notes);
    if (shownotes.source !== null) {
      const { source } = shownotes;
      art.push({ kind: "notes", source, target: join(assetsDir, NOTES_FILE) });
    }
    const target = join(library, "FINAL_CUTS", finalNameOf(episode.number));
    const master =
      "mastered" in final ? [{ kind: "final" as const, source: final.mastered, target }] : [];
    return { assets: [...withTargets(wanted), ...art, ...master], notes };
  }

  function save(): Promise<{ job: string }> {
    const rendering = jobs.running("render") ?? asking.get("render");
    if (rendering !== undefined) {
      throw new RequestError(409, `${rendering} is still running: save when it is done`);
    }
    if ((jobs.running("notes") ?? asking.get("notes")) !== undefined) {
      throw new RequestError(409, "the show notes are being written: save when they are there");
    }
    return askAlone("save", async (job) => {
      await record({ type: "save-requested", job });
      runSave(job);
    });
  }

  /** Save the episode as it is when this runs. A Save that was stopped is run again from its start. */
  function runSave(job: string): void {
    async function work() {
      // One show for all of it: an edit made while this waits for the disk is the next Save's.
      const show = current;
      const { revision } = show;
      const final = await finalNow();
      const { assets, notes } = await assetsNow(show, final);
      const before = projectWork(store.events()).filter(
        ({ kind, state }) => kind === "save" && state === "done",
      );
      const saved = savedBefore(before.map(({ result }) => result));
      // A master that is out of date is no reason to take the one that is published away,
      // nor the notes that go with it.
      const keep = new Set([
        join(deps.dirs.library, "FINAL_CUTS", finalNameOf(episode.number)),
        ...("mastered" in final ? [] : [join(assetsDir, NOTES_FILE)]),
      ]);
      const result = await saveAssets(assets, { saved, keep });
      return { revision, ...result, ...(notes.length > 0 ? { note: notes.join(" ") } : {}) };
    }
    const made = ({ files }: SaveResult) =>
      `${files.length} files of the episode are in the library`;
    runWork({ kind: "save", job, work, made });
  }

  // What an earlier run of the server left

  /** Go on with one piece of work of a plain kind, from its request and what it did since. */
  async function resumePlain({ job, kind, request, steps, line }: Work): Promise<void> {
    const text = (name: string): string => {
      const value = request[name];
      if (typeof value !== "string") throw new Error(`${job} was asked for without its ${name}`);
      return value;
    };
    const asked = typeof request.runner === "string" ? { runner: request.runner } : {};
    switch (kind) {
      case "starting-point": {
        const applyOver = typeof request.applyOver === "number" ? request.applyOver : null;
        const { runner } = parseStartingPoint(asked);
        const by = runner === undefined ? {} : { runner };
        return runProposer(job, { note: text("note"), ...by, applyOver });
      }
      case "learn":
        return runLearning(job, parseLearn({ ...asked, replay: request.replay }));
      case "render": {
        const { revision } = request;
        if (typeof revision !== "number")
          throw new Error(`${job} was asked for without a revision`);
        return runRender(job, { revision, master: request.master === true });
      }
      case "save":
        return runSave(job);
      case "notes": {
        const { revision } = request;
        if (typeof revision !== "number")
          throw new Error(`${job} was asked for without a revision`);
        return runNotes(job, revision);
      }
      case "finalize": {
        const recorded = pathFromLog(store.dir, text("recorded"));
        const raw = rawPathOf(recorded);
        if (raw === null) throw new Error(`${recorded} is not a recording's name`);
        finalizing.set(text("slot"), raw);
        return runFinalize(job, { slot: text("slot"), recorded, raw });
      }
      case "voice-over": {
        const raw = pathFromLog(store.dir, text("raw"));
        if (steps.some(({ type }) => type === "voice-over-stopped")) {
          const slot = text("slot");
          const work = async (): Promise<Placed> => {
            // Placed already: only the end was not written.
            if (changedBy(job)) {
              return { media: await deps.voice.measure(raw) };
            }
            const still = (): void => {
              if (recordingChanged(store.events(), slot, line)) {
                throw new Error(
                  "the slot got another recording meanwhile, or its recording was removed; " +
                    `this one is at ${raw}`,
                );
              }
            };
            return (await placeRecording(job, slot, raw, still)).placed;
          };
          return runWork({ kind, job, slot, work, made: placedWords });
        }
        const reason =
          "the server stopped while it was recorded, and a recording cannot be gone on with; " +
          `what there is of it is at ${raw}`;
        await record({ type: "voice-over-interrupted", job, reason });
        deps.log(`yarpod: ${job}: ${reason}`);
      }
    }
  }

  /** Go on with all that was asked for and has not ended. What cannot be gone on with is ended, with why. */
  async function resumeWork(): Promise<void> {
    // What there is before anything is asked of this server: requests wait until this is done.
    const works = projectWork(store.events());
    const videos = videosNow().filter(({ outcome }) => outcome === null);
    const bakeoffs = projectBakeoffs(store.events()).filter(({ state }) => state === "running");
    // What is paid for first.
    await resumeVideos(videos);
    for (const { job } of bakeoffs) {
      deps.log(`yarpod: ${job} is picked up where the server left it`);
      runBakeoff(job);
    }
    await resumeStills();
    for (const work of works) {
      const { job, kind, state } = work;
      if (state !== "running" || kind === "stills" || kind === "video" || kind === "bakeoff") {
        continue;
      }
      try {
        await resumePlain(work);
        if (kind !== "voice-over") {
          deps.log(`yarpod: ${job} is picked up where the server left it`);
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        deps.log(`yarpod: ${job} could not be picked up: ${reason}`);
        await record({ type: `${kind}-interrupted`, job, reason });
      }
    }
    if (!deps.proposeOnFirstOpen || store.saved !== null) return;
    // The first open: its proposal is applied, unless one that was left is being made already.
    if (jobs.running("starting-point") === null) await startingPoint({}, current.revision);
  }

  // Routes

  type Method = "GET" | "POST" | "DELETE" | "PUT";
  const routes: Readonly<Record<string, Method | readonly Method[]>> = {
    "/api/state": "GET",
    "/api/decisions": "POST",
    "/api/frame": "GET",
    "/api/share": "GET",
    "/api/turns": "GET",
    "/api/peaks": "GET",
    "/api/peaks/fine": "GET",
    "/api/peaks/file": "GET",
    "/api/render": "POST",
    "/api/events": "GET",
    "/api/jobs": "GET",
    "/api/stills": "GET",
    "/api/videos": "GET",
    "/api/setups": "GET",
    "/api/place": ["GET", "POST"],
    "/api/starting-point": "POST",
    "/api/proposals": "GET",
    "/api/characters": "GET",
    "/api/enhance": "POST",
    "/api/undo": "POST",
    "/api/redo": "POST",
    "/api/models": "GET",
    "/api/ledger": "GET",
    "/api/balance": "GET",
    "/api/bakeoff": "POST",
    "/api/save": "POST",
    "/api/notes": "GET",
    "/api/notes/write": "POST",
    "/api/file": "GET",
    "/api/art": "GET",
    "/api/devices": "GET",
    "/api/settings": ["GET", "PUT"],
    "/api/learn": ["GET", "POST"],
    "/api/learn/accept": "POST",
    "/api/learn/dismiss": "POST",
  };

  async function balance() {
    try {
      return await deps.generate.balance();
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new RequestError(502, `what is left in Comfy could not be read: ${why}`);
    }
  }

  /** The routes that answer with one thing and are asked nothing. */
  const lists = new Map<string, () => unknown>([
    ["/api/jobs", jobList],
    ["/api/stills", () => stillsViews(store)],
    ["/api/videos", videosView],
    ["/api/setups", () => projectSetups(store.events())],
    ["/api/proposals", proposalList],
    ["/api/characters", characters],
    ["/api/models", () => deps.generate.models()],
    ["/api/ledger", () => deps.generate.ledger()],
    ["/api/balance", balance],
    ["/api/art", art],
    ["/api/save", save],
    ["/api/notes", () => ({ heard: heardIn(current) })],
    ["/api/notes/write", writeNotes],
  ]);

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
    { name: "pickVideo", method: "POST", pattern: /^\/api\/slots\/([^/]+)\/pick$/ },
    { name: "art", method: "POST", pattern: /^\/api\/art\/(cover|thumbnail)\/(stills|pick)$/ },
    {
      name: "voice",
      method: "POST",
      pattern: /^\/api\/slots\/([^/]+)\/voice-over\/(start|stop|finalize|trim)$/,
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
        case "pickVideo":
          return sendJson(response, 200, await pickVideo(named(first), await readJson(request)));
        case "slot": {
          const body = await readJson(request);
          const started =
            matched.groups[2] === "stills"
              ? await stills(named(first), body)
              : await video(named(first), body);
          return sendJson(response, 200, started);
        }
        case "art": {
          const kind: ArtKind = first === "cover" ? "cover" : "thumbnail";
          const body = await readJson(request);
          const answer =
            matched.groups[2] === "stills"
              ? await artStills(kind, body)
              : await artPick(kind, body);
          return sendJson(response, 200, answer);
        }
        case "voice":
          return sendJson(response, 200, await voicePost(matched.groups[2], named(first), request));
        case "voiceRemove":
          return sendJson(response, 200, await voiceRemove(named(first)));
      }
    }
    const list = lists.get(path);
    if (list !== undefined) return sendJson(response, 200, await list());
    switch (path) {
      case "/api/state":
        return sendJson(response, 200, stateOf(current));
      case "/api/decisions":
        return sendJson(response, 200, await change(await readJson(request)));
      case "/api/frame":
        return frame(query, response);
      case "/api/share":
        return shareFrame(query, response);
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
        return sendJson(response, 200, await render(await readJson(request, {})));
      case "/api/events":
        return events(response);
      case "/api/place":
        return sendJson(
          response,
          200,
          method === "GET" ? placeNow() : await placeSet(await readJson(request)),
        );
      case "/api/starting-point":
        return sendJson(
          response,
          200,
          await startingPoint(parseStartingPoint(await readJson(request, {})), null),
        );
      case "/api/undo":
      case "/api/redo": {
        const direction = path === "/api/undo" ? "undo" : "redo";
        return sendJson(response, 200, await stepHistory(direction, await readJson(request)));
      }
      case "/api/enhance":
        return sendJson(response, 200, await enhance(await readJson(request)));
      case "/api/bakeoff":
        return sendJson(response, 200, await bakeoff(await readJson(request)));
      case "/api/file":
        return generatedFile(query, response);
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
        return sendJson(
          response,
          200,
          method === "GET" ? lessonWaiting() : await learn(await readJson(request, {})),
        );
      case "/api/learn/dismiss":
        return sendJson(response, 200, await learnDismiss(await readJson(request, {})));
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

  /** Settles when the work that an earlier run left has been taken up, before any request is. */
  let ready: Promise<void> = Promise.resolve();

  const app = (request: IncomingMessage, response: ServerResponse): void => {
    ready
      .then(() => route(request, response))
      .catch((error: unknown) => fail(request, response, error));
  };
  const resumed = resumeWork().catch((error: unknown) => {
    const why = error instanceof Error ? (error.stack ?? error.message) : String(error);
    deps.log(`yarpod: work of an earlier run could not be picked up: ${why}`);
  });
  ready = resumed;
  app.close = (): void => {
    closed = true;
    for (const client of clients) client.end();
    clients.clear();
    if (voice.at !== "recording") return store.close();
    // The recording's end is the last event: its job writes it in the turn after this.
    void voiceAbandon(voice.take, "the server closed").finally(() => {
      setImmediate(() => store.close());
    });
  };
  return app;
}
