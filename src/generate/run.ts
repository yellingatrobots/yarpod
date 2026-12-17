/**
 * Running another program for generation: an argument array and a deadline.
 * Unlike a plain "succeed or throw", the exit code is handed back, because a
 * model's command line can exit non-zero and still have said something the
 * owner needs to read.
 */
import { spawn } from "node:child_process";

export interface Ended {
  readonly code: number | null;
  readonly stdout: string;
  /** The end of standard error. */
  readonly stderr: string;
}

const STDERR_TAIL_CHARS = 2000;

/** Run a program to its end. One that cannot start or passes its deadline is an error. */
export function runProgram(
  program: string,
  args: readonly string[],
  options: {
    readonly deadlineMs: number;
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
  },
): Promise<Ended> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    let stderr = "";
    let pastDeadline = false;
    const timer = setTimeout(() => {
      pastDeadline = true;
      child.kill("SIGKILL");
    }, options.deadlineMs);
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (text: string) => {
      stderr = (stderr + text).slice(-STDERR_TAIL_CHARS);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`${program} could not be started: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (pastDeadline) {
        reject(new Error(`${program} passed its deadline of ${options.deadlineMs / 1000} s`));
        return;
      }
      resolve({ code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: stderr.trim() });
    });
  });
}
