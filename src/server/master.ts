/** `podio master`: the final `.mov` to the file that is published. */
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { dirname, extname, basename, join } from "node:path";

/** An hour of show masters in a few minutes; half an hour means it hangs. */
export const MASTER_DEADLINE_MS = 30 * 60 * 1000;
const STDERR_TAIL_CHARS = 2000;

/** Where `podio master FILE` writes by default (`podio master --help`): `FILE_mastered.mp4`. */
export function masteredPathOf(mov: string): string {
  const stem = basename(mov, extname(mov));
  return join(dirname(mov), `${stem}_mastered.mp4`);
}

/** The arguments after the program's name. The output is named, not left to the default. */
export function masterArguments(mov: string): string[] {
  return ["master", mov, "--out", masteredPathOf(mov)];
}

/** Master `mov` and return the mastered file's path. */
export function master(
  mov: string,
  options: { readonly command?: readonly string[]; readonly deadlineMs?: number } = {},
): Promise<string> {
  const [program, ...before] = options.command ?? ["podio"];
  if (program === undefined) throw new Error("assertion failed: the master command is empty");
  const deadlineMs = options.deadlineMs ?? MASTER_DEADLINE_MS;
  const out = masteredPathOf(mov);
  return new Promise((resolve, reject) => {
    execFile(
      program,
      [...before, ...masterArguments(mov)],
      { timeout: deadlineMs, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (error !== null) {
          const how = error.killed
            ? `passed its deadline of ${deadlineMs / 1000} s`
            : `failed (${error.code ?? error.signal ?? error.message})`;
          const tail = stderr.trim().slice(-STDERR_TAIL_CHARS);
          reject(new Error(`podio master ${how}${tail === "" ? "" : `: ${tail}`}`));
          return;
        }
        stat(out).then(
          () => resolve(out),
          () => reject(new Error(`podio master ended well but wrote no ${out}`)),
        );
      },
    );
  });
}
