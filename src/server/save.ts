/**
 * Save: what the finished episode uses, copied from the episode's folder to
 * its places in the show's library. It can be run again at any time: a file
 * that is there already is left alone, so a second Save changes nothing.
 *
 * Nothing in the library is lost to it. A file that is in the way, and one
 * that an earlier Save put there and the episode no longer uses, goes to an
 * `archive` folder. A file that Save did not put there is otherwise not
 * touched.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { assert } from "../core/assert.ts";

export type AssetKind = "bumper" | "still" | "cover" | "thumbnail" | "notes" | "final";

/** One file of the finished episode, and where it belongs. */
export interface Asset {
  readonly kind: AssetKind;
  readonly source: string;
  /** Where it goes. Two assets never have one target: `withTargets` sees to that. */
  readonly target: string;
}

export interface SavedFile {
  readonly kind: AssetKind;
  readonly file: string;
  readonly sha256: string;
  /** `there`: the library had it already, and nothing was written. */
  readonly was: "copied" | "there";
}

export interface Moved {
  readonly from: string;
  readonly to: string;
}

export interface SaveResult {
  readonly files: readonly SavedFile[];
  readonly archived: readonly Moved[];
}

const ARCHIVE = "archive";
const NUMBER_MAX = 1000;

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function sizeOf(path: string): Promise<number | null> {
  try {
    const stats = await stat(path);
    return stats.isFile() ? stats.size : null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function hashOf(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path, { highWaterMark: 1024 * 1024 }), hash);
  return hash.digest("hex");
}

const stemOf = (name: string): string => basename(name, extname(name));

/**
 * The library folder of an episode's files, for a source in the episode's
 * folder, and no two with one name. A source that lies in the library already
 * keeps its place, and the others make way for it: `_2`, `_3` and so on.
 */
export function withTargets(
  wanted: readonly { readonly kind: AssetKind; readonly source: string; readonly folder: string }[],
): Asset[] {
  const taken = new Set<string>();
  const stays = (one: (typeof wanted)[number]) => dirname(one.source) === one.folder;
  for (const one of wanted) if (stays(one)) taken.add(join(one.folder, stemOf(one.source)));
  return wanted.map((one) => {
    const { kind, source, folder } = one;
    if (stays(one)) return { kind, source, target: source };
    const name = stemOf(source);
    let stem = join(folder, name);
    for (let number = 2; taken.has(stem); number += 1) stem = join(folder, `${name}_${number}`);
    taken.add(stem);
    return { kind, source, target: `${stem}${extname(source).toLowerCase()}` };
  });
}

/** Move a file to the `archive` folder beside it, under the next number: `podcast_cover_1.png`. */
export async function archive(path: string, folder = dirname(path)): Promise<Moved> {
  const into = join(folder, ARCHIVE);
  await mkdir(into, { recursive: true });
  const taken = new Set((await readdir(into)).map(stemOf));
  for (let number = 1; number <= NUMBER_MAX; number += 1) {
    const stem = `${stemOf(path)}_${number}`;
    if (taken.has(stem)) continue;
    const to = join(into, `${stem}${extname(path).toLowerCase()}`);
    await rename(path, to);
    return { from: path, to };
  }
  throw new Error(`no free name for ${path} in ${into} within ${NUMBER_MAX} tries`);
}

/**
 * The files that one takes the place of: the one at its path. There is one
 * cover and one thumbnail, so theirs are of that name in whatever format.
 */
async function inTheWay({ kind, target }: Asset): Promise<string[]> {
  const folder = dirname(target);
  const isOne = kind === "cover" || kind === "thumbnail";
  return (await readdir(folder))
    .filter((name) =>
      isOne ? !name.startsWith(".") && stemOf(name) === stemOf(target) : name === basename(target),
    )
    .map((name) => join(folder, name));
}

async function same(one: string, other: string): Promise<boolean> {
  try {
    return (await realpath(one)) === (await realpath(other));
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** Put one asset in its place. What is copied is checked before it takes its name. */
async function put(
  asset: Asset,
  saved: ReadonlyMap<string, string>,
  archived: Moved[],
): Promise<SavedFile> {
  const { kind, source, target } = asset;
  const sha256 = await hashOf(source);
  if (await same(source, target)) return { kind, file: target, sha256, was: "there" };
  const size = await sizeOf(target);
  if (size !== null && size === (await sizeOf(source)) && (await hashOf(target)) === sha256) {
    return { kind, file: target, sha256, was: "there" };
  }
  await mkdir(dirname(target), { recursive: true });
  // Under a name nobody looks for until it is whole: a full disk leaves what was there.
  const partial = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}`);
  try {
    await copyFile(source, partial, constants.COPYFILE_EXCL);
    if ((await hashOf(partial)) !== sha256) {
      throw new Error(`${source} did not arrive whole in ${dirname(target)}`);
    }
    for (const other of await inTheWay(asset)) {
      // A master is a gigabyte, and the episode's folder keeps each; the log keeps all show
      // notes. Only one that Save did not make itself is worth keeping here too.
      const own =
        (kind === "final" || kind === "notes") && saved.get(other) === (await hashOf(other));
      if (!own) archived.push(await archive(other));
    }
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
  return { kind, file: target, sha256, was: "copied" };
}

/**
 * Put the assets in their places, and archive what earlier Saves put in the
 * library that is in none of them now. `saved` is what those wrote, each file
 * with its hash: one that was changed since is the owner's, and stays.
 * `keep` are files that must stay whatever they are. Nothing is touched when
 * a source is missing.
 */
export async function saveAssets(
  assets: readonly Asset[],
  options: { readonly saved: ReadonlyMap<string, string>; readonly keep: ReadonlySet<string> },
): Promise<SaveResult> {
  const { saved, keep } = options;
  assert(new Set(assets.map(({ target }) => target)).size === assets.length, "each has a target");
  const missing: string[] = [];
  for (const { source } of assets) if ((await sizeOf(source)) === null) missing.push(source);
  if (missing.length > 0) {
    throw new Error(
      `nothing was saved: the episode uses files that are gone: ${missing.join(", ")}`,
    );
  }
  const archived: Moved[] = [];
  const files: SavedFile[] = [];
  for (const asset of assets) files.push(await put(asset, saved, archived));
  const used = new Set(assets.map(({ target }) => target));
  for (const [file, sha256] of saved) {
    if (used.has(file) || keep.has(file) || (await sizeOf(file)) === null) continue;
    if ((await hashOf(file)) === sha256) archived.push(await archive(file));
  }
  return { files, archived };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What earlier Saves wrote and is still in its place, each with its hash, from their results in order. */
export function savedBefore(results: readonly unknown[]): Map<string, string> {
  const saved = new Map<string, string>();
  for (const result of results) {
    if (!isRecord(result)) continue;
    const { files, archived } = result;
    for (const moved of Array.isArray(archived) ? archived : [])
      if (isRecord(moved) && typeof moved.from === "string") saved.delete(moved.from);
    for (const file of Array.isArray(files) ? files : []) {
      if (!isRecord(file) || file.was !== "copied") continue;
      if (typeof file.file === "string" && typeof file.sha256 === "string")
        saved.set(file.file, file.sha256);
    }
  }
  return saved;
}

/** The show notes, in the state folder and in the library. */
export const NOTES_FILE = "show_notes.md";

/** The name the show's finished episodes have, in `FINAL_CUTS` and in the episode's folder. */
export function finalNameOf(episode: number): string {
  assert(Number.isInteger(episode) && episode > 0, "an episode's number is whole, and positive");
  return `yelling_at_robots_s01_e${String(episode).padStart(2, "0")}.mp4`;
}
