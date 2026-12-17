// Goal: one server per episode. A second start on a state folder stops and
// names the first server's URL; a lock whose process is gone is taken over
// and says so; the lock goes away on release, on a clean exit, on SIGINT and
// on SIGTERM.
// Method: the real file system; real processes for the dead holder and for
// the signals.
import { execFile, spawn } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { LOCK_FILE, LockedError, acquireLock } from "../../src/server/lock.ts";
import { tempDir } from "./helpers.ts";

const CHILD_DEADLINE_MS = 10_000;

/** The id of a process that has ended. */
function deadPid(): Promise<number> {
  return new Promise((done, fail) => {
    const child = execFile(
      process.execPath,
      ["--eval", ""],
      { timeout: CHILD_DEADLINE_MS },
      (error) => {
        if (error !== null) fail(error);
        else if (child.pid === undefined) fail(new Error("the child had no process id"));
        else done(child.pid);
      },
    );
  });
}

/** A process that takes the lock of `dir`, says so, and then does what `then` says. */
const HOLDER = `
const { acquireLock, releaseOnExit } = await import(process.argv[2]);
const lock = await acquireLock({ dir: process.argv[3], url: "http://127.0.0.1:1/" });
releaseOnExit(lock);
if (process.argv[4] === "wait") {
  setInterval(() => undefined, 1000);
  console.log("held");
}
`;

async function holder(dir: string, then: "wait" | "exit") {
  const script = join(await tempDir("holder"), "holder.mjs");
  await writeFile(script, HOLDER);
  const lockModule = pathToFileURL(resolve("src/server/lock.ts")).href;
  const child = spawn(process.execPath, [script, lockModule, dir, then], {
    stdio: ["ignore", "pipe", "inherit"],
    timeout: CHILD_DEADLINE_MS,
    killSignal: "SIGKILL",
  });
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => {
    child.once("close", (code, signal) => done({ code, signal }));
  });
  const held = new Promise<void>((done) => child.stdout.once("data", () => done()));
  return { child, ended, held };
}

describe("the episode's lock", () => {
  it("holds the process id and the URL, and is gone after release", async () => {
    const dir = await tempDir("lock");
    const lock = await acquireLock({ dir, url: "http://127.0.0.1:4930/" });
    expect(lock.path).toBe(join(dir, LOCK_FILE));
    expect(lock.tookOver).toBeNull();
    expect(JSON.parse(await readFile(lock.path, "utf8"))).toEqual({
      pid: process.pid,
      url: "http://127.0.0.1:4930/",
    });
    lock.release();
    expect(await readdir(dir)).toEqual([]);
    lock.release();
  });

  it("stops a second start with the URL of the first", async () => {
    const dir = await tempDir("lock");
    const first = await acquireLock({ dir, url: "http://127.0.0.1:4930/" });
    const second = acquireLock({ dir, url: "http://127.0.0.1:4931/" });
    await expect(second).rejects.toThrow(LockedError);
    await expect(second).rejects.toThrow(
      `this episode is already open at http://127.0.0.1:4930/ (process ${process.pid})`,
    );
    // The first still holds it, and a start after its release gets it.
    expect(JSON.parse(await readFile(first.path, "utf8")).url).toBe("http://127.0.0.1:4930/");
    first.release();
    const third = await acquireLock({ dir, url: "http://127.0.0.1:4931/" });
    expect(third.tookOver).toBeNull();
    third.release();
  });

  it("takes over the lock of a process that is gone, and says whose it was", async () => {
    const dir = await tempDir("lock");
    const gone = { pid: await deadPid(), url: "http://127.0.0.1:4930/" };
    await writeFile(join(dir, LOCK_FILE), `${JSON.stringify(gone)}\n`);
    const lock = await acquireLock({ dir, url: "http://127.0.0.1:4931/" });
    expect(lock.tookOver).toEqual(gone);
    expect(JSON.parse(await readFile(lock.path, "utf8"))).toEqual({
      pid: process.pid,
      url: "http://127.0.0.1:4931/",
    });
    expect(await readdir(dir)).toEqual([LOCK_FILE]);
    lock.release();
  });

  it("gives the lock to one of several starts that find it left behind", async () => {
    const dir = await tempDir("lock");
    const gone = { pid: await deadPid(), url: "http://127.0.0.1:4930/" };
    await writeFile(join(dir, LOCK_FILE), `${JSON.stringify(gone)}\n`);
    const starts = await Promise.allSettled(
      [1, 2, 3, 4, 5, 6].map((n) => acquireLock({ dir, url: `http://127.0.0.1:${5000 + n}/` })),
    );
    const got = starts.filter((start) => start.status === "fulfilled");
    expect(got).toHaveLength(1);
    for (const start of starts) {
      if (start.status === "rejected") expect(start.reason).toBeInstanceOf(LockedError);
    }
    const held = JSON.parse(await readFile(join(dir, LOCK_FILE), "utf8"));
    expect(held.url).toMatch(/^http:\/\/127\.0\.0\.1:500[1-6]\/$/);
    expect(await readdir(dir)).toEqual([LOCK_FILE]);
  });

  it("refuses a lock it cannot read, and leaves it", async () => {
    const dir = await tempDir("lock");
    await writeFile(join(dir, LOCK_FILE), "not a lock");
    await expect(acquireLock({ dir, url: "http://127.0.0.1:4930/" })).rejects.toThrow(
      "does not say which server holds this episode",
    );
    expect(await readFile(join(dir, LOCK_FILE), "utf8")).toBe("not a lock");
  });

  it("leaves a lock that is no longer its own", async () => {
    const dir = await tempDir("lock");
    const lock = await acquireLock({ dir, url: "http://127.0.0.1:4930/" });
    const other = `${JSON.stringify({ pid: 1, url: "http://127.0.0.1:4999/" })}\n`;
    await writeFile(lock.path, other);
    lock.release();
    expect(await readFile(lock.path, "utf8")).toBe(other);
  });

  it("is removed when the process ends by itself", async () => {
    const dir = await tempDir("lock");
    const { ended } = await holder(dir, "exit");
    expect(await ended).toEqual({ code: 0, signal: null });
    expect(await readdir(dir)).toEqual([]);
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    it(`is removed on ${signal}, and the process still dies of it`, async () => {
      const dir = await tempDir("lock");
      const { child, ended, held } = await holder(dir, "wait");
      await held;
      expect(await readdir(dir)).toEqual([LOCK_FILE]);
      child.kill(signal);
      expect(await ended).toEqual({ code: null, signal });
      expect(await readdir(dir)).toEqual([]);
    });
  }
});
