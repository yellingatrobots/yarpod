/**
 * Voice-over through podio: the microphones it lists, a recording that runs
 * until it is told to stop, the recording measured into a `Media`, and, when
 * the owner asks for it, finalized with Josh's rig.
 */
import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, link, lstat, readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { assert } from "../core/assert.ts";
import { FRAME_RATE } from "../core/time.ts";
import type { Decision, Media, Timeline } from "../core/types.ts";
import { STOP_STEP_DEADLINES_MS, type Speech } from "../core/voice.ts";
import { bleepsOfManifest } from "../ingest/index.ts";

/** A transition's line is a few seconds; at five minutes the microphone was left on. */
export const RECORDING_LIMIT_MS = 5 * 60 * 1000;
const DEVICES_DEADLINE_MS = 30_000;
/** `podio speech` measures levels and takes under a second. This is for a podio that hangs. */
const SPEECH_DEADLINE_MS = 60_000;
/** What Stop does has its deadlines in core: the browser waits for their sum. */
const { close: STOP_DEADLINE_MS, measure: PROBE_DEADLINE_MS } = STOP_STEP_DEADLINES_MS;
/**
 * Finalize transcribes: measured at 8 s for 14 s of speech, so three minutes
 * for the longest recording there is. This is for a podio that hangs.
 */
const FINALIZE_DEADLINE_MS = 20 * 60 * 1000;
/**
 * What is said when the podio on PATH is older than its `speech` command. The
 * owner's podio comes from the flake in `~/etc`; the running server finds the
 * new one on PATH by itself.
 */
export const NO_SPEECH_COMMAND =
  "this podio cannot find speech, because it has no `speech` command. Update podio " +
  "(in ~/etc: `nix flake update podio`, then rebuild), then press Trim to speech";
/** What the recording is named for a second prep: `NAME_final_1.wav` beside `NAME.wav`, then `_2`. */
const FINALIZE_SUFFIX = "_final";
/** A recording is finalized once, or a few times when podio fails; this many is a fault. */
export const FINALIZE_RUNS_MAX = 1000;
/** The folder, beside the recording, that podio leaves a finalize's manifest in. */
export const FINALIZE_KEEP_DIR = "kept";

/** `--keep-temp`'s folder for a recording: one for all its finalize runs. */
export function finalizeKeepDirOf(raw: string): string {
  return join(dirname(raw), FINALIZE_KEEP_DIR);
}
const STDERR_TAIL_CHARS = 2000;

export interface Device {
  /**
   * podio's number for it. It shifts when a device comes or goes, so it is
   * never what a recording is asked for with: the name is.
   */
  readonly id: string;
  readonly name: string;
}

/** A recording under way. */
export interface Recording {
  /** Settles when podio has ended: null when it ended well, else what went wrong. Never rejects. */
  readonly ended: Promise<Error | null>;
  /** Tell podio to finish. Resolves when it ended well and the file is there. */
  stop(): Promise<void>;
}

export interface Voice {
  devices(): Promise<Device[]>;
  /**
   * Start recording to `out`, which does not exist yet, from the device of
   * that name, or from the system's own when there is none.
   */
  record(out: string, device: string | undefined): Recording;
  measure(path: string): Promise<Media>;
  /**
   * Finish a recording as the microphone gave it: the whole of podio's prep,
   * bleeps and all, under a second name beside it that no earlier run used.
   * Nothing is removed or written over. Resolves to podio's file and the
   * number of stretches it bleeped.
   */
  finalize(raw: string): Promise<Finalized>;
  /**
   * Where the speech of a sound file starts and ends, or null when podio
   * finds none. The file is read and not changed. A podio that has no
   * `speech` command is an error that says so and how to update it.
   */
  speech(wav: string): Promise<Speech | null>;
  /** The longest a recording runs before the server stops it. */
  readonly limitMs: number;
}

export interface Finalized {
  readonly file: string;
  readonly bleeps: number;
}

/** The devices in what `podio devices` prints: a default's mark, a number, two spaces, the name. */
export function devicesOf(stdout: string): Device[] {
  const devices: Device[] = [];
  for (const line of stdout.split("\n")) {
    const match = /^[* ] *(\d+) {2}(\S.*)$/.exec(line);
    if (match !== null) devices.push({ id: match[1]!, name: match[2]!.trim() });
  }
  return devices;
}

/** Where `podio prep NAME.wav` writes (`podio prep --help`): `NAME_prepped.wav` beside it. */
export function preppedPathOf(wav: string): string {
  return join(dirname(wav), `${basename(wav, extname(wav))}_prepped.wav`);
}

/**
 * The file the microphone gave, for a voice-over's `recorded`: that file
 * itself, or null when it is no WAV. Until 2026-12-27 Stop cleaned and
 * levelled a recording and placed `NAME_prepped.wav`; for one of those it is
 * `NAME.wav` beside it.
 */
export function rawPathOf(recorded: string): string | null {
  const name = basename(recorded);
  if (!/^.+\.wav$/.test(name)) return null;
  const match = /^(.+)_prepped\.wav$/.exec(name);
  return match === null ? recorded : join(dirname(recorded), `${match[1]!}.wav`);
}

/** The name of a new recording's file: never one that `rawPathOf` reads as podio's. */
export function recordingNameOf(stem: string): string {
  return stem.endsWith("_prepped") ? `${stem}_take.wav` : `${stem}.wav`;
}

/**
 * The files of a recording's second prep, by the names podio gives them
 * (`podio prep --help`). Each run of Finalize has a number, counted from 1,
 * and so names of its own: no run writes over what another made.
 */
export function finalizePathsOf(
  raw: string,
  run: number,
): {
  /** The recording under its second name. */
  readonly second: string;
  /** What podio makes of it. */
  readonly file: string;
  /** `--keep-temp`'s folder. */
  readonly keep: string;
  /** What podio keeps there for this name. */
  readonly kept: string;
  readonly manifest: string;
} {
  assert(Number.isInteger(run), `a finalize run's number is not whole: ${run}`);
  assert(run >= 1, `a finalize run's number is under 1: ${run}`);
  const name = `${basename(raw, extname(raw))}${FINALIZE_SUFFIX}_${run}`;
  const second = join(dirname(raw), `${name}.wav`);
  const keep = finalizeKeepDirOf(raw);
  const kept = join(keep, name);
  return {
    second,
    file: preppedPathOf(second),
    keep,
    kept,
    manifest: join(kept, `${name}_manifest.json`),
  };
}

/**
 * The decisions whose voice-over plays in the show and is not finalized, each
 * as the owner knows it. The ones that play are the timeline's sounds of
 * role `voiceOver`: a voice-over in a segment with no video is not among them.
 */
export function notFinalized(timeline: Timeline, decisions: readonly Decision[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const sound of timeline.sounds) {
    if (sound.role !== "voiceOver") continue;
    const id = sound.decision;
    assert(id !== null, "a voice-over's sound names no decision");
    if (seen.has(id)) continue;
    seen.add(id);
    const decision = decisions.find((candidate) => candidate.id === id);
    assert(decision !== undefined, `a voice-over's sound names ${id}, which is no decision`);
    assert(
      decision.kind === "segment" || decision.kind === "closing",
      `a voice-over's sound names ${id}, which has no slot`,
    );
    const voiceOver = decision.slot.voiceOver;
    assert(voiceOver !== null, `a voice-over plays for ${id}, which has none`);
    if (voiceOver.finalized !== null) continue;
    if (decision.kind === "closing") names.push("the closing");
    else if (decision.title.trim() === "") names.push(`the segment with id ${JSON.stringify(id)}`);
    else names.push(`the segment ${JSON.stringify(decision.title)}`);
  }
  return names;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The `Media` that `ffprobe -of json -show_streams` output describes, for a
 * file with sound and no picture: its length in frames, rounded down.
 */
export function soundOfProbe(path: string, probed: unknown): Media {
  if (!isRecord(probed) || !Array.isArray(probed.streams)) {
    throw new Error(`${path}: ffprobe reported no streams`);
  }
  const streams = probed.streams.filter(isRecord);
  if (streams.some((stream) => stream.codec_type === "video")) {
    throw new Error(`${path}: a voice-over has no picture, and this has one`);
  }
  const sound = streams.find((stream) => stream.codec_type === "audio");
  if (sound === undefined) throw new Error(`${path}: it has no sound`);
  const ticks = sound.duration_ts;
  const base = typeof sound.time_base === "string" ? /^(\d+)\/(\d+)$/.exec(sound.time_base) : null;
  if (typeof ticks !== "number" || !Number.isInteger(ticks) || ticks < 0 || base === null) {
    throw new Error(`${path}: its sound has no length`);
  }
  const numerator = Number(base[1]);
  const denominator = Number(base[2]);
  if (denominator === 0) throw new Error(`${path}: its sound has no length`);
  const frames = Math.floor((ticks * numerator * FRAME_RATE) / denominator);
  if (frames < 1) throw new Error(`${path}: the recording is shorter than one frame`);
  return { path, frames, width: 0, height: 0, hasVideo: false, hasAudio: true };
}

/** What `podio speech` prints (`podio speech --help`): the speech in seconds, or null for none. */
export function speechOf(stdout: string, where: string): Speech | null {
  let printed: unknown;
  try {
    printed = JSON.parse(stdout);
  } catch {
    throw new Error(`${where}: podio speech did not print JSON`);
  }
  if (!isRecord(printed) || printed.version !== 1) {
    throw new Error(`${where}: podio speech did not print a version 1 answer`);
  }
  const { speech } = printed;
  if (speech === null) return null;
  if (!isRecord(speech)) throw new Error(`${where}: podio speech printed no speech`);
  const { start, end } = speech;
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start
  ) {
    throw new Error(`${where}: podio speech printed a start and an end that are not a stretch`);
  }
  return { start, end };
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

/** Whether anything has this name, a link that leads nowhere too. */
async function nameTaken(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  }
}

/** Give the recording a second name that nothing has yet. False when something has it. */
async function secondNameMade(raw: string, second: string): Promise<boolean> {
  try {
    await link(raw, second);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    // Not every file system links; the copy below says why neither could be made.
  }
  try {
    await copyFile(raw, second, constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  }
}

/**
 * The names of a new run of Finalize, with the second name made. No file is
 * removed or written over to get them: a decision may name what an earlier
 * run made, and what a failed run left stays under that run's names.
 */
async function finalizeNamesTaken(raw: string): Promise<ReturnType<typeof finalizePathsOf>> {
  for (let run = 1; run <= FINALIZE_RUNS_MAX; run += 1) {
    const paths = finalizePathsOf(raw, run);
    if ((await nameTaken(paths.file)) || (await nameTaken(paths.kept))) continue;
    if (await secondNameMade(raw, paths.second)) return paths;
  }
  throw new Error(
    `${raw} has the files of ${FINALIZE_RUNS_MAX} finalize runs beside it; move them away and finalize again`,
  );
}

/** A program that did not end well: its exit code, when it had one, and what it wrote to stderr. */
class ProgramError extends Error {
  readonly code: unknown;
  readonly stderr: string;
  constructor(message: string, code: unknown, stderr: string) {
    super(message);
    this.code = code;
    this.stderr = stderr;
  }
}

/** Run a program to its end and return what it printed, or a ProgramError that says how it failed. */
function run(what: string, program: string, args: readonly string[], deadlineMs: number) {
  return new Promise<string>((resolve, reject) => {
    execFile(
      program,
      [...args],
      { timeout: deadlineMs, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        const how = error.killed
          ? `passed its deadline of ${deadlineMs / 1000} s`
          : `failed (${error.code ?? error.signal ?? error.message})`;
        const tail = stderr.trim().slice(-STDERR_TAIL_CHARS);
        const message = `${what} ${how}${tail === "" ? "" : `: ${tail}`}`;
        reject(new ProgramError(message, error.code, stderr));
      },
    );
  });
}

export interface VoiceOptions {
  /** The program and its first arguments, for a stand-in. */
  readonly command?: readonly string[];
  readonly limitMs?: number;
  readonly stopDeadlineMs?: number;
}

export function openVoice(options: VoiceOptions = {}): Voice {
  const [program, ...before] = options.command ?? ["podio"];
  if (program === undefined) throw new Error("assertion failed: the podio command is empty");
  const stopDeadlineMs = options.stopDeadlineMs ?? STOP_DEADLINE_MS;

  return {
    limitMs: options.limitMs ?? RECORDING_LIMIT_MS,

    async devices() {
      return devicesOf(
        await run("podio devices", program, [...before, "devices"], DEVICES_DEADLINE_MS),
      );
    },

    record(out, device) {
      const args = [
        ...before,
        "bumper",
        out,
        ...(device === undefined ? [] : ["--device", device]),
      ];
      const child = spawn(program, args, { stdio: ["pipe", "ignore", "pipe"] });
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (text: string) => {
        stderr = (stderr + text).slice(-STDERR_TAIL_CHARS);
      });
      /** Why the server killed it, when it did. */
      let killed: string | null = null;
      const ended = new Promise<Error | null>((resolve) => {
        child.once("error", (error) => {
          resolve(new Error(`podio bumper could not be started: ${error.message}`));
        });
        child.once("close", (code, signal) => {
          if (killed !== null) resolve(new Error(killed));
          else if (code === 0) resolve(null);
          else {
            const tail = stderr.trim();
            resolve(
              new Error(`podio bumper failed (${code ?? signal})${tail === "" ? "" : `: ${tail}`}`),
            );
          }
        });
      });
      // Writing to a podio that has ended fails here; `ended` says why it ended.
      child.stdin.on("error", () => undefined);

      let stopping: Promise<void> | null = null;
      return {
        ended,
        stop() {
          stopping ??= (async () => {
            const timer = setTimeout(() => {
              killed = `podio bumper did not stop within ${stopDeadlineMs / 1000} s of being told to`;
              child.kill("SIGKILL");
            }, stopDeadlineMs);
            if (child.stdin.writable) child.stdin.write("q\n");
            const error = await ended;
            clearTimeout(timer);
            if (error !== null) throw error;
            try {
              await stat(out);
            } catch {
              throw new Error(`podio bumper ended well but wrote no ${out}`);
            }
          })();
          return stopping;
        },
      };
    },

    async finalize(raw) {
      const paths = await finalizeNamesTaken(raw);
      await run(
        "podio prep",
        program,
        [...before, "prep", paths.second, "--rig", "josh", "--keep-temp", paths.keep],
        FINALIZE_DEADLINE_MS,
      );
      try {
        await stat(paths.file);
      } catch {
        throw new Error(`podio prep ended well but wrote no ${paths.file}`);
      }
      let manifest: unknown;
      try {
        manifest = JSON.parse(await readFile(paths.manifest, "utf8"));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `podio prep wrote ${paths.file}, but its manifest ${paths.manifest} cannot be read: ${message}`,
          { cause: error },
        );
      }
      // No delay: the manifest's clock is the recording's own.
      return { file: paths.file, bleeps: bleepsOfManifest(manifest, 0, paths.manifest).length };
    },

    async speech(wav) {
      let stdout: string;
      try {
        stdout = await run("podio speech", program, [...before, "speech", wav], SPEECH_DEADLINE_MS);
      } catch (error) {
        // argparse's words, and its exit code, for a command it does not have.
        const unknown =
          error instanceof ProgramError &&
          error.code === 2 &&
          error.stderr.includes("invalid choice: 'speech'");
        if (unknown) throw new Error(NO_SPEECH_COMMAND, { cause: error });
        throw error;
      }
      return speechOf(stdout, wav);
    },

    async measure(path) {
      const stdout = await run(
        `ffprobe ${path}`,
        "ffprobe",
        ["-v", "error", "-show_streams", "-of", "json", path],
        PROBE_DEADLINE_MS,
      );
      return soundOfProbe(path, JSON.parse(stdout));
    },
  };
}
