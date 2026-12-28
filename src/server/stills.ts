/**
 * The files behind the stills of the event log: how a path is written in an
 * event, what the page is shown, and the pictures that no event names yet.
 */
import { varietyIn } from "../core/variety.ts";
import { calledName, characterName } from "../core/characters.ts";
import { readdir, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  projectStills,
  slotNow,
  stillsEnded,
  type StillCandidate,
  type StillsSet,
} from "../core/generation.ts";
import type { StillsView } from "./api.ts";
import { STILL_EXTENSIONS } from "./files.ts";
import type { Store } from "./store.ts";

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error && "code" in error)) return false;
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

export async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** A path as an event holds it: from the state folder when the file is in it, so the folder can move. */
export function pathInLog(dir: string, path: string): string {
  const inside = relative(dir, path);
  const outside = inside === "" || inside === ".." || inside.startsWith(`..${sep}`);
  return outside || isAbsolute(inside) ? path : inside;
}

/** The file that a path of an event names. */
export function pathFromLog(dir: string, path: string): string {
  return resolve(dir, path);
}

/** The candidates that are the cover and the thumbnail now, by the path each event has, and where each is filed. */
function filedArt(store: Pick<Store, "dir" | "events">): Map<string, string> {
  // The one that is picked takes the place of the one before, wherever that was filed.
  const last = new Map<unknown, readonly [string, string]>();
  for (const { type, fields } of store.events()) {
    if (type !== "art-filed" || typeof fields.still !== "string") continue;
    if (typeof fields.file !== "string") continue;
    last.set(fields.kind, [pathFromLog(store.dir, fields.still), fields.file]);
  }
  return new Map(last.values());
}

/** A picture that was since removed is said to be gone, not shown as a broken image. */
async function shown(
  dir: string,
  candidate: StillCandidate | null,
  filed: ReadonlyMap<string, string>,
) {
  if (candidate === null || !("file" in candidate)) return candidate;
  const file = pathFromLog(dir, candidate.file);
  const at = filed.get(file);
  if (await isFile(file)) return { ...candidate, file, ...(at === undefined ? {} : { filed: at }) };
  return { failed: `its picture is no longer at ${file}`, lost: true as const };
}

const stemOf = (path: string): string => basename(path, extname(path));

/** Every set of stills, the newest first, as the page shows it. */
export async function stillsViews(store: Pick<Store, "dir" | "events">): Promise<StillsView[]> {
  const now = slotNow(store.events());
  const filed = filedArt(store);
  const views = projectStills(store.events()).map(
    async ({
      files: _files,
      sent: _sent,
      directions,
      references,
      line,
      ...set
    }): Promise<StillsView> => ({
      ...set,
      ...(set.from === undefined ? {} : { from: pathFromLog(store.dir, set.from) }),
      styles: directions.map(varietyIn),
      characters: references.map((path) => calledName(characterName(stemOf(path)))),
      for: "slot" in set.for ? { slot: now(set.for.slot, line) } : set.for,
      candidates: await Promise.all(set.candidates.map((each) => shown(store.dir, each, filed))),
    }),
  );
  return (await Promise.all(views)).toReversed();
}

/** The pictures in a set's folder, by the alternate that made each. */
async function picturesOf(dir: string, set: StillsSet): Promise<Map<number, string>> {
  const pictures = new Map<number, string>();
  if (set.files === null) return pictures;
  let names: string[];
  try {
    names = await readdir(pathFromLog(dir, set.files.dir));
  } catch (error) {
    if (isMissing(error)) return pictures;
    throw error;
  }
  for (const name of names) {
    const extension = extname(name);
    const stem = basename(name, extension);
    if (!STILL_EXTENSIONS.includes(extension) || !stem.startsWith(`${set.files.name}_`)) continue;
    const number = Number(stem.slice(set.files.name.length + 1));
    if (Number.isInteger(number) && number >= 1 && number <= set.candidates.length) {
      pictures.set(number - 1, join(set.files.dir, name));
    }
  }
  return pictures;
}

/**
 * Write down the pictures of a set that are in its folder and in no event: an
 * agent finished one, and the server stopped before that was in the log.
 */
export async function keepPictures(store: Store, job: string): Promise<void> {
  const set = projectStills(store.events()).find((one) => one.job === job);
  if (set === undefined || stillsEnded(set)) return;
  const pictures = await picturesOf(store.dir, set);
  for (const [index, candidate] of set.candidates.entries()) {
    const file = pictures.get(index);
    if (candidate !== null || file === undefined) continue;
    const reply = "Found in the set's folder.";
    await store.record({ type: "still-made", job, index, file, reply });
  }
}

/** End a set whose events could not all be written, with the pictures that are there. */
export async function endInterrupted(store: Store, job: string): Promise<void> {
  await keepPictures(store, job);
  await store.record({ type: "stills-interrupted", job });
}
