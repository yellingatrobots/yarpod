/**
 * One server per episode. While a server has an episode's state open, the
 * state folder holds `server.lock`: a file created exclusively, holding the
 * server's process id and URL. A second start reads it and stops, naming the
 * URL. A lock whose process is gone is taken over.
 *
 * Taking over means removing a file another start may be removing too, so it
 * happens under a second exclusive file, `server.lock.takeover`, held for the
 * few file operations it takes.
 */
import { readFileSync, unlinkSync } from "node:fs";
import { open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";

export const LOCK_FILE = "server.lock";
const TAKEOVER_FILE = "server.lock.takeover";
/** A lock is read between its creation and its writing only by accident of timing. */
const READ_ATTEMPTS_MAX = 5;
const READ_RETRY_MS = 20;
/** Each further attempt means the lock changed hands while this start was looking at it. */
const ACQUIRE_ATTEMPTS_MAX = 3;

/** Who holds, or held, an episode. */
export interface Holder {
  readonly pid: number;
  readonly url: string;
}

export interface Lock {
  readonly path: string;
  /** The holder this lock was taken over from because its process was gone, else null. */
  readonly tookOver: Holder | null;
  /**
   * Remove the lock when it is still this one. Synchronous, so it can run as
   * the process exits; calling it again does nothing.
   */
  release(): void;
}

/** The episode is held by a server that is running, or the lock cannot be judged. */
export class LockedError extends Error {}

function errorCode(error: unknown): string | null {
  if (!(error instanceof Error) || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

/** Create `path` with `text`, or return false when something is there already. */
async function createExclusively(path: string, text: string): Promise<boolean> {
  let file;
  try {
    file = await open(path, "wx", 0o600);
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  }
  try {
    await file.writeFile(text, "utf8");
    await file.sync();
  } catch (error) {
    await file.close();
    await unlink(path);
    throw error;
  }
  await file.close();
  return true;
}

function holderOf(text: string): Holder | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  if (!("pid" in value) || !("url" in value)) return null;
  const { pid, url } = value;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid < 1) return null;
  if (typeof url !== "string" || url === "") return null;
  return { pid, url };
}

/** What the lock holds, or null when it is gone. */
async function readLock(path: string): Promise<{ text: string; holder: Holder } | null> {
  for (let attempt = 1; attempt <= READ_ATTEMPTS_MAX; attempt += 1) {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
    const holder = holderOf(text);
    if (holder !== null) return { text, holder };
    await new Promise((done) => setTimeout(done, READ_RETRY_MS));
  }
  throw new LockedError(
    `${path} does not say which server holds this episode; ` +
      "if no yarpod has it open, delete that file and start again",
  );
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === "ESRCH") return false;
    // It is there, and belongs to someone else.
    if (code === "EPERM") return true;
    throw error;
  }
}

/**
 * Replace the lock a gone process left, when it is still the one that was
 * read. False when the lock changed hands in the meantime.
 */
async function takeOver(dir: string, stale: string, text: string): Promise<boolean> {
  const path = join(dir, LOCK_FILE);
  const takeover = join(dir, TAKEOVER_FILE);
  if (!(await createExclusively(takeover, `${process.pid}\n`))) {
    throw new LockedError(
      `another yarpod is taking this episode over (${takeover}); start again. ` +
        "If none is running, delete that file",
    );
  }
  try {
    const now = await readLock(path);
    if (now === null || now.text !== stale) return false;
    await unlink(path);
    return await createExclusively(path, text);
  } finally {
    await unlink(takeover);
  }
}

/**
 * Take the lock of the state folder `dir` for this process, serving at `url`.
 * Throws a LockedError naming the other server's URL when one is running.
 */
export async function acquireLock(options: { dir: string; url: string }): Promise<Lock> {
  const { dir, url } = options;
  const path = join(dir, LOCK_FILE);
  const text = `${JSON.stringify({ pid: process.pid, url })}\n`;
  let tookOver: Holder | null = null;
  let held = false;
  for (let attempt = 1; attempt <= ACQUIRE_ATTEMPTS_MAX && !held; attempt += 1) {
    if (await createExclusively(path, text)) {
      held = true;
      break;
    }
    const found = await readLock(path);
    if (found === null) continue;
    if (isAlive(found.holder.pid)) {
      throw new LockedError(
        `this episode is already open at ${found.holder.url} (process ${found.holder.pid}); ` +
          `use that one, or stop it first. Its lock is ${path}`,
      );
    }
    if (await takeOver(dir, found.text, text)) {
      tookOver = found.holder;
      held = true;
    }
  }
  if (!held) {
    throw new LockedError(
      `${path} changed hands ${ACQUIRE_ATTEMPTS_MAX} times while it was being taken; start again`,
    );
  }

  let released = false;
  return {
    path,
    tookOver,
    release() {
      if (released) return;
      released = true;
      let now: string;
      try {
        now = readFileSync(path, "utf8");
      } catch (error) {
        if (errorCode(error) === "ENOENT") return;
        throw error;
      }
      // Someone removed this lock and another server took the episode: theirs stays.
      if (now !== text) return;
      unlinkSync(path);
    },
  };
}

/**
 * Release the lock however the process ends: a clean exit, SIGINT or SIGTERM.
 * A signal still ends the process as it would have, so the caller sees why.
 */
export function releaseOnExit(lock: Lock): void {
  process.once("exit", () => lock.release());
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      lock.release();
      process.kill(process.pid, signal);
    });
  }
}
