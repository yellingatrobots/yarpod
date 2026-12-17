/**
 * Filing results in the show's library, the way the show's own scripts do:
 * a still under `ASSETS/episodeNN/GFX/<name>.<ext>`, a video under
 * `ASSETS/episodeNN/BUMPERS/<name>.<ext>`. Nothing is ever overwritten: a
 * taken name gets `_2`, `_3` and so on.
 */
import { constants } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { assert } from "../core/assert.ts";

const STEM = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** How many numbered names are tried before filing gives up. */
const TRIES_MAX = 1000;

/** A file name without its last extension. */
function stemOf(fileName: string): string {
  const extension = extname(fileName);
  return extension === "" ? fileName : fileName.slice(0, -extension.length);
}

/**
 * The first of `stem`, `stem_2`, `stem_3`, ... that no file in the folder
 * has as its stem, whatever its extension: a video reuses its still's stem,
 * so the two must not be told apart by extension alone.
 */
export function nextFreeStem(fileNames: readonly string[], stem: string, from = 1): string {
  assert(STEM.test(stem), `"${stem}" is a bare file stem`);
  assert(Number.isInteger(from) && from >= 1, "numbering starts at 1");
  const taken = new Set(fileNames.map(stemOf));
  for (let index = from; index < from + TRIES_MAX; index++) {
    const candidate = index === 1 ? stem : `${stem}_${index}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error(`no free name for ${stem} within ${TRIES_MAX} tries`);
}

export function episodeDir(library: string, episode: number): string {
  if (!Number.isInteger(episode) || episode <= 0) {
    throw new Error(`episode must be a positive whole number: ${episode}`);
  }
  return join(library, "ASSETS", `episode${String(episode).padStart(2, "0")}`);
}

async function fileInto(directory: string, source: string, name: string): Promise<string> {
  if (!STEM.test(name)) throw new Error(`a name is letters, digits, _ and -: "${name}"`);
  const extension = extname(source).toLowerCase();
  if (extension === "") throw new Error(`the file to keep has no extension: ${source}`);
  await mkdir(directory, { recursive: true });
  // Someone else may take a name between the listing and the copy; the copy
  // refuses to replace a file, and the next name is tried.
  for (let attempt = 0; attempt < 3; attempt++) {
    const stem = nextFreeStem(await readdir(directory), name);
    const target = join(directory, `${stem}${extension}`);
    try {
      await copyFile(source, target, constants.COPYFILE_EXCL);
      return target;
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
    }
  }
  throw new Error(`could not file ${name} in ${directory}: its names kept being taken`);
}

export interface Filing {
  /** `$YELLING_AT_ROBOTS_LIBRARY`. */
  readonly library: string;
  readonly episode: number;
  /** The file to keep; its extension is kept, lowercased. */
  readonly source: string;
  /** A bare stem, such as `octoclop_tax_audit`. */
  readonly name: string;
}

/** Keep a chosen still. Returns where it went; the stem may carry `_2`. */
export function fileStill(filing: Filing): Promise<string> {
  const directory = join(episodeDir(filing.library, filing.episode), "GFX");
  return fileInto(directory, filing.source, filing.name);
}

/** Keep a generated video. Returns where it went; the stem may carry `_2`. */
export function fileVideo(filing: Filing): Promise<string> {
  const directory = join(episodeDir(filing.library, filing.episode), "BUMPERS");
  return fileInto(directory, filing.source, filing.name);
}
