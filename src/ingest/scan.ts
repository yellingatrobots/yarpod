/**
 * Which file is what, from a listing of an episode folder. Pure: the listing
 * is made elsewhere (`episode.ts`, `podio.ts`), so naming is tested without a
 * disk.
 *
 * A part's prepared takes are in the part folder, where a run of podio by
 * hand leaves them, or in yarpod's own prep folder (`podio.ts` makes it):
 * `<part>/yarpod/prep/`, or outside a read-only episode folder, listed as
 * `../<anything>/prep/<part id>/`. A take prepared in the part folder is read
 * from there whole; the prep folder is used for a take the part folder has
 * not prepared.
 */
import { HOSTS, type HostId } from "../core/types.ts";

/** One file of the listing. */
export interface ListedFile {
  /** Relative to the episode folder, with `/` between folders. */
  readonly path: string;
  readonly size: number;
  /**
   * Stands for the file's first and last megabyte. Null when no other listed
   * file has the same size, since it then has no duplicate.
   */
  readonly digest: string | null;
}

/** One host's files in one part; paths as listed. */
export interface ScannedTake {
  /** The raw `.mp4`. */
  readonly camera: string | null;
  /** The raw `.wav`. */
  readonly sound: string | null;
  /** podio's `_prepped.mov`. */
  readonly prepped: string | null;
  readonly transcript: string | null;
  readonly manifest: string | null;
  readonly analysis: string | null;
}

export interface ScannedShare {
  /** The file name without `.mp4`. */
  readonly id: string;
  readonly path: string;
}

export interface ScannedPart {
  readonly id: string;
  /** Relative to the episode folder; empty when the episode is flat. */
  readonly dir: string;
  readonly takes: Readonly<Record<HostId, ScannedTake>>;
  readonly shares: readonly ScannedShare[];
}

/** The folder cannot be read as an episode; the message says why. */
export class ScanError extends Error {}

/** The id of the only part of a flat episode. */
export const FLAT_PART_ID = "pt1";

/** yarpod's prep folder, relative to its part. */
export const PREP_DIR = "yarpod/prep";

/** A file of a prep folder outside the episode folder: its part and its path within the prep folder. */
function outsidePrepOf(path: string): { partId: string; relative: string } | null {
  const match = /^\.\.\/(?:.*\/)?prep\/pt(\d+)\/(.+)$/i.exec(path);
  return match === null ? null : { partId: `pt${Number(match[1])}`, relative: match[2]! };
}

const HOST_NAMES: Readonly<Record<string, HostId>> = { josh: "josh", ian: "ian", foz: "ian" };
const HOST_LABELS: Readonly<Record<HostId, string>> = { josh: "Josh", ian: "Ian" };

type TakeFile = keyof ScannedTake;
const TAKE_FILE_LABELS: Readonly<Record<TakeFile, string>> = {
  camera: "camera",
  sound: "raw sound",
  prepped: "prepped take",
  transcript: "transcript",
  manifest: "manifest",
  analysis: "analysis",
};

const naturalOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** What a file is within its part, from its path relative to the part. */
function roleOf(relative: string): { host: HostId; file: TakeFile } | "share" | null {
  const name = relative.toLowerCase();
  if (/^screenshare[^/]*\.mp4$/.test(name)) return "share";
  const flat = /^(josh|ian|foz)(\.mp4|\.wav|_prepped\.mov)$/.exec(name);
  if (flat !== null) {
    const file = flat[2] === ".mp4" ? "camera" : flat[2] === ".wav" ? "sound" : "prepped";
    return { host: HOST_NAMES[flat[1]!]!, file };
  }
  const kept = /^kept\/(josh|ian|foz)\/(?:\1_(transcript|manifest)\.json|(audio_analysis)\.toml)$/;
  const match = kept.exec(name);
  if (match === null) return null;
  const file = match[3] !== undefined ? "analysis" : (match[2] as "transcript" | "manifest");
  return { host: HOST_NAMES[match[1]!]!, file };
}

/** Exact duplicates count once: of each set, the shortest name, then the first by name. */
function withoutDuplicates(files: readonly ListedFile[]): ListedFile[] {
  const preferred = files.toSorted(
    (a, b) => a.path.length - b.path.length || naturalOrder.compare(a.path, b.path),
  );
  const kept: ListedFile[] = [];
  for (const file of preferred) {
    const isDuplicate = kept.some(
      (other) => other.size === file.size && other.digest !== null && other.digest === file.digest,
    );
    if (!isDuplicate) kept.push(file);
  }
  return kept;
}

function scanPart(id: string, dir: string, files: readonly ListedFile[]): ScannedPart {
  const prefix = dir === "" ? "" : `${dir}/`;
  const prepPrefix = `${prefix}${PREP_DIR}/`;
  const shares: ListedFile[] = [];
  const found = new Map<string, ListedFile[]>();
  for (const file of files) {
    const outside = outsidePrepOf(file.path);
    const inPrep = outside !== null || file.path.startsWith(prepPrefix);
    const relative =
      outside !== null
        ? outside.relative
        : file.path.slice(inPrep ? prepPrefix.length : prefix.length);
    const role = roleOf(relative);
    if (role === null) continue;
    if (role === "share") {
      if (!inPrep) shares.push(file);
      continue;
    }
    const key = `${inPrep ? "prep" : "part"}:${role.host}:${role.file}`;
    found.set(key, [...(found.get(key) ?? []), file]);
  }

  const takeOf = (host: HostId): ScannedTake => {
    const one = (place: "part" | "prep", file: TakeFile): string | null => {
      const candidates = withoutDuplicates(found.get(`${place}:${host}:${file}`) ?? []);
      if (candidates.length > 1) {
        const names = candidates.map((c) => c.path).join(" and ");
        throw new ScanError(
          `${id}: ${names} are both ${HOST_LABELS[host]}'s ${TAKE_FILE_LABELS[file]} and differ`,
        );
      }
      return candidates[0]?.path ?? null;
    };
    // A prepared take is read from one place, all of it. The raw files are the part's own: what
    // the prep folder holds under those names are links to them.
    const place = one("part", "prepped") !== null ? "part" : "prep";
    return {
      camera: one("part", "camera"),
      sound: one("part", "sound"),
      prepped: one(place, "prepped"),
      transcript: one(place, "transcript"),
      manifest: one(place, "manifest"),
      analysis: one(place, "analysis"),
    };
  };
  const takes = { josh: takeOf("josh"), ian: takeOf("ian") };
  for (const host of HOSTS) {
    if (takes[host].camera === null && takes[host].prepped === null) {
      throw new ScanError(
        `${id} is missing ${HOST_LABELS[host]}: no camera file ` +
          `(${host === "ian" ? "ian.mp4 or foz.mp4" : "josh.mp4"}) in ${dir === "" ? "the folder" : dir}`,
      );
    }
  }
  return {
    id,
    dir,
    takes,
    shares: withoutDuplicates(shares)
      .toSorted((a, b) => naturalOrder.compare(a.path, b.path))
      .map((file) => ({
        id: file.path.slice(prefix.length).replace(/\.mp4$/i, ""),
        path: file.path,
      })),
  };
}

/** The parts of an episode folder, in order, with every file given its job. */
export function scan(files: readonly ListedFile[]): ScannedPart[] {
  const partDirs = new Map<number, string>();
  const flat: ListedFile[] = [];
  const outside: { partId: string; file: ListedFile }[] = [];
  for (const file of files) {
    const outsidePrep = outsidePrepOf(file.path);
    if (outsidePrep !== null) {
      outside.push({ partId: outsidePrep.partId, file });
      continue;
    }
    const partDir = /^(pt(\d+))\//i.exec(file.path);
    if (partDir === null) {
      if (roleOf(file.path) !== null) flat.push(file);
      continue;
    }
    const number = Number(partDir[2]);
    const known = partDirs.get(number);
    if (known !== undefined && known !== partDir[1]) {
      throw new ScanError(`${known} and ${partDir[1]} are both part ${number}`);
    }
    partDirs.set(number, partDir[1]!);
  }
  if (flat.length > 0 && partDirs.size > 0) {
    const dirs = [...partDirs.values()].join(", ");
    throw new ScanError(
      `recording files both in the folder itself (${flat[0]!.path}) and in ${dirs}: ` +
        `an episode is flat or in parts, not both`,
    );
  }
  const outsideOf = (id: string): ListedFile[] =>
    outside.filter((entry) => entry.partId === id).map((entry) => entry.file);
  if (flat.length > 0) {
    const inFolder = files.filter((file) => outsidePrepOf(file.path) === null);
    return [scanPart(FLAT_PART_ID, "", [...inFolder, ...outsideOf(FLAT_PART_ID)])];
  }
  if (partDirs.size === 0) {
    throw new ScanError("no recording found: no josh.mp4, and no pt1, pt2, ... folders");
  }
  return [...partDirs.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([number, dir]) =>
      scanPart(`pt${number}`, dir, [
        ...files.filter((file) => file.path.startsWith(`${dir}/`)),
        ...outsideOf(`pt${number}`),
      ]),
    );
}

/** Every file a scanned part names. */
export function filesOf(part: ScannedPart): string[] {
  const paths: (string | null)[] = part.shares.map((share) => share.path);
  for (const host of HOSTS) paths.push(...Object.values(part.takes[host]));
  return paths.filter((path) => path !== null);
}
