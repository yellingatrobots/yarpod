/**
 * podio's kept outputs, moved onto the part clock; and running podio on the
 * parts of an episode folder that have not been prepared.
 *
 * podio times words and bleeps on its cleaned sound. In the `_prepped.mov`
 * that sound sits later by the take's audio delay, a whole number of picture
 * frames (`audio_delay_frames` in `audio_analysis.toml`), so every time read
 * here has `delay / 24` seconds added.
 */
import { constants } from "node:fs";
import {
  access,
  mkdir,
  readFile,
  readdir,
  readlink,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import { HOSTS, type Bleep, type HostId, type Word } from "../core/types.ts";
import { FRAME_RATE } from "../core/time.ts";
import { cachePathsOf, listFolder } from "./episode.ts";
import { recordingOf } from "./join.ts";
import { runStreaming } from "./run.ts";
import { FLAT_PART_ID, PREP_DIR, scan, type ListedFile, type ScannedPart } from "./scan.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** The take's audio delay in frames, from the text of podio's `audio_analysis.toml`. */
export function audioDelayFramesOf(analysisToml: string, where: string): number {
  const found = [...analysisToml.matchAll(/^[ \t]*audio_delay_frames[ \t]*=[ \t]*(\S+)[ \t]*$/gm)];
  if (found.length !== 1) {
    throw new Error(`${where}: expected one audio_delay_frames, found ${found.length}`);
  }
  const frames = Number(found[0]![1]);
  if (!Number.isInteger(frames)) {
    throw new Error(`${where}: audio_delay_frames is not a whole number: ${found[0]![1]}`);
  }
  return frames;
}

/**
 * A stretch on the part clock, or null when the delay moved all of it before
 * the start of the picture, where podio trims the sound away.
 */
function shifted(start: number, end: number, delayFrames: number) {
  const delay = delayFrames / FRAME_RATE;
  if (end + delay <= 0) return null;
  return { start: Math.max(0, start + delay), end: end + delay };
}

function listIn(value: unknown, key: string, where: string): unknown[] {
  if (!isRecord(value) || value.version !== 1) {
    throw new Error(`${where}: not a version 1 podio file`);
  }
  const list = value[key];
  if (!Array.isArray(list)) throw new Error(`${where}: no ${key}`);
  return list;
}

/** podio's transcript JSON to words on the part clock. */
export function wordsOfTranscript(value: unknown, delayFrames: number, where: string): Word[] {
  const words: Word[] = [];
  for (const [index, word] of listIn(value, "words", where).entries()) {
    if (
      !isRecord(word) ||
      typeof word.text !== "string" ||
      !isTime(word.start) ||
      !isTime(word.end) ||
      !isTime(word.confidence) ||
      word.end < word.start
    ) {
      throw new Error(`${where}: word ${index} is not a timed word`);
    }
    const times = shifted(word.start, word.end, delayFrames);
    if (times !== null) words.push({ text: word.text, ...times, confidence: word.confidence });
  }
  return words;
}

/** podio's censor manifest JSON to bleeps on the part clock. */
export function bleepsOfManifest(value: unknown, delayFrames: number, where: string): Bleep[] {
  const bleeps: Bleep[] = [];
  for (const [index, span] of listIn(value, "spans", where).entries()) {
    if (
      !isRecord(span) ||
      typeof span.term !== "string" ||
      !isTime(span.start) ||
      !isTime(span.end) ||
      span.end <= span.start
    ) {
      throw new Error(`${where}: span ${index} is not a timed span`);
    }
    const times = shifted(span.start, span.end, delayFrames);
    if (times !== null) bleeps.push({ ...times, term: span.term });
  }
  return bleeps;
}

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${path}: not JSON`);
  }
}

/**
 * One take's words and bleeps on the part clock. A take prepared without
 * `--keep-temp` has neither file and so no words; one with a transcript or
 * manifest but no analysis cannot be placed, which is an error.
 */
export async function readPodio(files: {
  readonly transcript: string | null;
  readonly manifest: string | null;
  readonly analysis: string | null;
}): Promise<{ words: Word[]; bleeps: Bleep[] }> {
  if (files.transcript === null && files.manifest === null) return { words: [], bleeps: [] };
  if (files.analysis === null) {
    throw new Error(
      `${files.transcript ?? files.manifest}: no audio_analysis.toml beside it, ` +
        `so the take's audio delay is unknown`,
    );
  }
  const delay = audioDelayFramesOf(await readFile(files.analysis, "utf8"), files.analysis);
  const transcript = files.transcript;
  const manifest = files.manifest;
  return {
    words:
      transcript === null ? [] : wordsOfTranscript(await readJson(transcript), delay, transcript),
    bleeps: manifest === null ? [] : bleepsOfManifest(await readJson(manifest), delay, manifest),
  };
}

/** The folder podio keeps its transcripts and manifests in, within a part. */
export const PODIO_KEEP_DIR = "kept";

// Preparing
//
// podio pairs a camera with its sound, and picks its settings, by file name,
// and the downloaded files are sometimes misnamed (`foz.mp4` beside
// `ian.wav`). So a part is prepared in a folder of yarpod's own that holds
// links to the raw files under the names podio expects; nothing is written
// beside the recording and nothing of the owner's is renamed.
//
// podio writes a `_prepped.mov` under a hidden name and renames it when it is
// whole (`ffmpeg.whole` in podio), after the take's transcript, manifest and
// analysis are written. So a `_prepped.mov` under its own name is a finished
// take, and an interrupted run leaves none: that take is prepared again.

/** podio's settings for the takes of a folder, when the owner wrote any. */
const PODIO_CONFIG = "audio.toml";

const NOT_WRITABLE: readonly string[] = ["EACCES", "EPERM", "EROFS"];

function codeOf(error: unknown): string | null {
  if (!(error instanceof Error) || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

/** A listed file with what the episode cache's key needs. */
export interface ListedPrepFile extends ListedFile {
  readonly mtimeMs: number;
}

/** The same folder the episode cache falls back to when the episode folder is read-only. */
function cacheHome(): string {
  const home = process.env.XDG_CACHE_HOME;
  return home !== undefined && home !== "" ? home : join(homedir(), ".cache");
}

/** A part's two prep folders: in the part, and where it goes when the part cannot be written to. */
function prepDirsOf(episodeDir: string, partDir: string, partId: string) {
  const outside = dirname(cachePathsOf(episodeDir, cacheHome()).inCache);
  return {
    inPart: join(episodeDir, partDir, PREP_DIR),
    outside: join(outside, "prep", partId),
  };
}

/** The files podio wrote in one prep folder. The links to the raw files are not files and are left out. */
async function listPrepDir(episodeDir: string, prepDir: string): Promise<ListedPrepFile[]> {
  const filesIn = async (dir: string): Promise<{ files: string[]; folders: string[] }> => {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      return {
        files: entries.filter((entry) => entry.isFile()).map((entry) => join(dir, entry.name)),
        folders: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
      };
    } catch (error) {
      if (codeOf(error) === "ENOENT") return { files: [], folders: [] };
      throw error;
    }
  };
  const top = await filesIn(prepDir);
  const paths = [...top.files];
  if (top.folders.includes(PODIO_KEEP_DIR)) {
    const kept = join(prepDir, PODIO_KEEP_DIR);
    for (const host of (await filesIn(kept)).folders) {
      paths.push(...(await filesIn(join(kept, host))).files);
    }
  }
  return Promise.all(
    paths.toSorted().map(async (path) => {
      const stats = await stat(path);
      return {
        path: relative(episodeDir, path).replaceAll("\\", "/"),
        size: stats.size,
        mtimeMs: stats.mtimeMs,
        digest: null,
      };
    }),
  );
}

/**
 * Every file that can belong to an episode: what `listFolder` lists, and what
 * podio wrote in yarpod's prep folders, in each part and outside the episode
 * folder. Paths are relative to the episode folder.
 */
export async function listEpisode(dir: string): Promise<ListedPrepFile[]> {
  const folder = resolve(dir);
  const listed: ListedPrepFile[] = await listFolder(folder);
  const partDirs = new Set([""]);
  for (const file of listed) {
    const partDir = /^(pt\d+)\//i.exec(file.path);
    if (partDir !== null) partDirs.add(partDir[1]!);
  }
  const prepDirs = new Set<string>();
  for (const partDir of partDirs) {
    const partId = partDir === "" ? FLAT_PART_ID : `pt${Number(partDir.slice(2))}`;
    const dirs = prepDirsOf(folder, partDir, partId);
    prepDirs.add(dirs.inPart);
    prepDirs.add(dirs.outside);
  }
  const prepared = await Promise.all([...prepDirs].map((prep) => listPrepDir(folder, prep)));
  return [...listed, ...prepared.flat()];
}

async function isOnPath(program: string): Promise<boolean> {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (dir === "") continue;
    try {
      await access(join(dir, program), constants.X_OK);
      return true;
    } catch (error) {
      // Not in this folder of PATH, or the folder is not there: the next one is tried.
      const code = codeOf(error);
      if (code !== "ENOENT" && code !== "EACCES" && code !== "ENOTDIR") throw error;
    }
  }
  return false;
}

/** Make `link` point at `target`. A link that points elsewhere is yarpod's own and is replaced. */
async function linkTo(target: string, link: string): Promise<void> {
  let current: string | null = null;
  try {
    current = await readlink(link);
  } catch (error) {
    if (codeOf(error) === "EINVAL") throw new Error(`${link} is in the way: it is not a link`);
    if (codeOf(error) !== "ENOENT") throw error;
  }
  if (current === target) return;
  if (current !== null) await unlink(link);
  await symlink(target, link);
}

/** Remove a link of yarpod's own, if it is there. A file that is not a link is an error. */
async function dropLink(link: string): Promise<void> {
  try {
    await readlink(link);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    if (codeOf(error) === "EINVAL") throw new Error(`${link} is in the way: it is not a link`);
    throw error;
  }
  await unlink(link);
}

/** The prep folder of a part, made: in the part, or outside when the part cannot be written to. */
export async function makePrepDir(episodeDir: string, part: ScannedPart): Promise<string> {
  const dirs = prepDirsOf(episodeDir, part.dir, part.id);
  try {
    await mkdir(dirs.inPart, { recursive: true });
    await access(dirs.inPart, constants.W_OK | constants.X_OK);
    return dirs.inPart;
  } catch (error) {
    const code = codeOf(error);
    if (code === null || !NOT_WRITABLE.includes(code)) throw error;
  }
  await mkdir(dirs.outside, { recursive: true });
  return dirs.outside;
}

/**
 * Links in `prepDir` to the part's raw files under the names podio expects,
 * and to the owner's podio settings for the part. All four files, whichever
 * takes are to be prepared: podio reads the folder as an episode.
 */
async function linkRecording(folder: string, part: ScannedPart, prepDir: string): Promise<void> {
  for (const host of HOSTS) {
    const take = part.takes[host];
    if (take.camera !== null) await linkTo(join(folder, take.camera), join(prepDir, `${host}.mp4`));
    const sound = join(prepDir, `${host}.wav`);
    // podio takes a sound of this name before the camera's: a link to one that is no longer the
    // take's would be heard.
    if (take.sound === null) await dropLink(sound);
    else await linkTo(join(folder, take.sound), sound);
  }
  const config = join(folder, part.dir, PODIO_CONFIG);
  try {
    await access(config);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    throw error;
  }
  await linkTo(config, join(prepDir, PODIO_CONFIG));
}

/** One take that is read from a prep folder of yarpod's. */
export interface PreparedTake {
  readonly part: string;
  readonly host: HostId;
  /** The absolute path of its `_prepped.mov`. */
  readonly prepped: string;
  /** Whether this run prepared it. */
  readonly fresh: boolean;
}

export interface PodioPrepOptions {
  /** For one part. Transcribing an hour takes from 25 minutes to an hour on this machine. */
  readonly deadlineMs: number;
  /** A part is about to be prepared: its id, the hosts podio is run for, and the folder. */
  readonly onPart: (part: string, hosts: readonly HostId[], prepDir: string) => void;
  /** Each line podio writes. */
  readonly onProgress: (line: string) => void;
}

/**
 * Prepare every take of the episode folder that is not prepared: for each
 * part with one, run `podio prep <host>.mp4 ... --keep-temp kept` in the
 * part's prep folder, one part after the other. Returns the takes that are
 * read from a prep folder once it is done, whichever run prepared them.
 */
export async function runPodioPrep(
  episodeDir: string,
  options: PodioPrepOptions,
): Promise<PreparedTake[]> {
  const folder = resolve(episodeDir);
  const { parts: before } = await recordingOf(folder);
  const unprepared = before
    .map((part) => ({ part, hosts: HOSTS.filter((host) => part.takes[host].prepped === null) }))
    .filter(({ hosts }) => hosts.length > 0);
  if (unprepared.length > 0 && !(await isOnPath("podio"))) {
    throw new Error(
      `${unprepared.map(({ part }) => part.id).join(", ")} of ${folder} ` +
        `has takes that are not prepared, and podio is not on PATH. podio lives in ` +
        `/home/jshlyd/tech/podio: run \`just install\` there, or start with --no-prep`,
    );
  }

  const fresh = new Set<string>();
  for (const { part, hosts } of unprepared) {
    const prepDir = await makePrepDir(folder, part);
    await linkRecording(folder, part, prepDir);
    for (const host of hosts) {
      assert(part.takes[host].camera !== null, `${part.id}: scan passed ${host} without a file`);
      fresh.add(`${part.id}:${host}`);
    }

    options.onPart(part.id, hosts, prepDir);
    let stdoutLine = "";
    const cameras = hosts.map((host) => `${host}.mp4`);
    await runStreaming("podio", ["prep", ...cameras, "--keep-temp", PODIO_KEEP_DIR], {
      cwd: prepDir,
      deadlineMs: options.deadlineMs,
      // podio prepares two takes in worker processes; the deadline must stop those too.
      ownGroup: true,
      onStdout: (chunk) => {
        const lines = (stdoutLine + chunk.toString("utf8")).split(/\r?\n|\r/);
        stdoutLine = lines.pop() ?? "";
        for (const line of lines) options.onProgress(line);
      },
      onStderrLine: options.onProgress,
    });
    if (stdoutLine !== "") options.onProgress(stdoutLine);
  }

  const after = scan(await listEpisode(folder));
  const prepared: PreparedTake[] = [];
  for (const part of after) {
    const inPart = `${part.dir === "" ? "" : `${part.dir}/`}`;
    for (const host of HOSTS) {
      const prepped = part.takes[host].prepped;
      const key = `${part.id}:${host}`;
      if (prepped === null) {
        // Not an assertion: what podio leaves behind is not this program's to promise.
        throw new Error(`${part.id}: podio ended well but left no prepared take for ${host}`);
      }
      const inPrep = prepped.startsWith("../") || prepped.startsWith(`${inPart}${PREP_DIR}/`);
      if (!inPrep) {
        if (fresh.has(key)) throw new Error(`${part.id}: ${prepped} appeared while podio ran`);
        continue;
      }
      prepared.push({ part: part.id, host, prepped: join(folder, prepped), fresh: fresh.has(key) });
    }
  }
  return prepared;
}
