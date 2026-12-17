/**
 * Which files the browser may name by path, to read or to put in a slot:
 * those inside the folders given, after every link and `..` has been followed.
 */
import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, sep } from "node:path";
import { RequestError } from "./ops.ts";

/** What a generated file can be. Anything else in the folders is not served. */
export const MEDIA_TYPES: Readonly<Record<string, string>> = {
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".png": "image/png",
  // A recorded voice-over is a prepared WAV, played back in its slot.
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
};

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

async function realOrNull(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export const STILL_EXTENSIONS: readonly string[] = [".jpeg", ".jpg", ".png", ".webp"];

/** Whether a real path lies inside a folder, which may not exist. */
export async function isInside(real: string, root: string): Promise<boolean> {
  const realRoot = await realOrNull(root);
  return realRoot !== null && real.startsWith(realRoot + sep);
}

/**
 * The real path of a media file that lies inside one of `roots`, or a
 * RequestError: 400 for a path that is not absolute, 404 for no such file,
 * 403 for one that is elsewhere or is not a picture or a video.
 */
export async function mediaFileInside(path: string, roots: readonly string[]): Promise<string> {
  if (!isAbsolute(path) || path.includes("\0")) {
    throw new RequestError(400, "path is not an absolute path");
  }
  const real = await realOrNull(path);
  if (real === null) throw new RequestError(404, `no such file: ${path}`);
  const inside = await Promise.all(roots.map((root) => isInside(real, root)));
  if (!inside.includes(true))
    throw new RequestError(403, `${path} is outside the episode's folders`);
  if (MEDIA_TYPES[extname(real).toLowerCase()] === undefined) {
    throw new RequestError(403, `${path} is not a picture, a video or a recording`);
  }
  if (!(await stat(real)).isFile()) throw new RequestError(404, `no such file: ${path}`);
  return real;
}

/**
 * Check that `path`, which a decision from the browser names as a slot's
 * media, is a file inside one of `roots`, or throw a RequestError: 422 when
 * it is no path to a file, 403 when the file is elsewhere.
 */
export async function requireSlotMediaInside(
  path: string,
  roots: readonly string[],
): Promise<void> {
  if (!isAbsolute(path) || path.includes("\0")) {
    throw new RequestError(422, `a slot's media is not an absolute path: ${path}`);
  }
  const real = await realOrNull(path);
  if (real === null) {
    throw new RequestError(422, `a slot's media names a file that does not exist: ${path}`);
  }
  const inside = await Promise.all(roots.map((root) => isInside(real, root)));
  if (!inside.includes(true)) {
    throw new RequestError(
      403,
      `a slot's media is outside the episode's state folder and the library: ${path}`,
    );
  }
  if (!(await stat(real)).isFile()) {
    throw new RequestError(422, `a slot's media is not a file: ${path}`);
  }
}

export function mediaTypeOf(path: string): string {
  const type = MEDIA_TYPES[extname(path).toLowerCase()];
  if (type === undefined) throw new Error(`assertion failed: ${path} is not a media file`);
  return type;
}
