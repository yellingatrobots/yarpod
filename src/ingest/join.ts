/**
 * One recording of a take that is in two files.
 *
 * The first file starts when the other host's does and the second ends when
 * his does; between them the host was away. Both are put in one camera file
 * and one sound file as long as the other host's, black and silent between,
 * in yarpod's own prep folder. From there on the take is like any other, and
 * the downloaded files are only read.
 *
 * Beside them, `<host>.json` records what they were made from, which file came
 * first, and when the host was away. They are made again when any of the files
 * changed, or when the owner says that the other one came first.
 */
import { mkdir, mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { assert } from "../core/assert.ts";
import { FRAME_RATE, SAMPLES_PER_FRAME, isFrame, lengthOf } from "../core/time.ts";
import type { Frame, Range } from "../core/time.ts";
import { HOSTS, type HostId, type Media } from "../core/types.ts";
import { writeWhole } from "./episode.ts";
import { firstOf, levelsOf, talkingOf } from "./order.ts";
import { listEpisode, makePrepDir, type ListedPrepFile } from "./podio.ts";
import { probe } from "./probe.ts";
import { run } from "./run.ts";
import { HOST_LABELS, PREP_DIR, ScanError, scan } from "./scan.ts";
import type { ScannedPart, ScannedPiece, ScannedTake } from "./scan.ts";
import { NO_GRAPH_REBUILD, activeRangesOfShare } from "./shares.ts";
import { requireSteadyPicture } from "./steady.ts";

/** Ten minutes of recording take about one to encode. */
const JOIN_DEADLINE_MS = 2 * 60 * 60_000;
const RECORD_VERSION = 1;

/** A take whose camera and sound are each one file. */
export interface RecordedTake extends ScannedTake {
  /** Ranges, from the start of the part, in which the host was not recorded. */
  readonly away: readonly Range[];
}

export interface RecordedPart extends ScannedPart {
  readonly takes: Readonly<Record<HostId, RecordedTake>>;
}

/** What was joined, for the terminal. */
export interface JoinedTake {
  readonly part: string;
  readonly host: HostId;
  /** File names, in the order they play. */
  readonly first: string;
  readonly second: string;
  readonly away: readonly Range[];
  /** What to give `--first` when the order is wrong. */
  readonly secondKey: string;
}

export interface Recording {
  readonly parts: readonly RecordedPart[];
  /** Every file listed, and the files made here. */
  readonly files: readonly ListedPrepFile[];
  readonly joined: readonly JoinedTake[];
}

interface JoinRecord {
  readonly version: number;
  /** Name, size and time of each file it was made from. */
  readonly madeFrom: string;
  readonly first: string;
  readonly away: readonly Range[];
  /** The sizes of what was made: a file that is gone or cut short is made again. */
  readonly cameraBytes: number;
  /** Null when the two files came without separate sounds. */
  readonly soundBytes: number | null;
}

function isRange(value: unknown): value is Range {
  if (typeof value !== "object" || value === null) return false;
  const { start, end } = value as Partial<Range>;
  return isFrame(start) && isFrame(end) && start < end;
}

/** A record read back; null for one that is not there or not of this version. */
async function readRecord(path: string): Promise<JoinRecord | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const value = JSON.parse(text) as Partial<JoinRecord> | null;
  if (value?.version !== RECORD_VERSION) return null;
  const { madeFrom, first, away, cameraBytes, soundBytes } = value;
  if (
    typeof madeFrom !== "string" ||
    typeof first !== "string" ||
    !Array.isArray(away) ||
    typeof cameraBytes !== "number" ||
    (typeof soundBytes !== "number" && soundBytes !== null)
  ) {
    throw new Error(`${path}: not a record of a joined take`);
  }
  if (!away.every(isRange)) throw new Error(`${path}: its times away are not ranges`);
  return { version: RECORD_VERSION, madeFrom, first, away, cameraBytes, soundBytes };
}

function clock(frames: Frame): string {
  const seconds = Math.round(frames / FRAME_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

interface Placed {
  readonly piece: ScannedPiece;
  readonly media: Media;
}

/** The two pieces in the order they were recorded, or an error that says what to do. */
async function inOrder(
  where: string,
  placed: readonly [Placed, Placed],
  otherSound: string,
  absolute: (path: string) => string,
  first: string | null,
): Promise<readonly [Placed, Placed]> {
  const [a, b] = placed;
  if (first !== null) return a.piece.key === first ? [a, b] : [b, a];
  const levels = await Promise.all(
    [a.piece.sound ?? a.piece.camera, b.piece.sound ?? b.piece.camera, otherSound].map((path) =>
      levelsOf(absolute(path)),
    ),
  );
  const [one, two, other] = levels.map(talkingOf);
  const length = other!.length;
  const index = firstOf([one!.subarray(0, length), two!.subarray(0, length)], other!);
  if (index === null) {
    throw new ScanError(
      `${where} is in two files, and the sound does not say which came first: ` +
        `${basename(a.piece.camera)} or ${basename(b.piece.camera)}. Start again with ` +
        `--first ${a.piece.key || basename(a.piece.camera)} or ` +
        `--first ${b.piece.key || basename(b.piece.camera)}`,
    );
  }
  return index === 0 ? [a, b] : [b, a];
}

/** The graph that lays two pictures and their sounds in `frames`, the first at its start, the second at its end. */
export function joinArgsOf(
  first: { readonly camera: string; readonly sound: string | null; readonly frames: Frame },
  second: { readonly camera: string; readonly sound: string | null; readonly frames: Frame },
  size: { readonly width: number; readonly height: number },
  frames: Frame,
  out: { readonly camera: string; readonly sound: string },
): string[] {
  const gap = frames - first.frames - second.frames;
  assert(gap >= 0, "the two files fit in the length");
  const { width, height } = size;
  const box = `${width}:${height}`;
  const picture = (input: number, length: Frame, name: string): string =>
    `[${input}:v:0]trim=end_frame=${length},setpts=PTS-STARTPTS,` +
    `scale=${box}:force_original_aspect_ratio=decrease,pad=${box}:(ow-iw)/2:(oh-ih)/2,` +
    `setsar=1,format=yuv420p[${name}]`;
  // The first sound runs on, silent, until the second starts.
  const sound = (input: number, length: Frame, until: Frame, name: string): string =>
    `[${input}:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=mono,` +
    `atrim=end_sample=${length * SAMPLES_PER_FRAME},` +
    `apad=whole_len=${until * SAMPLES_PER_FRAME}[${name}]`;
  const black = `color=c=black:s=${width}x${height}:r=${FRAME_RATE}:d=${gap + 1},trim=end_frame=${gap},format=yuv420p[gap]`;
  const graph = [
    picture(0, first.frames, "v0"),
    ...(gap > 0 ? [black] : []),
    picture(1, second.frames, "v1"),
    `[v0]${gap > 0 ? "[gap]" : ""}[v1]concat=n=${gap > 0 ? 3 : 2}:v=1:a=0[v]`,
    sound(0, first.frames, first.frames + gap, "a0"),
    sound(1, second.frames, second.frames, "a1"),
    "[a0][a1]concat=n=2:v=0:a=1[a]",
  ];
  const cameras = [first.camera, second.camera].flatMap((path) => [
    ...NO_GRAPH_REBUILD,
    "-i",
    path,
  ]);
  const args = ["-v", "error", "-nostdin", "-y", ...cameras];
  const encode = ["-map", "[v]", "-map", "[a]", "-r", String(FRAME_RATE)].concat(
    ["-c:v", "libx264", "-preset", "fast", "-crf", "16", "-g", String(2 * FRAME_RATE)],
    ["-c:a", "aac", "-b:a", "192k", out.camera],
  );
  if (first.sound === null || second.sound === null) {
    return [...args, "-filter_complex", graph.join(";"), ...encode];
  }
  graph.push(
    sound(2, first.frames, first.frames + gap, "s0"),
    sound(3, second.frames, second.frames, "s1"),
    "[s0][s1]concat=n=2:v=0:a=1[s]",
  );
  return [
    ...args,
    "-i",
    first.sound,
    "-i",
    second.sound,
    "-filter_complex",
    graph.join(";"),
  ].concat(encode, ["-map", "[s]", "-c:a", "pcm_s16le", out.sound]);
}

/** When the host was away: between the two files, and while either is black there. */
function awayOf(
  first: readonly Range[],
  second: readonly Range[],
  secondStart: Frame,
  frames: Frame,
): Range[] {
  const start = first.at(-1)?.end ?? 0;
  const end = second.length === 0 ? frames : secondStart + second[0]!.start;
  return start < end ? [{ start, end }] : [];
}

interface JoinTask {
  readonly folder: string;
  readonly part: ScannedPart;
  readonly host: HostId;
  /** The key of the piece the owner says came first. */
  readonly first: string | null;
  readonly files: ReadonlyMap<string, ListedPrepFile>;
}

/** What the joined files are made from, as text: a change of any of it makes them again. */
function madeFromOf(task: JoinTask, other: ScannedTake): string {
  const { pieces } = task.part.takes[task.host];
  const paths = [
    ...pieces.flatMap((piece) => [piece.camera, piece.sound]),
    // Its picture says how long the take is, and its sound which file came first.
    other.camera ?? other.prepped,
    other.sound,
  ];
  return JSON.stringify(
    paths.flatMap((path) => {
      if (path === null) return [];
      const { size, mtimeMs } = task.files.get(path)!;
      return [[path, size, mtimeMs]];
    }),
  );
}

/** Encode the two files, under other names until they are whole. */
async function make(task: JoinTask, other: ScannedTake, out: JoinPaths): Promise<JoinRecord> {
  const { folder, part, host } = task;
  const absolute = (path: string): string => join(folder, path);
  const label = HOST_LABELS[host];
  const otherPicture = other.camera ?? other.prepped;
  assert(otherPicture !== null, `${part.id}: scan passed a take without a picture`);
  const [one, two] = part.takes[host].pieces;
  assert(one !== undefined && two !== undefined, "a take in pieces has two");
  // By their picture: a sound that stops a little short of it is filled up with silence.
  const [{ frames }, ...media] = await Promise.all([
    probe(absolute(otherPicture), "share"),
    probe(absolute(one.camera), "share"),
    probe(absolute(two.camera), "share"),
  ]);
  await Promise.all(media.map(({ path }) => requireSteadyPicture(path)));
  const total = media[0].frames + media[1].frames;
  if (total > frames) {
    const names = `${basename(one.camera)} and ${basename(two.camera)}`;
    throw new ScanError(
      `${part.id}: ${label}'s two files (${names}) last ${clock(total)} together, longer than ` +
        `the other host's ${clock(frames)}: one of them may belong to another part`,
    );
  }
  const [first, second] = await inOrder(
    `${part.id}: ${label}'s recording`,
    [
      { piece: one, media: media[0] },
      { piece: two, media: media[1] },
    ],
    other.sound ?? otherPicture,
    absolute,
    task.first,
  );
  const source = ({ piece, media: { frames: length } }: Placed) => ({
    camera: absolute(piece.camera),
    sound: piece.sound === null ? null : absolute(piece.sound),
    frames: length,
  });
  // In a folder nobody else has: another start may be joining the same take, and a name that
  // was known beforehand could be a link to a file of the owner's.
  const scratch = await mkdtemp(join(dirname(out.camera), "making-"));
  try {
    const partial = { camera: join(scratch, "camera.mp4"), sound: join(scratch, "sound.wav") };
    const [firstShown, secondShown] = await Promise.all([
      activeRangesOfShare(first.media),
      activeRangesOfShare(second.media),
      run("ffmpeg", joinArgsOf(source(first), source(second), first.media, frames, partial), {
        deadlineMs: JOIN_DEADLINE_MS,
      }),
    ]);
    if (first.piece.sound === null) await rm(out.sound, { force: true });
    else await rename(partial.sound, out.sound);
    await rename(partial.camera, out.camera);
    return {
      version: RECORD_VERSION,
      madeFrom: madeFromOf(task, other),
      first: first.piece.key,
      away: awayOf(firstShown, secondShown, frames - second.media.frames, frames),
      cameraBytes: (await stat(out.camera)).size,
      soundBytes: first.piece.sound === null ? null : (await stat(out.sound)).size,
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

const NOT_PREPARED = { prepped: null, transcript: null, manifest: null, analysis: null } as const;

interface JoinPaths {
  readonly camera: string;
  readonly sound: string;
  readonly record: string;
}

/** The size of a file, or null when it is not there. */
async function bytesOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Whether a take's `_prepped.mov` is what podio made of a joined take that is no longer one. */
async function isOfOldJoin(folder: string, host: HostId, prepped: string): Promise<boolean> {
  // One in the part folder is the owner's, whatever lies beside it.
  if (!prepped.startsWith("../") && !prepped.includes(`${PREP_DIR}/`)) return false;
  const record = join(dirname(join(folder, prepped)), "joined", `${host}.json`);
  return (await bytesOf(record)) !== null;
}

/** One take made whole: read from an earlier start when nothing changed, otherwise made. */
async function joinTake(task: JoinTask) {
  const { folder, part, host } = task;
  const other = part.takes[host === "josh" ? "ian" : "josh"];
  if (other.pieces.length > 0) {
    throw new ScanError(
      `${part.id}: Josh and Ian are both in two files, so neither shows where the other's go`,
    );
  }
  const prepDir = await makePrepDir(folder, part);
  const dir = join(prepDir, "joined");
  await mkdir(dir, { recursive: true });
  const out: JoinPaths = {
    camera: join(dir, `${host}.mp4`),
    sound: join(dir, `${host}.wav`),
    record: join(dir, `${host}.json`),
  };
  const take = part.takes[host];
  if (take.prepped !== null && dirname(join(folder, take.prepped)) !== prepDir) {
    throw new Error(
      `${part.id}: ${take.prepped} was prepared where yarpod can no longer write, so it cannot ` +
        `tell whether it still fits ${HOST_LABELS[host]}'s two files`,
    );
  }
  const known = await readRecord(out.record);
  const isCurrent =
    known !== null &&
    known.madeFrom === madeFromOf(task, other) &&
    known.cameraBytes === (await bytesOf(out.camera)) &&
    known.soundBytes === (await bytesOf(out.sound)) &&
    (task.first === null || task.first === known.first);
  let record = known;
  if (!isCurrent) {
    // What podio made of the old one goes first: were this stopped half way, it would be used.
    if (take.prepped !== null) await rm(join(folder, take.prepped));
    await rm(out.record, { force: true });
    record = await make(task, other, out);
    await writeWhole(out.record, `${JSON.stringify(record)}\n`);
  }
  assert(record !== null, "a joined take has its record");

  const { first: firstKey, away } = record;
  const first = take.pieces.find((piece) => piece.key === firstKey);
  const second = take.pieces.find((piece) => piece.key !== firstKey);
  assert(first !== undefined && second !== undefined, "the record names one of the two pieces");
  const made = [out.camera, out.record, ...(first.sound === null ? [] : [out.sound])];
  const files = await Promise.all(
    made.map(async (path) => {
      const { size, mtimeMs } = await stat(path);
      return { path: relative(folder, path).replaceAll("\\", "/"), size, mtimeMs, digest: null };
    }),
  );
  const whole: RecordedTake = {
    ...take,
    ...(isCurrent ? {} : NOT_PREPARED),
    camera: files[0]!.path,
    sound: files[2]?.path ?? null,
    away,
  };
  const joined: JoinedTake = {
    part: part.id,
    host,
    first: basename(first.camera),
    second: basename(second.camera),
    away,
    secondKey: second.key || basename(second.camera),
  };
  return { take: whole, files, joined };
}

/** The key of the one piece that `--first` names, and whose take it is. */
function chosenOf(parts: readonly ScannedPart[], first: string) {
  const wanted = first.toLowerCase();
  const matches = parts.flatMap((part) =>
    HOSTS.flatMap((host) =>
      part.takes[host].pieces
        .filter(({ key, camera }) =>
          [key, basename(camera).toLowerCase(), camera.toLowerCase()].includes(wanted),
        )
        .map(({ key }) => ({ part: part.id, host, key })),
    ),
  );
  if (matches.length === 1) return matches[0]!;
  const count = matches.length === 0 ? "no file" : `${matches.length} files`;
  throw new ScanError(
    `--first ${first}: ${count} of a recording in two files is called that` +
      (matches.length === 0 ? "" : "; give its path in the episode folder, as in pt1/<name>"),
  );
}

/**
 * The recording in an episode folder, every take in one piece. `first` is the
 * number or name of the file that the owner says came first; it is remembered.
 */
export async function recordingOf(folder: string, first?: string): Promise<Recording> {
  const files = await listEpisode(folder);
  const scanned = scan(files);
  const chosen = first === undefined ? null : chosenOf(scanned, first);
  const byPath = new Map(files.map((file) => [file.path, file]));
  const parts: RecordedPart[] = [];
  const joined: JoinedTake[] = [];
  for (const part of scanned) {
    const takes: Record<HostId, RecordedTake> = {
      josh: { ...part.takes.josh, away: [] },
      ian: { ...part.takes.ian, away: [] },
    };
    for (const host of HOSTS) {
      const { pieces, prepped } = part.takes[host];
      if (pieces.length === 0) {
        if (prepped !== null && (await isOfOldJoin(folder, host, prepped))) {
          // The two files were since replaced by one: podio's work on them is of no use.
          const prepDir = dirname(join(folder, prepped));
          await rm(join(folder, prepped));
          await rm(join(prepDir, "joined", `${host}.json`));
          takes[host] = { ...takes[host], ...NOT_PREPARED };
        }
        continue;
      }
      const isChosen = chosen?.part === part.id && chosen.host === host;
      const key = isChosen ? chosen.key : null;
      const made = await joinTake({ folder, part, host, first: key, files: byPath });
      takes[host] = made.take;
      files.push(...made.files);
      joined.push(made.joined);
    }
    parts.push({ ...part, takes });
  }
  return { parts, files, joined };
}

/** One line for each joined take, for the terminal: the order is a judgement the owner can correct. */
export function joinedLines(joined: readonly JoinedTake[]): string[] {
  return joined.map(({ part, host, first, second, away, secondKey }) => {
    const missing = away
      .map((range) => `${(lengthOf(range) / FRAME_RATE).toFixed(1)} s from ${clock(range.start)}`)
      .join(", ");
    return (
      `yarpod: ${part}: ${HOST_LABELS[host]}'s recording is in two files: "${first}" from the ` +
      `start, then "${second}" to the end` +
      `${missing === "" ? "" : `; away for ${missing}`}. ` +
      `If that is the wrong way round, start again with --first ${JSON.stringify(secondKey)}`
    );
  });
}
