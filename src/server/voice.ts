/**
 * Voice-over through podio: the microphones it lists, a recording that runs
 * until it is told to stop, the recording prepared with Josh's rig, and the
 * prepared file measured into a `Media`.
 */
import { execFile, spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { FRAME_RATE } from "../core/time.ts";
import type { Media } from "../core/types.ts";

/** A transition's line is a few seconds; at five minutes the microphone was left on. */
export const RECORDING_LIMIT_MS = 5 * 60 * 1000;
/** After `q`, ffmpeg closes the file at once; this long means it is stuck. */
const STOP_DEADLINE_MS = 15_000;
const DEVICES_DEADLINE_MS = 30_000;
/** Cleaning and levelling five minutes of sound takes seconds; no words are transcribed. */
const PREP_DEADLINE_MS = 10 * 60 * 1000;
const PROBE_DEADLINE_MS = 30_000;
const STDERR_TAIL_CHARS = 2000;

export interface Device {
  /** The number `podio bumper --device` takes. It shifts when a device connects. */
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
  /** Start recording to `out`, which does not exist yet. */
  record(out: string, device: string | undefined): Recording;
  /** Prepare a recording; resolves to the prepared file beside it. */
  prepare(wav: string): Promise<string>;
  measure(path: string): Promise<Media>;
  /** The longest a recording runs before the server stops it. */
  readonly limitMs: number;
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

/** Run a program to its end and return what it printed, or an Error that says how it failed. */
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
        reject(new Error(`${what} ${how}${tail === "" ? "" : `: ${tail}`}`));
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

    async prepare(wav) {
      const prepped = preppedPathOf(wav);
      await run(
        "podio prep",
        program,
        [...before, "prep", wav, "--rig", "josh", "--no-bleep"],
        PREP_DEADLINE_MS,
      );
      try {
        await stat(prepped);
      } catch {
        throw new Error(`podio prep ended well but wrote no ${prepped}`);
      }
      return prepped;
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
