/**
 * The episode's podcast cover and video thumbnail, filed as the show always
 * has: `podcast_cover.png` at the size the candidate was made and
 * `video_thumbnail.jpg` at 1280x720, straight in `ASSETS/episodeNN/`.
 * Nothing is ever replaced: a taken name gets `_2`, `_3` and so on.
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readdir, rm, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { assert } from "../core/assert.ts";

export const ART_KINDS = ["cover", "thumbnail"] as const;
export type ArtKind = (typeof ART_KINDS)[number];

export interface ArtSize {
  readonly width: number;
  readonly height: number;
}

interface ArtFile {
  readonly stem: string;
  readonly extension: ".png" | ".jpg";
  /** Null: the size the candidate was made at. */
  readonly size: ArtSize | null;
}

export const ART: Readonly<Record<ArtKind, ArtFile>> = {
  cover: { stem: "podcast_cover", extension: ".png", size: null },
  thumbnail: { stem: "video_thumbnail", extension: ".jpg", size: { width: 1280, height: 720 } },
};

/**
 * Write a picture in `target`'s format: scaled to `size` exactly, or at its
 * own size when `size` is null. `target` is written whatever is there: it is
 * only ever given a path in a folder made for it. A stand-in in tests.
 */
export type ScaleStill = (source: string, target: string, size: ArtSize | null) => Promise<void>;

/** One picture through ffmpeg ends well inside this. */
const SCALE_DEADLINE_MS = 60_000;
/** How many numbered names are tried before filing gives up. */
const NUMBER_MAX = 1000;
/** How often filing tries again when someone else takes the name it chose. */
const ATTEMPTS_MAX = 3;

/**
 * The filter that fills `size` with the picture: scaled until both sides
 * reach it, then cropped about the centre, so no side is stretched.
 */
function fillFilter(size: ArtSize): string {
  const { width, height } = size;
  assert(Number.isInteger(width) && width > 0, "a width is a positive whole number");
  assert(Number.isInteger(height) && height > 0, "a height is a positive whole number");
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${width}:${height},setsar=1`
  );
}

/**
 * The ffmpeg arguments that write the picture in `target`'s format: filling
 * `size`, or with no filter at all when `size` is null, for a candidate of
 * another format than the one wanted.
 */
export function scaleArguments(source: string, target: string, size: ArtSize | null): string[] {
  const filter = size === null ? [] : ["-vf", fillFilter(size)];
  const quality = extname(target).toLowerCase() === ".png" ? [] : ["-q:v", "2"];
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    source,
    ...filter,
    "-frames:v",
    "1",
    ...quality,
    "-update",
    "1",
    target,
  ];
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function isPng(path: string): Promise<boolean> {
  const file = await open(path, "r");
  try {
    const head = Buffer.alloc(PNG_SIGNATURE.length);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    return bytesRead === head.length && head.equals(PNG_SIGNATURE);
  } finally {
    await file.close();
  }
}

function throughFfmpeg(source: string, target: string, size: ArtSize | null): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      "ffmpeg",
      scaleArguments(source, target, size),
      { timeout: SCALE_DEADLINE_MS, killSignal: "SIGKILL" },
      (error, _stdout, stderr) => {
        if (error === null) resolve();
        else
          reject(new Error(`ffmpeg could not scale ${source}: ${stderr.trim() || error.message}`));
      },
    );
  });
}

/** Decode the picture and keep nothing: a file that is cut off or is no picture is an error. */
function decodes(source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-xerror",
        "-err_detect",
        "explode",
        "-i",
        source,
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ],
      { timeout: SCALE_DEADLINE_MS, killSignal: "SIGKILL" },
      (error, _stdout, stderr) => {
        if (error === null && stderr.trim() === "") resolve();
        else
          reject(new Error(`ffmpeg could not read ${source}: ${stderr.trim() || error?.message}`));
      },
    );
  });
}

export const scaleStill: ScaleStill = async (source, target, size) => {
  // A PNG kept at its own size is the candidate itself: copied whole, with
  // whatever its maker wrote into it, such as a record of where it came from.
  const whole = size === null && extname(target).toLowerCase() === ".png" && (await isPng(source));
  if (!whole) return throughFfmpeg(source, target, size);
  await decodes(source);
  await copyFile(source, target);
};

/** Which filing of its kind a file name is: 1 for the bare name, n for `_n`; null for any other file. */
export function artNumberOf(fileName: string, kind: ArtKind): number | null {
  const { stem, extension } = ART[kind];
  if (!fileName.startsWith(stem) || !fileName.endsWith(extension)) return null;
  const middle = fileName.slice(stem.length, fileName.length - extension.length);
  if (middle === "") return 1;
  const numbered = /^_([1-9]\d{0,8})$/.exec(middle);
  if (numbered === null) return null;
  const number = Number(numbered[1]);
  return number >= 2 ? number : null;
}

/**
 * The first of `stem`, `stem_2`, `stem_3`, ... that no file in the folder
 * has as its name before the extension, whatever that extension is.
 */
export function nextArtName(fileNames: readonly string[], kind: ArtKind): string {
  const { stem, extension } = ART[kind];
  const taken = new Set(
    fileNames.map((name) => {
      const ending = extname(name);
      return ending === "" ? name : name.slice(0, -ending.length);
    }),
  );
  for (let number = 1; number <= NUMBER_MAX; number++) {
    const candidate = number === 1 ? stem : `${stem}_${number}`;
    if (!taken.has(candidate)) return `${candidate}${extension}`;
  }
  throw new Error(`no free name for ${stem} within ${NUMBER_MAX} tries`);
}

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export interface ArtFiling {
  /** `ASSETS/episodeNN` in the library. */
  readonly assetsDir: string;
  readonly kind: ArtKind;
  /** The chosen candidate. */
  readonly source: string;
  /** `<state>/generated`, where the picture to file is made before it is filed. */
  readonly generatedDir: string;
  readonly scale: ScaleStill;
}

/** Make the chosen picture in its kind's format and size and file it under the next free name. Returns where it went. */
export async function fileArt(filing: ArtFiling): Promise<string> {
  const art = ART[filing.kind];
  await mkdir(filing.generatedDir, { recursive: true });
  const scratch = await mkdtemp(join(filing.generatedDir, "art-"));
  try {
    const scaled = join(scratch, `${art.stem}${art.extension}`);
    await filing.scale(filing.source, scaled, art.size);
    await mkdir(filing.assetsDir, { recursive: true });
    // Someone else may take a name between the listing and the copy; the copy
    // refuses to replace a file, and the next name is tried.
    for (let attempt = 0; attempt < ATTEMPTS_MAX; attempt++) {
      const target = join(
        filing.assetsDir,
        nextArtName(await readdir(filing.assetsDir), filing.kind),
      );
      try {
        await copyFile(scaled, target, constants.COPYFILE_EXCL);
        return target;
      } catch (error) {
        if (!isCode(error, "EEXIST")) throw error;
      }
    }
    throw new Error(
      `could not file the ${filing.kind} in ${filing.assetsDir}: its names kept being taken`,
    );
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** The filed picture of a kind that was written last, the higher number on a tie; null when there is none. */
export async function newestArt(assetsDir: string, kind: ArtKind): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(assetsDir);
  } catch (error) {
    if (isCode(error, "ENOENT")) return null;
    throw error;
  }
  let newest: { path: string; writtenMs: number; number: number } | null = null;
  for (const name of names) {
    const number = artNumberOf(name, kind);
    if (number === null) continue;
    const path = join(assetsDir, name);
    const entry = await stat(path);
    if (!entry.isFile()) continue;
    const later =
      newest === null ||
      entry.mtimeMs > newest.writtenMs ||
      (entry.mtimeMs === newest.writtenMs && number > newest.number);
    if (later) newest = { path, writtenMs: entry.mtimeMs, number };
  }
  return newest === null ? null : newest.path;
}
