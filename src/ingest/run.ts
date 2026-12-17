/**
 * Running other programs: always an argument array, always a deadline. A
 * program that fails or outlives its deadline is an error that says which
 * program, how it ended, and the end of what it wrote to stderr.
 */
import { spawn } from "node:child_process";
import { assert } from "../core/assert.ts";
import { FRAME_RATE, type Frame } from "../core/time.ts";

export interface StreamOptions {
  readonly deadlineMs: number;
  readonly cwd?: string;
  /** Raw standard output, as it arrives. */
  readonly onStdout?: (chunk: Buffer) => void;
  /** Each complete line of standard error. */
  readonly onStderrLine?: (line: string) => void;
  /**
   * Start the program in a process group of its own, and stop the whole
   * group: for a program that starts workers (podio), which would otherwise
   * outlive it and hold its output open past the deadline.
   */
  readonly ownGroup?: boolean;
}

// A group of its own is outside the terminal's, so Ctrl-C no longer reaches
// it, and a group nobody stops would go on for as long as its deadline: up to
// an hour of podio. While such a group runs, the signals that end yarpod stop
// it first.

/** The groups running now, by their leader's pid. */
const groups = new Set<number>();

const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Stop every process of a group. A group that has already ended is not an error. */
function stopGroup(leader: number): void {
  try {
    process.kill(-leader, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

function onEndingSignal(signal: NodeJS.Signals): void {
  for (const leader of groups) stopGroup(leader);
  for (const each of ENDING_SIGNALS) process.off(each, onEndingSignal);
  // Listening took away the signal's own effect, the end of yarpod; with no
  // other listener to decide otherwise, it is sent again to have it.
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

function groupStarted(leader: number): void {
  if (groups.size === 0) for (const each of ENDING_SIGNALS) process.on(each, onEndingSignal);
  groups.add(leader);
}

function groupEnded(leader: number): void {
  groups.delete(leader);
  if (groups.size === 0) for (const each of ENDING_SIGNALS) process.off(each, onEndingSignal);
}

/** How much of stderr an error message quotes. */
const STDERR_TAIL_CHARS = 2000;

/** Run a program to its end, handing its output on as it arrives. */
export function runStreaming(
  program: string,
  args: readonly string[],
  options: StreamOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      // The child leads a new group, whose id is its pid.
      detached: options.ownGroup === true,
    });
    // Undefined when the program could not be started; "error" reports that.
    const leader = options.ownGroup === true ? child.pid : undefined;
    if (leader !== undefined) groupStarted(leader);
    let stderrTail = "";
    let stderrLine = "";
    let failure: Error | null = null;
    let pastDeadline = false;
    // Only before "close": until then the group's id cannot have passed to another program.
    const stop = (): void => {
      if (leader === undefined) {
        child.kill("SIGKILL");
        return;
      }
      try {
        stopGroup(leader);
      } catch (error) {
        // The group could not be stopped: say so, and stop at least the program.
        failure ??= error instanceof Error ? error : new Error(String(error));
        child.kill("SIGKILL");
      }
    };
    const timer = setTimeout(() => {
      pastDeadline = true;
      stop();
    }, options.deadlineMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (failure !== null) return;
      try {
        options.onStdout?.(chunk);
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
        stop();
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (text: string) => {
      stderrTail = (stderrTail + text).slice(-STDERR_TAIL_CHARS);
      const lines = (stderrLine + text).split(/\r?\n|\r/);
      stderrLine = lines.pop() ?? "";
      for (const line of lines) options.onStderrLine?.(line);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      if (leader !== undefined) groupEnded(leader);
      reject(new Error(`${program} could not be started: ${error.message}`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (leader !== undefined) groupEnded(leader);
      if (stderrLine !== "") options.onStderrLine?.(stderrLine);
      if (failure !== null) return reject(failure);
      if (pastDeadline) {
        return reject(
          new Error(`${program} passed its deadline of ${options.deadlineMs / 1000} s`),
        );
      }
      if (code !== 0) {
        const how = code === null ? `was killed by ${signal}` : `exited with ${code}`;
        return reject(new Error(`${program} ${how}: ${stderrTail.trim()}`));
      }
      resolve();
    });
  });
}

/** Run a program to its end and return what it wrote. For output that fits in memory. */
export async function run(
  program: string,
  args: readonly string[],
  options: { readonly deadlineMs: number; readonly cwd?: string },
): Promise<{ stdout: string; stderr: string }> {
  const stdout: Buffer[] = [];
  const stderr: string[] = [];
  await runStreaming(program, args, {
    ...options,
    onStdout: (chunk) => stdout.push(chunk),
    onStderrLine: (line) => stderr.push(line),
  });
  return { stdout: Buffer.concat(stdout).toString("utf8"), stderr: stderr.join("\n") };
}

/** A stretch of a file, in frames from its start. */
export interface Stretch {
  readonly start: Frame;
  readonly frames: Frame;
}

/**
 * How far before a stretch ffmpeg is asked to seek. Its seek is not exact for
 * sound in packets: it can start at the packet after the time asked for, up
 * to 1024 samples late for AAC, and says nothing. Two frames is nearly four
 * such packets; the stretch itself is then cut by sample, which is exact.
 */
const SEEK_BACK_FRAMES: Frame = 2;

/** A number of frames as ffmpeg takes a time: seconds, to the microsecond. */
function secondsOf(frames: Frame): string {
  return (frames / FRAME_RATE).toFixed(6);
}

/**
 * Decode a file's first sound stream to mono 16-bit samples at `sampleRate`
 * and hand them on in order. Chunks are whole samples.
 *
 * The samples are on the clock the renderer plays the file by: the first is
 * at the earliest time any stream of the file starts, which is frame 0 of
 * its picture, and where the sound starts later than that there is silence
 * before it. `first_pts=0` is what the renderer's own graph asks for.
 *
 * With `stretch`, only that much of the file is read and decoded; where the
 * sound ends inside it, there are fewer samples. The first sample is the one
 * a decode of the whole file has at that frame. The few samples at each end
 * differ in value from that decode's, because the resampler has nothing
 * before or after them, and lossy sound (AAC) differs slightly throughout:
 * its decoder does not come out of a seek in the state it reaches by
 * decoding.
 */
export async function decodeSound(
  path: string,
  sampleRate: number,
  deadlineMs: number,
  onSamples: (samples: Int16Array) => void,
  stretch?: Stretch,
): Promise<void> {
  const samplesPerFrame = sampleRate / FRAME_RATE;
  assert(Number.isInteger(samplesPerFrame), `${sampleRate} Hz is not whole samples a frame`);
  let odd: Buffer | null = null;
  const args = ["-v", "error", "-nostdin"];
  const filters = [`aresample=${sampleRate}:async=1:first_pts=0`];
  if (stretch !== undefined) {
    // From the start there is nothing to seek past, and asked to seek to 0
    // ffmpeg leaves out the first packet of AAC sound.
    const seek = Math.max(0, stretch.start - SEEK_BACK_FRAMES);
    if (seek > 0) args.push("-ss", secondsOf(seek));
    // After a seek, time 0 is the place sought, and the silence put before a
    // packet that starts late lies before the stretch.
    const start = (stretch.start - seek) * samplesPerFrame;
    const end = start + stretch.frames * samplesPerFrame;
    filters.push(`atrim=start_sample=${start}:end_sample=${end}`);
  }
  args.push("-i", path, "-map", "0:a:0", "-vn", "-af", filters.join(","));
  args.push("-ac", "1", "-f", "s16le", "-");
  await runStreaming("ffmpeg", args, {
    deadlineMs,
    onStdout: (chunk) => {
      const bytes = odd === null ? chunk : Buffer.concat([odd, chunk]);
      const whole = bytes.length - (bytes.length % 2);
      odd = whole < bytes.length ? bytes.subarray(whole) : null;
      // Copied: a Buffer's memory is not always aligned for 16-bit access.
      const samples = new Int16Array(whole / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2);
      onSamples(samples);
    },
  });
}
