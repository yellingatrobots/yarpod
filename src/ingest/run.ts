/**
 * Running other programs: always an argument array, always a deadline. A
 * program that fails or outlives its deadline is an error that says which
 * program, how it ended, and the end of what it wrote to stderr.
 */
import { spawn } from "node:child_process";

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

/**
 * Decode a file's first sound stream to mono 16-bit samples at `sampleRate`
 * and hand them on in order. Chunks are whole samples.
 */
export async function decodeSound(
  path: string,
  sampleRate: number,
  deadlineMs: number,
  onSamples: (samples: Int16Array) => void,
): Promise<void> {
  let odd: Buffer | null = null;
  const args = ["-v", "error", "-nostdin", "-i", path, "-map", "0:a:0", "-vn"];
  args.push("-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "-");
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
