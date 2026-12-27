/**
 * `yarpod <episode folder> [--port N] [--no-open] [--no-propose] [--no-prep]
 *   [--first FILE]`
 *
 * Wiring only: prepare the audio, load the episode, open its state, serve it
 * on this machine. A part whose takes are not prepared is prepared with podio
 * first; `--no-prep` loads it raw, without words. An episode with no stored
 * decisions gets a starting point from the proposer at once, applied when it
 * is done; `--no-propose` leaves it be.
 */
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { apiKeyIfAny } from "../generate/comfy.ts";
import { joinedLines, recordingOf } from "../ingest/index.ts";
import { createApp, type App } from "./app.ts";
import {
  learnModules,
  loadEpisode,
  loadSetupAndEnhance,
  modules,
  type SetupAndEnhance,
} from "./deps.ts";
import { fitSaved } from "./fit.ts";
import { openGeneration } from "./generation.ts";
import { acquireLock, releaseOnExit, type Lock } from "./lock.ts";
import { master } from "./master.ts";
import { checkPreparedLoaded, prepare, wordlessTakes } from "./prepare.ts";
import { probeVideo } from "./probe.ts";
import { openProposals } from "./proposals.ts";
import { openCredits } from "./credits.ts";
import { openStore, stateDirOf, type LogSize } from "./store.ts";
import { openVoice } from "./voice.ts";

const PORT_DEFAULT = 4930;
/** How many ports above the first are tried when it is taken. */
const PORT_ATTEMPTS_MAX = 20;
const HOST = "127.0.0.1";
const OPEN_DEADLINE_MS = 10_000;

interface Arguments {
  readonly episodeDir: string;
  readonly port: number;
  readonly open: boolean;
  /** Whether a first open starts the proposer. */
  readonly propose: boolean;
  /** Of a recording in two files, the one the owner says came first. */
  readonly first: string | null;
}

const USAGE =
  "usage: yarpod <episode folder> [--port N] [--no-open] [--no-propose] [--no-prep] [--first FILE]";

const HELP = `${USAGE}

Opens the editor for one episode of Yelling at Robots in the browser.

  <episode folder>  the downloaded recording: josh.mp4, josh.wav, ian.mp4,
                    ian.wav and any screenshare*.mp4, flat or in pt1, pt2, ...
  --port N          serve on port N, or the next free one (default ${PORT_DEFAULT})
  --no-open         do not open a browser
  --no-propose      do not ask a model for a starting point
  --no-prep         do not run podio on takes that are not prepared; they
                    load raw, without words, and no edit can be proposed
  --first FILE      of a host's recording in two files, the one that came
                    first: its name, or the number at its end. Remembered
  --help            this text

Needs YELLING_AT_ROBOTS_LIBRARY (the folder with the show's assets) and, to
prepare a recording, podio on PATH.`;

/**
 * Where what is picked and finished is filed: the episode's own folder, or the
 * state folder when that is elsewhere because the episode's cannot be written.
 */
export function assetsFolderOf(episodeDir: string, stateDir: string): string {
  const folder = resolve(episodeDir);
  return dirname(resolve(stateDir)) === folder ? folder : join(stateDir, "assets");
}

/** What the command line asks for: the help text, or an episode to serve. */
export type Command =
  | { readonly help: true }
  | { readonly help: false; readonly prep: boolean; readonly args: Arguments };

export function parseCommand(argv: readonly string[]): Command {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true };
  const rest = argv.filter((argument) => argument !== "--no-prep");
  return { help: false, prep: rest.length === argv.length, args: parseArguments(rest) };
}

export function parseArguments(argv: readonly string[]): Arguments {
  let episodeDir: string | null = null;
  let port = PORT_DEFAULT;
  let open = true;
  let propose = true;
  let first: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === "--no-open") {
      open = false;
    } else if (argument === "--no-propose") {
      propose = false;
    } else if (argument === "--port") {
      index += 1;
      const text = argv[index] ?? "";
      port = /^\d{1,5}$/.test(text) ? Number(text) : Number.NaN;
      if (!(port >= 1 && port <= 65_535)) throw new Error(`--port is not a port: ${text}`);
    } else if (argument === "--first") {
      index += 1;
      first = argv[index] ?? null;
      if (first === null || first.startsWith("--")) {
        throw new Error(`--first needs the name of a file, or the number in it\n${USAGE}`);
      }
    } else if (argument.startsWith("--")) {
      throw new Error(`unknown option ${argument}\n${USAGE}`);
    } else if (episodeDir === null) {
      episodeDir = argument;
    } else {
      throw new Error(`more than one episode folder\n${USAGE}`);
    }
  }
  if (episodeDir === null) throw new Error(USAGE);
  return { episodeDir: resolve(episodeDir), port, open, propose, first };
}

function listenOn(server: Server, port: number): Promise<boolean> {
  return new Promise((done, fail) => {
    const onError = (error: Error & { code?: string }) => {
      if (error.code === "EADDRINUSE") done(false);
      else fail(error);
    };
    server.once("error", onError);
    server.listen(port, HOST, () => {
      server.off("error", onError);
      done(true);
    });
  });
}

/** Listen on `first`, or the next free port after it. */
export async function listen(server: Server, first: number): Promise<number> {
  const last = Math.min(first + PORT_ATTEMPTS_MAX, 65_535);
  for (let port = first; port <= last; port += 1) {
    if (await listenOn(server, port)) return port;
  }
  throw new Error(`no free port from ${first} to ${last}`);
}

export function configDirOf(env: NodeJS.ProcessEnv): string {
  const home = env.XDG_CONFIG_HOME;
  if (home && isAbsolute(home)) return join(home, "yarpod");
  // On Linux homedir() itself returns "" when HOME is empty.
  const owner = env.HOME || homedir() || process.getBuiltinModule("node:os").userInfo().homedir;
  return join(owner, ".config", "yarpod");
}

function libraryOf(env: NodeJS.ProcessEnv): string {
  const library = env.YELLING_AT_ROBOTS_LIBRARY;
  if (library === undefined || library === "") {
    throw new Error(
      "no library: set YELLING_AT_ROBOTS_LIBRARY to the folder with the show's assets",
    );
  }
  return library;
}

/** What a request gets between the port being taken and the episode's state being open. */
function answerStarting(response: ServerResponse): void {
  response.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "1" });
  response.end("yarpod is starting\n");
}

/** What the event log holds and how large it is: watched, since every action adds to it. */
export function sizeLine({ events, bytes, types }: LogSize): string {
  const each = types.map(([type, count]) => `${count} ${type}`).join(", ");
  const kilobytes = (bytes / 1000).toFixed(1);
  return `yarpod: event log: ${events} events, ${kilobytes} KB${each === "" ? "" : ` (${each})`}`;
}

/**
 * Serve one episode. `assist` holds the two functions that are loaded by
 * name; `prepared` the takes the episode must be found to use.
 *
 * One server per episode: the port is taken first, because the lock holds
 * the URL, and the lock before the state is read, because a second server
 * would change it from a revision that is no longer the last. The lock is
 * released when the server closes and however the process ends.
 */
export async function serve(
  args: Arguments,
  assist: SetupAndEnhance,
  prepared: Awaited<ReturnType<typeof prepare>> = [],
): Promise<{ readonly server: Server; readonly app: App; readonly url: string }> {
  const { episodeDir, port: portFirst, open, propose } = args;
  const sourceDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const library = libraryOf(process.env);

  const episode = await loadEpisode(episodeDir, { library });
  checkPreparedLoaded(episode, prepared);
  for (const line of wordlessTakes(episode)) console.error(line);
  const stateDir = await stateDirOf(episodeDir, process.env);

  let app: App | null = null;
  const server = createServer((request, response) => {
    if (app === null) answerStarting(response);
    else app(request, response);
  });
  const port = await listen(server, portFirst);
  const url = `http://${HOST}:${port}/`;
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  let lock: Lock;
  try {
    lock = await acquireLock({ dir: stateDir, url });
  } catch (error) {
    stop();
    throw error;
  }
  server.once("close", () => lock.release());
  if (lock.tookOver !== null) {
    console.error(
      `yarpod: took over this episode from the server at ${lock.tookOver.url} ` +
        `(process ${lock.tookOver.pid}), which is gone`,
    );
  }

  let serving: App;
  try {
    const store = await fitSaved({
      store: await openStore({
        dir: stateDir,
        now: () => new Date(),
        // The Comfy key, as generation finds it, is struck out of every line of the log.
        secret: () => apiKeyIfAny(),
        defaults: modules.defaultDecisions(episode),
        log: (message) => console.error(message),
      }),
      episode,
      parseDecisions: modules.parseDecisions,
      DecisionError: modules.DecisionError,
      log: (message) => console.error(message),
    });
    console.log(sizeLine(store.size));
    const ledger = await openCredits(store, join(stateDir, "ledger.jsonl"));
    const cacheDir = join(stateDir, "cache");
    await mkdir(cacheDir, { recursive: true });
    serving = createApp({
      episode,
      store,
      ...modules,
      ...assist,
      generate: openGeneration({ ledger }),
      master: (mov) => master(mov),
      probe: probeVideo,
      proposals: openProposals(join(stateDir, "proposals")),
      voice: openVoice(),
      learn: {
        ...learnModules,
        instructionsPath: join(sourceDir, "assist", "instructions", "proposer.md"),
      },
      now: () => new Date(),
      jobRun: Date.now().toString(36),
      proposeOnFirstOpen: propose,
      dirs: {
        ui: join(sourceDir, "ui"),
        core: join(sourceDir, "core"),
        config: configDirOf(process.env),
        cache: cacheDir,
        final: join(stateDir, "final"),
        generated: join(stateDir, "generated"),
        assets: assetsFolderOf(episodeDir, stateDir),
        library: resolve(library),
      },
      log: (message) => console.error(message),
    });
  } catch (error) {
    stop();
    lock.release();
    throw error;
  }
  app = serving;
  releaseOnExit(lock);
  console.log(`yarpod: episode ${episode.number} at ${url} (state in ${stateDir})`);

  if (open) {
    execFile("xdg-open", [url], { timeout: OPEN_DEADLINE_MS }, (error) => {
      if (error !== null)
        console.error(`could not open a browser (${error.message}); go to ${url}`);
    });
  }
  return { server, app: serving, url };
}

async function main(): Promise<void> {
  const command = parseCommand(process.argv.slice(2));
  if (command.help) {
    console.log(HELP);
    return;
  }
  // Before an hour of podio, not after it.
  libraryOf(process.env);
  const assist = await loadSetupAndEnhance();
  const { episodeDir, first } = command.args;
  const { joined } = await recordingOf(episodeDir, first ?? undefined);
  for (const line of joinedLines(joined)) console.error(line);
  const prepared = command.prep
    ? await prepare(episodeDir, {
        log: (message) => console.error(message),
        now: () => performance.now(),
      })
    : [];
  if (!command.prep) console.error("yarpod: --no-prep: takes that are not prepared load raw");
  await serve(command.args, assist, prepared);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
