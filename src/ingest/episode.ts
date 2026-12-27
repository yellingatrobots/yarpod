/** An episode folder to an `Episode`, and the cache that saves doing it twice. */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { parseEpisode } from "../core/index.ts";
import { assert } from "../core/assert.ts";
import { isFrame, type Frame, type Range } from "../core/time.ts";
import {
  HOSTS,
  type Episode,
  type HostId,
  type Media,
  type Part,
  type ScreenShare,
  type ShowAssets,
  type Take,
} from "../core/types.ts";
import { clapsOf } from "./claps.ts";
import { recordingOf, type RecordedPart } from "./join.ts";
import { PODIO_KEEP_DIR, readPodio } from "./podio.ts";
import { probe } from "./probe.ts";
import { filesOf, type ListedFile, type ScannedPart } from "./scan.ts";
import { activeRangesOfShare } from "./shares.ts";
import { requireSteadyPicture } from "./steady.ts";

/** A listed file with what the cache key needs. */
interface StatedFile extends ListedFile {
  readonly mtimeMs: number;
}

const ASSET_PATHS: Readonly<Record<keyof ShowAssets, string>> = {
  opening: "opening_sequence.mp4",
  codingOpening: "hackers_opening_sequence.mp4",
  closing: "closing_credits.mp4",
  transitionMusic: "MX/31 70S COP SHOW/POOR BUT HONEST s.AIF",
};

const MEGABYTE = 1024 * 1024;

/** Stands for a file's first and last megabyte. */
async function digestOf(path: string, size: number): Promise<string> {
  const hash = createHash("sha256");
  const file = await open(path, "r");
  try {
    const head = Buffer.alloc(Math.min(MEGABYTE, size));
    await file.read(head, 0, head.length, 0);
    hash.update(head);
    const tail = Buffer.alloc(Math.min(MEGABYTE, size));
    await file.read(tail, 0, tail.length, size - tail.length);
    hash.update(tail);
  } finally {
    await file.close();
  }
  return hash.digest("hex");
}

/** The files directly in `dir/relative`, and the folders there. A missing folder is empty. */
async function entriesOf(dir: string, relative: string) {
  const files: { path: string; size: number; mtimeMs: number }[] = [];
  const folders: string[] = [];
  let names: string[];
  try {
    names = await readdir(join(dir, relative));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && relative !== "") {
      return { files, folders };
    }
    throw error;
  }
  for (const name of names.toSorted()) {
    const path = relative === "" ? name : `${relative}/${name}`;
    // stat, not lstat: a part's files are often links into the library.
    const stats = await stat(join(dir, path));
    if (stats.isDirectory()) folders.push(name);
    else if (stats.isFile()) files.push({ path, size: stats.size, mtimeMs: stats.mtimeMs });
  }
  return { files, folders };
}

/** Every file that can belong to an episode: the folder, its `pt<N>` folders, and podio's `kept` in each. */
export async function listFolder(dir: string): Promise<StatedFile[]> {
  const found: { path: string; size: number; mtimeMs: number }[] = [];
  const top = await entriesOf(dir, "");
  const partDirs = ["", ...top.folders.filter((name) => /^pt\d+$/i.test(name))];
  for (const partDir of partDirs) {
    const part = partDir === "" ? top : await entriesOf(dir, partDir);
    found.push(...part.files);
    if (!part.folders.includes(PODIO_KEEP_DIR)) continue;
    const keptDir = partDir === "" ? PODIO_KEEP_DIR : `${partDir}/${PODIO_KEEP_DIR}`;
    for (const host of (await entriesOf(dir, keptDir)).folders) {
      found.push(...(await entriesOf(dir, `${keptDir}/${host}`)).files);
    }
  }
  const sizes = new Map<number, number>();
  for (const file of found) sizes.set(file.size, (sizes.get(file.size) ?? 0) + 1);
  return Promise.all(
    found.map(async (file) => ({
      ...file,
      digest: sizes.get(file.size)! > 1 ? await digestOf(join(dir, file.path), file.size) : null,
    })),
  );
}

/** The episode's number, from the nearest folder name that carries one: `ep29-prep`, `ep30/pt1`. */
export function episodeNumberOf(dir: string): number {
  for (let at = dir; ; at = dirname(at)) {
    const match = /^ep(?:isode)?[-_ ]?(\d+)/i.exec(basename(at));
    if (match !== null) return Number(match[1]);
    if (dirname(at) === at) break;
  }
  throw new Error(`${dir}: no folder on this path is named for an episode (ep29, ep30, ...)`);
}

/** The one asset that a library can be without: it is asked for only by a coding episode. */
const OPTIONAL_ASSET = "codingOpening";

/** An asset's size and time; null for the optional one where the library does not have it. */
async function assetStats(library: string, asset: keyof ShowAssets) {
  try {
    return await stat(join(library, ASSET_PATHS[asset]));
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
    if (isMissing && asset === OPTIONAL_ASSET) return null;
    throw error;
  }
}

async function assetsOf(library: string): Promise<ShowAssets> {
  const measured = (asset: keyof ShowAssets) => probe(join(library, ASSET_PATHS[asset]), "asset");
  const hasCoding = (await assetStats(library, OPTIONAL_ASSET)) !== null;
  const [opening, codingOpening, closing, transitionMusic] = await Promise.all([
    measured("opening"),
    hasCoding ? measured(OPTIONAL_ASSET) : null,
    measured("closing"),
    measured("transitionMusic"),
  ]);
  // Core's rules say which of these needs a picture; the one that has it keeps its shape.
  const pictures = [opening, codingOpening, closing].filter((media) => media?.hasVideo === true);
  await Promise.all(pictures.map((media) => requireSteadyPicture(media!.path)));
  return { opening, codingOpening, closing, transitionMusic };
}

function clipped(ranges: readonly Range[], frames: Frame): Range[] {
  return ranges
    .map((range) => ({ start: Math.min(range.start, frames), end: Math.min(range.end, frames) }))
    .filter((range) => range.end > range.start);
}

/** Measure one part. `offset` is filled in by the caller, who knows the parts before it. */
async function partOf(dir: string, scanned: RecordedPart): Promise<Omit<Part, "offset">> {
  const absolute = (path: string): string => join(dir, path);
  const takeOf = async (host: HostId): Promise<Take> => {
    const files = scanned.takes[host];
    const picture = files.prepped ?? files.camera;
    assert(picture !== null, `${scanned.id}: scan passed a take without a picture`);
    const media = await probe(absolute(picture), "take");
    if (!media.hasVideo) throw new Error(`${media.path}: a take needs a picture`);
    // The file measured is the one the renderer reads the take's picture from.
    const steady = requireSteadyPicture(media.path);
    const away = clipped(files.away, media.frames);
    if (files.prepped === null) {
      await steady;
      return { host, media, words: [], bleeps: [], away };
    }
    const [podio] = await Promise.all([
      readPodio({
        transcript: files.transcript && absolute(files.transcript),
        manifest: files.manifest && absolute(files.manifest),
        analysis: files.analysis && absolute(files.analysis),
      }),
      steady,
    ]);
    return { host, media, ...podio, away };
  };
  const shareOf = async (share: ScannedPart["shares"][number]): Promise<ScreenShare> => {
    const media = await probe(absolute(share.path), "share");
    if (!media.hasVideo) throw new Error(`${media.path}: a screen share needs a picture`);
    const [active] = await Promise.all([
      activeRangesOfShare(media),
      requireSteadyPicture(media.path),
    ]);
    return { id: share.id, media, active };
  };
  // Claps are looked for in Josh's raw sound: the board is his, and the measured levels are its.
  const joshFiles = scanned.takes.josh;
  const clapSound = joshFiles.sound ?? joshFiles.camera ?? joshFiles.prepped;
  assert(clapSound !== null, `${scanned.id}: scan passed Josh without a file`);

  const [josh, ian, shares, claps] = await Promise.all([
    takeOf("josh"),
    takeOf("ian"),
    Promise.all(scanned.shares.map(shareOf)),
    clapsOf(absolute(clapSound)),
  ]);
  const frames = Math.min(josh.media.frames, ian.media.frames);
  return {
    id: scanned.id,
    frames,
    takes: { josh, ian },
    shares: shares.map((share) => ({ ...share, active: clipped(share.active, frames) })),
    claps: claps.filter((clap) => clap < frames),
  };
}

// The cache

// 2: a take's length became the shorter of its picture and its sound.
// 3: a screen share is as long as its picture; sound is measured to the sample.
// 4: an episode is cached only when every picture keeps one size and pixel format.
// 5: a screen share starts at its first real picture, not at the last black frame.
// 6: a take says when its host was away.
const CACHE_VERSION = 6;
const CACHE_NAME = "episode.json";

interface Cached {
  readonly version: number;
  readonly key: string;
  readonly episode: Episode;
}

/**
 * Changes when any file the episode was made from changes its path, size or
 * modification time, and when the episode folder is another one: an episode
 * holds absolute paths and the number in the folder's name, and a folder
 * that is renamed or copied keeps its files' sizes and times.
 */
export function cacheKeyOf(
  folder: string,
  files: readonly { path: string; size: number; mtimeMs: number }[],
): string {
  assert(isAbsolute(folder), `the cache key needs the folder's absolute path, not ${folder}`);
  const facts = files
    .map((file) => [file.path, file.size, file.mtimeMs] as const)
    .toSorted((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return createHash("sha256")
    .update(JSON.stringify([CACHE_VERSION, folder, facts]))
    .digest("hex");
}

/** Where the cache is kept: in the episode folder, or under the user's cache when that is read-only. */
export function cachePathsOf(
  dir: string,
  cacheHome: string,
): { inFolder: string; inCache: string } {
  const name = createHash("sha256").update(dir).digest("hex").slice(0, 16);
  return {
    inFolder: join(dir, "yarpod", CACHE_NAME),
    inCache: join(cacheHome, "yarpod", `${basename(dir)}-${name}`, CACHE_NAME),
  };
}

function cacheHomeOf(env: NodeJS.ProcessEnv): string {
  const home = env.XDG_CACHE_HOME;
  return home !== undefined && home !== "" ? home : join(homedir(), ".cache");
}

/** The cached episode for this key, or null: no cache, another key, or a file that is not an episode. */
export async function readCache(
  dir: string,
  cacheHome: string,
  key: string,
): Promise<Episode | null> {
  const paths = cachePathsOf(dir, cacheHome);
  for (const path of [paths.inFolder, paths.inCache]) {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    let cached: unknown;
    try {
      cached = JSON.parse(text);
    } catch {
      continue;
    }
    if (!isRecord(cached) || cached.version !== CACHE_VERSION || cached.key !== key) continue;
    try {
      return parseCachedEpisode(cached.episode);
    } catch {
      continue;
    }
  }
  return null;
}

function randomSuffix(): string {
  return randomBytes(12).toString("hex");
}

/**
 * Put `text` at `path` so that a reader never sees half a file: written
 * beside it and renamed. The temporary file is created here, exclusively and
 * under a name nobody could have predicted, so the write never goes through
 * a link somebody left in the folder to a file of the owner's. The rename
 * replaces a link at `path`; it does not follow it.
 */
export async function writeWhole(
  path: string,
  text: string,
  suffixOf: () => string = randomSuffix,
): Promise<void> {
  const partial = `${path}.${suffixOf()}.partial`;
  // "wx": fails with EEXIST when the name is taken, a dangling link included.
  const file = await open(partial, "wx", 0o644);
  try {
    try {
      await file.writeFile(text);
    } finally {
      await file.close();
    }
    await rename(partial, path);
  } catch (error) {
    // The file is this call's own: it was created above. The first error is the one to report.
    await unlink(partial).catch(() => undefined);
    throw error;
  }
}

/** Write the cache; returns where it went. */
export async function writeCache(
  dir: string,
  cacheHome: string,
  key: string,
  episode: Episode,
): Promise<string> {
  const cached: Cached = { version: CACHE_VERSION, key, episode };
  const text = JSON.stringify(cached);
  const paths = cachePathsOf(dir, cacheHome);
  const write = async (path: string): Promise<void> => {
    await mkdir(dirname(path), { recursive: true });
    await writeWhole(path, text);
  };
  try {
    await write(paths.inFolder);
    return paths.inFolder;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EACCES" && code !== "EROFS" && code !== "EPERM") throw error;
  }
  await write(paths.inCache);
  return paths.inCache;
}

// Reading the cache back. Stands in for core's parseEpisode until that exists.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function need(condition: boolean, what: string): asserts condition {
  if (!condition) throw new Error(`cached episode: ${what}`);
}

function listOf<T>(value: unknown, what: string, item: (value: unknown, what: string) => T): T[] {
  need(Array.isArray(value), `${what} is not a list`);
  return (value as unknown[]).map((entry, index) => item(entry, `${what}[${index}]`));
}

function frameOf(value: unknown, what: string): Frame {
  need(isFrame(value), `${what} is not a frame`);
  return value as Frame;
}

function secondsOf(value: unknown, what: string): number {
  need(typeof value === "number" && Number.isFinite(value), `${what} is not a time`);
  return value as number;
}

function textOf(value: unknown, what: string): string {
  need(typeof value === "string", `${what} is not text`);
  return value as string;
}

function rangeOf(value: unknown, what: string): Range {
  need(isRecord(value), `${what} is not a range`);
  const range = value as Record<string, unknown>;
  const start = frameOf(range.start, `${what}.start`);
  const end = frameOf(range.end, `${what}.end`);
  need(start <= end, `${what} ends before it starts`);
  return { start, end };
}

function mediaOf(value: unknown, what: string): Media {
  need(isRecord(value), `${what} is not a media file`);
  const media = value as Record<string, unknown>;
  need(typeof media.hasVideo === "boolean", `${what}.hasVideo is not yes or no`);
  need(typeof media.hasAudio === "boolean", `${what}.hasAudio is not yes or no`);
  return {
    path: textOf(media.path, `${what}.path`),
    frames: frameOf(media.frames, `${what}.frames`),
    width: frameOf(media.width, `${what}.width`),
    height: frameOf(media.height, `${what}.height`),
    hasVideo: media.hasVideo as boolean,
    hasAudio: media.hasAudio as boolean,
  };
}

function takeOfCached(value: unknown, host: HostId, what: string): Take {
  need(isRecord(value), `${what} is not a take`);
  const take = value as Record<string, unknown>;
  need(take.host === host, `${what}.host is not ${host}`);
  return {
    host,
    media: mediaOf(take.media, `${what}.media`),
    words: listOf(take.words, `${what}.words`, (entry, where) => {
      need(isRecord(entry), `${where} is not a word`);
      const word = entry as Record<string, unknown>;
      return {
        text: textOf(word.text, `${where}.text`),
        start: secondsOf(word.start, `${where}.start`),
        end: secondsOf(word.end, `${where}.end`),
        confidence: secondsOf(word.confidence, `${where}.confidence`),
      };
    }),
    bleeps: listOf(take.bleeps, `${what}.bleeps`, (entry, where) => {
      need(isRecord(entry), `${where} is not a bleep`);
      const bleep = entry as Record<string, unknown>;
      return {
        start: secondsOf(bleep.start, `${where}.start`),
        end: secondsOf(bleep.end, `${where}.end`),
        term: textOf(bleep.term, `${where}.term`),
      };
    }),
    away: listOf(take.away, `${what}.away`, rangeOf),
  };
}

function partOfCached(value: unknown, what: string): Part {
  need(isRecord(value), `${what} is not a part`);
  const part = value as Record<string, unknown>;
  need(isRecord(part.takes), `${what}.takes is missing`);
  const takes = part.takes as Record<string, unknown>;
  return {
    id: textOf(part.id, `${what}.id`),
    offset: frameOf(part.offset, `${what}.offset`),
    frames: frameOf(part.frames, `${what}.frames`),
    takes: {
      josh: takeOfCached(takes.josh, "josh", `${what}.takes.josh`),
      ian: takeOfCached(takes.ian, "ian", `${what}.takes.ian`),
    },
    shares: listOf(part.shares, `${what}.shares`, (entry, where) => {
      need(isRecord(entry), `${where} is not a screen share`);
      const share = entry as Record<string, unknown>;
      return {
        id: textOf(share.id, `${where}.id`),
        media: mediaOf(share.media, `${where}.media`),
        active: listOf(share.active, `${where}.active`, rangeOf),
      };
    }),
    claps: listOf(part.claps, `${what}.claps`, frameOf),
  };
}

/** Untrusted JSON to an Episode whose parts lie end to end, or an Error naming what is wrong. */
export function parseCachedEpisode(value: unknown): Episode {
  need(isRecord(value), "not an episode");
  const episode = value as Record<string, unknown>;
  need(isRecord(episode.assets), "assets is missing");
  const assets = episode.assets as Record<string, unknown>;
  const parts = listOf(episode.parts, "parts", partOfCached);
  const frames = frameOf(episode.frames, "frames");
  let offset = 0;
  for (const part of parts) {
    need(part.offset === offset, `part ${part.id} does not start where the one before it ends`);
    offset += part.frames;
  }
  need(offset === frames, "frames is not the sum of the parts");
  return {
    number: frameOf(episode.number, "number"),
    dir: textOf(episode.dir, "dir"),
    frames,
    parts,
    assets: {
      opening: mediaOf(assets.opening, "assets.opening"),
      codingOpening:
        assets.codingOpening === null
          ? null
          : mediaOf(assets.codingOpening, "assets.codingOpening"),
      closing: mediaOf(assets.closing, "assets.closing"),
      transitionMusic: mediaOf(assets.transitionMusic, "assets.transitionMusic"),
    },
  };
}

// loadEpisode

export async function loadEpisode(dir: string, options?: { library?: string }): Promise<Episode> {
  const folder = resolve(dir);
  const library = options?.library ?? process.env.YELLING_AT_ROBOTS_LIBRARY;
  if (library === undefined || library === "") {
    throw new Error(
      "no library: set YELLING_AT_ROBOTS_LIBRARY to the folder with the show's assets",
    );
  }
  const number = episodeNumberOf(folder);
  // The part folders, and the folders where yarpod itself prepared takes.
  const { parts: scanned, files } = await recordingOf(folder);

  const statedByPath = new Map(files.map((file) => [file.path, file]));
  const made = scanned.flatMap(filesOf).map((path) => statedByPath.get(path)!);
  for (const asset of Object.keys(ASSET_PATHS) as (keyof ShowAssets)[]) {
    const path = join(resolve(library), ASSET_PATHS[asset]);
    const stats = await assetStats(resolve(library), asset);
    if (stats === null) continue;
    made.push({ path, size: stats.size, mtimeMs: stats.mtimeMs, digest: null });
  }
  const key = cacheKeyOf(folder, made);
  const cacheHome = cacheHomeOf(process.env);
  const cached = await readCache(folder, cacheHome, key);
  // Whatever its origin, an episode enters yarpod through core's rules.
  if (cached !== null) return parseEpisode(cached);

  const [assets, measured] = await Promise.all([
    assetsOf(resolve(library)),
    Promise.all(scanned.map((part) => partOf(folder, part))),
  ]);
  const parts: Part[] = [];
  let offset = 0;
  for (const part of measured) {
    parts.push({ ...part, offset });
    offset += part.frames;
  }
  for (const host of HOSTS) {
    assert(
      parts.every((part) => part.takes[host].host === host),
      `a take of ${host} is filed under the other host`,
    );
  }
  const episode: Episode = { number, dir: folder, frames: offset, parts, assets };
  await writeCache(folder, cacheHome, key, episode);
  return parseEpisode(episode);
}
