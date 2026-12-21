/**
 * Which files the browser may name by path, to read or to put in a slot:
 * those inside the folders given, after every link and `..` has been followed.
 */
import { lstat, realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, sep } from "node:path";
import type { VoiceOver } from "../core/types.ts";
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

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

/** No such name, or a name under something that is no folder: either way nothing is there. */
function isMissing(error: unknown): boolean {
  const code = codeOf(error);
  return code === "ENOENT" || code === "ENOTDIR";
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

/**
 * Whether a real path lies inside a folder, which may not exist: it is the
 * folder itself or something below it.
 */
export async function isInside(real: string, root: string): Promise<boolean> {
  const realRoot = await realOrNull(root);
  if (realRoot === null) return false;
  return real === realRoot || real.startsWith(realRoot + sep);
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

/**
 * Refuse, with a 400 that names the field, a voice-over whose `finalized`
 * leads to the file its `recorded` leads to, by whatever spelling of the
 * path: `finalized` says podio bleeped it, and the recording was never
 * through that. A file that is gone is not the same file as any.
 */
export async function requireFinalizedIsNotRecorded(
  decisionId: string,
  voiceOver: VoiceOver,
): Promise<void> {
  const { recorded, finalized } = voiceOver;
  if (finalized === null) return;
  // What the decisions held before the browser's change was not asked whether it is a path.
  for (const path of [recorded.path, finalized.path]) {
    if (!isAbsolute(path) || path.includes("\0")) return;
  }
  const realRecorded = await realOrNull(recorded.path);
  const realFinalized = await realOrNull(finalized.path);
  if (realRecorded === null || realFinalized === null) return;
  if (realRecorded !== realFinalized) return;
  throw new RequestError(
    400,
    `${JSON.stringify(decisionId)} has a voice-over whose finalized, ${finalized.path}, ` +
      `is the same file as its recorded, ${recorded.path}`,
  );
}

/** Refuse, with a 409 that names it, a path that leads out of the state folder. */
async function requireInsideState(what: string, path: string, real: string, stateDir: string) {
  if (await isInside(real, stateDir)) return;
  const leads = real === path ? "" : ` (it leads to ${real})`;
  throw new RequestError(
    409,
    `${what}, ${path}, is outside the episode's state folder${leads}; nothing was touched`,
  );
}

/** Refuse, with a 409 that says why, a microphone's file that is gone, is no file, or cannot be read. */
async function requireMicrophoneFile(raw: string): Promise<void> {
  const name = `the file the microphone gave, ${raw},`;
  let isFile: boolean;
  try {
    isFile = (await stat(raw)).isFile();
  } catch (error) {
    // Only no such name is "gone"; under something that is no folder, the cause says so.
    if (codeOf(error) === "ENOENT") throw new RequestError(409, `${name} is gone`);
    const message = error instanceof Error ? error.message : String(error);
    throw new RequestError(409, `${name} cannot be read: ${message}`);
  }
  if (!isFile) throw new RequestError(409, `${name} is not a file`);
}

/**
 * Check, before Finalize writes anything, that the file the microphone gave
 * is there to read, and that all Finalize reads and writes lies
 * inside the episode's state folder with every link followed: the file the
 * microphone gave, the folder that file is in, where the second name and
 * podio's file are made as new entries, and the folder podio keeps its
 * intermediates in, which need not exist yet. A RequestError otherwise: 409.
 */
export async function requireFinalizeFiles(
  paths: { readonly raw: string; readonly keep: string },
  stateDir: string,
): Promise<void> {
  const { raw, keep } = paths;
  await requireMicrophoneFile(raw);
  await requireInsideState("the file the microphone gave", raw, await realpath(raw), stateDir);
  const folder = dirname(raw);
  // It holds `raw`, so it is there.
  await requireInsideState("the recording's folder", folder, await realpath(folder), stateDir);
  const realKeep = await realOrNull(keep);
  if (realKeep !== null) {
    await requireInsideState("the folder podio keeps its work in", keep, realKeep, stateDir);
    return;
  }
  // Nothing there is made new, inside the folder checked above. A link to nowhere is not nothing.
  const link = await lstat(keep).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) return false;
      throw error;
    },
  );
  if (link) {
    throw new RequestError(
      409,
      `the folder podio keeps its work in, ${keep}, is a link that leads nowhere; nothing was touched`,
    );
  }
}

export function mediaTypeOf(path: string): string {
  const type = MEDIA_TYPES[extname(path).toLowerCase()];
  if (type === undefined) throw new Error(`assertion failed: ${path} is not a media file`);
  return type;
}
