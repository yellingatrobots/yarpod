// Goal: a program that fails, hangs or is missing becomes an error that says so.
// Method: node itself as the other program.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { run, runStreaming } from "../../src/ingest/run.ts";

const node = process.execPath;

/** A program that starts a worker sharing its output, prints the worker's pid, and hangs with it. */
const WITH_WORKER = `
const { spawn } = require("node:child_process");
const worker = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "inherit" });
process.stdout.write(worker.pid + "\\n");
setTimeout(() => {}, 20000);
`;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

/** Wait, for two seconds at most, until the process is gone. */
async function gone(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!isRunning(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

describe("run", () => {
  it("returns what the program wrote", async () => {
    const script = 'process.stdout.write("out"); process.stderr.write("one\\ntwo\\n")';
    expect(await run(node, ["-e", script], { deadlineMs: 10_000 })).toEqual({
      stdout: "out",
      stderr: "one\ntwo",
    });
  });

  it("stops a program at its deadline and says so", async () => {
    const started = performance.now();
    await expect(
      run(node, ["-e", "setTimeout(() => {}, 60000)"], { deadlineMs: 200 }),
    ).rejects.toThrow(/passed its deadline of 0\.2 s/);
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it("reports a failing program with the end of its stderr", async () => {
    const script = 'process.stderr.write("no such file\\n"); process.exit(3)';
    await expect(run(node, ["-e", script], { deadlineMs: 10_000 })).rejects.toThrow(
      /exited with 3: no such file/,
    );
  });

  it("reports a program that is not there", async () => {
    await expect(run("yarpod-no-such-program", [], { deadlineMs: 10_000 })).rejects.toThrow(
      /yarpod-no-such-program could not be started/,
    );
  });

  it("passes on an error from the one reading the output, and stops the program", async () => {
    const script = 'process.stdout.write("x"); setTimeout(() => {}, 60000)';
    await expect(
      runStreaming(node, ["-e", script], {
        deadlineMs: 10_000,
        onStdout: () => {
          throw new Error("reader gave up");
        },
      }),
    ).rejects.toThrow(/reader gave up/);
  });

  it("stops a program's workers with it at the deadline, when it has its own group", async () => {
    let written = "";
    const started = performance.now();
    await expect(
      runStreaming(node, ["-e", WITH_WORKER], {
        deadlineMs: 500,
        ownGroup: true,
        onStdout: (chunk) => (written += chunk.toString("utf8")),
      }),
    ).rejects.toThrow(/passed its deadline of 0\.5 s/);
    // The worker held the output open: only its end lets the run end.
    expect(performance.now() - started).toBeLessThan(4000);
    const worker = Number(written.trim());
    expect(Number.isInteger(worker) && worker > 0).toBe(true);
    expect(await gone(worker)).toBe(true);
  });

  it("stops a program in its own group, and its workers, when yarpod itself is told to stop", async () => {
    // A terminal's Ctrl-C does not reach another group, so yarpod passes it on. The yarpod here
    // is a second node that runs the program through runStreaming and prints what it writes.
    const runner = `
      import { runStreaming } from ${JSON.stringify(fileURLToPath(new URL("../../src/ingest/run.ts", import.meta.url)))};
      await runStreaming(process.execPath, ["-e", ${JSON.stringify(WITH_WORKER)}], {
        deadlineMs: 20000,
        ownGroup: true,
        onStdout: (chunk) => process.stdout.write(chunk),
      });
    `;
    const yarpod = spawn(node, ["--input-type=module-typescript", "-e", runner], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const ended = new Promise<NodeJS.Signals | null>((resolve) =>
      yarpod.on("exit", (_code, signal) => resolve(signal)),
    );
    const worker = await new Promise<number>((resolve, reject) => {
      yarpod.stdout.once("data", (chunk: Buffer) => resolve(Number(chunk.toString("utf8"))));
      yarpod.on("exit", () => reject(new Error("the runner ended before its program wrote")));
    });
    expect(Number.isInteger(worker) && worker > 0).toBe(true);
    expect(isRunning(worker)).toBe(true);
    yarpod.kill("SIGTERM");
    // yarpod still ends by the signal, as it would have without the passing on.
    expect(await ended).toBe("SIGTERM");
    expect(await gone(worker)).toBe(true);
  }, 15_000);
});
