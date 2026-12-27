/**
 * The episode's podcast cover and video thumbnail, filed as the show always
 * has: `podcast_cover.png` at 1000x1000 and `video_thumbnail.jpg` at
 * 1280x720, both under 2 MB, straight in the episode's folder. The
 * bare name is always the one that was picked last; the one before it goes to
 * `archive/`, as `podcast_cover_1.png` and so on. Nothing is lost.
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { assert } from "../core/assert.ts";
import { archive } from "./save.ts";

export const ART_KINDS = ["cover", "thumbnail"] as const;
export type ArtKind = (typeof ART_KINDS)[number];

export interface ArtSize {
  readonly width: number;
  readonly height: number;
}

interface ArtFile {
  readonly stem: string;
  readonly extension: ".png" | ".jpg";
  readonly size: ArtSize;
}

export const ART: Readonly<Record<ArtKind, ArtFile>> = {
  cover: { stem: "podcast_cover", extension: ".png", size: { width: 1000, height: 1000 } },
  thumbnail: { stem: "video_thumbnail", extension: ".jpg", size: { width: 1280, height: 720 } },
};

/**
 * Write a picture in `target`'s format and at `size`, small enough to be
 * published. `target` is written whatever is there: it is only ever given a
 * path in a folder made for it. A stand-in in tests.
 */
export type ScaleStill = (source: string, target: string, size: ArtSize) => Promise<void>;

/** Riverside takes a cover or a thumbnail that is smaller than this, and no other. */
export const ART_BYTES_MAX = 2_000_000;
/** ffmpeg's JPEG qualities, the best first: the first one that fits is taken. */
const JPEG_QUALITIES = [2, 4, 7, 11, 16, 23, 31] as const;
/** The same for a PNG: every colour, or 256 of them, which is a byte for each pixel at most. */
const PNG_COLOURS = ["all", "256"] as const;
type Quality = (typeof JPEG_QUALITIES)[number] | (typeof PNG_COLOURS)[number];

/** One picture through ffmpeg ends well inside this. */
const SCALE_DEADLINE_MS = 60_000;

const isPngName = (path: string): boolean => extname(path).toLowerCase() === ".png";

/** What a picture can be written with in `target`'s format, the best first. */
const qualitiesOf = (target: string): readonly Quality[] =>
  isPngName(target) ? PNG_COLOURS : JPEG_QUALITIES;

/**
 * The filter that fills `size` with the picture, so that no side is
 * stretched: scaled until both sides reach it, then cropped about the centre.
 * A cover, which is square, is only ever made smaller: one that is smaller
 * already keeps its size.
 */
function fillFilter({ width, height }: ArtSize): string {
  assert(Number.isInteger(width) && width > 0, "a width is a positive whole number");
  assert(Number.isInteger(height) && height > 0, "a height is a positive whole number");
  if (width === height) {
    const side = `min(${width}\\,iw)`;
    return `crop=min(iw\\,ih):min(iw\\,ih),scale=${side}:${side}:flags=lanczos,setsar=1`;
  }
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${width}:${height},setsar=1`
  );
}

/** The ffmpeg arguments that write the picture in `target`'s format, filling `size`. */
export function scaleArguments(
  source: string,
  target: string,
  size: ArtSize,
  quality: Quality = qualitiesOf(target)[0]!,
): string[] {
  const palette =
    quality === "256" ? ",split[a][b];[a]palettegen=stats_mode=single[p];[b][p]paletteuse" : "";
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    source,
    "-vf",
    fillFilter(size) + palette,
    "-frames:v",
    "1",
    ...(isPngName(target) ? ["-pred", "mixed"] : ["-q:v", String(quality)]),
    "-update",
    "1",
    target,
  ];
}

function throughFfmpeg(
  source: string,
  target: string,
  size: ArtSize,
  quality: Quality,
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      "ffmpeg",
      scaleArguments(source, target, size, quality),
      { timeout: SCALE_DEADLINE_MS, killSignal: "SIGKILL" },
      (error, _stdout, stderr) => {
        if (error === null) resolve();
        else
          reject(new Error(`ffmpeg could not scale ${source}: ${stderr.trim() || error.message}`));
      },
    );
  });
}

/** Write the picture smaller than `bytesMax`, as good as that allows. */
export async function scaleUnder(
  source: string,
  target: string,
  size: ArtSize,
  bytesMax: number,
): Promise<void> {
  let bytes = 0;
  for (const quality of qualitiesOf(target)) {
    await throughFfmpeg(source, target, size, quality);
    ({ size: bytes } = await stat(target));
    if (bytes < bytesMax) return;
  }
  await rm(target);
  throw new Error(`${source} is ${bytes} bytes at the least, not under ${bytesMax}`);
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
  // ffmpeg writes a picture from the part there is of one that is cut off.
  await decodes(source);
  await scaleUnder(source, target, size, ART_BYTES_MAX);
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

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export interface ArtFiling {
  /** The episode's folder. */
  readonly folder: string;
  readonly kind: ArtKind;
  /** The chosen candidate. */
  readonly source: string;
  /** `<state>/generated`, where the picture to file is made before it is filed. */
  readonly generatedDir: string;
  readonly scale: ScaleStill;
}

/**
 * Make the chosen picture in its kind's format and size, and file it as the
 * kind's one, with the one before it in the archive. Returns where it went.
 */
export async function fileArt(filing: ArtFiling): Promise<string> {
  const { folder, kind } = filing;
  const { stem, extension, size } = ART[kind];
  await mkdir(filing.generatedDir, { recursive: true });
  const scratch = await mkdtemp(join(filing.generatedDir, "art-"));
  const partial = join(folder, `.${basename(scratch)}${extension}`);
  try {
    const scaled = join(scratch, `${stem}${extension}`);
    await filing.scale(filing.source, scaled, size);
    await mkdir(folder, { recursive: true });
    // Beside its place first: the one before it stays there until this one is whole.
    await copyFile(scaled, partial, constants.COPYFILE_EXCL);
    for (const name of await readdir(folder)) {
      if (basename(name, extname(name)) === stem) await archive(join(folder, name));
    }
    const target = join(folder, `${stem}${extension}`);
    await rename(partial, target);
    return target;
  } finally {
    await rm(scratch, { recursive: true, force: true });
    await rm(partial, { force: true });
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
