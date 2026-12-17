import { lstat, lutimes, mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import { cacheKey, type Plan } from "./plan.ts";

const defaultLimitBytes = 20_000_000_000;
const scratchAgeMs = 24 * 60 * 60 * 1000;
const entryName = /^[a-f0-9]{64}\.(mp4|jpg)$/;
const pending = new Map<string, Promise<number>>();
const updates = new Map<string, Promise<unknown>>();

type Render = (temp: string) => Promise<void>;

// Order hits and admissions per directory, never the encodes themselves.
async function update<T>(dir: string, operation: () => Promise<T>): Promise<T> {
  const previous = updates.get(dir) ?? Promise.resolve();
  const next = previous.then(operation, operation);
  updates.set(dir, next);
  try {
    return await next;
  } finally {
    if (updates.get(dir) === next) updates.delete(dir);
  }
}

function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

// Filesystems with noatime or relatime do not record every read.
async function touch(path: string) {
  const now = new Date();
  await lutimes(path, now, now);
}

async function hit(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path);
    if (!entry.isFile() || !entry.size) throw new Error(`invalid render cache entry: ${path}`);
    await touch(path);
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}

interface Entry {
  path: string;
  size: number;
  mtimeMs: number;
}

async function inspect(dir: string, name: string, cutoff: number): Promise<Entry | null> {
  const path = join(dir, name);
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    // Another encoder can finish and remove its scratch during the scan.
    if (missing(error)) return null;
    throw error;
  }
  if (name.startsWith(".render-")) {
    if (info.isDirectory() && info.mtimeMs < cutoff) {
      await rm(path, { recursive: true, force: true });
    }
    return null;
  }
  return info.isFile() ? { path, size: info.size, mtimeMs: info.mtimeMs } : null;
}

async function makeRoom(dir: string, availableBytes: number) {
  const cutoff = Date.now() - scratchAgeMs;
  const names = (await readdir(dir)).filter(
    (name) => entryName.test(name) || name.startsWith(".render-"),
  );
  const entries: Entry[] = [];
  // Avoid queuing one filesystem operation per cached frame all at once.
  const batch = 64;
  for (let i = 0; i < names.length; i += batch) {
    const inspected = await Promise.all(
      names.slice(i, i + batch).map((name) => inspect(dir, name, cutoff)),
    );
    for (const entry of inspected) {
      if (!entry) continue;
      availableBytes -= entry.size;
      entries.push(entry);
    }
  }
  if (availableBytes >= 0) return;
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const entry of entries) {
    await rm(entry.path, { force: true });
    availableBytes += entry.size;
    if (availableBytes >= 0) break;
  }
  assert(availableBytes >= 0, "cache eviction did not free the requested space");
}

async function renderMissing(
  path: string,
  dir: string,
  limitBytes: number,
  render: Render,
): Promise<number> {
  if (await update(dir, () => hit(path))) return 0;
  await mkdir(dir, { recursive: true });
  const scratch = await mkdtemp(join(dir, ".render-"));
  try {
    const temp = join(scratch, basename(path));
    const start = performance.now();
    await render(temp);
    const { size } = await stat(temp);
    if (size > limitBytes) {
      throw new Error(`render of ${size} bytes exceeds cache limit of ${limitBytes}`);
    }
    await update(dir, async () => {
      await makeRoom(dir, limitBytes - size);
      await touch(temp);
      await rename(temp, path);
    });
    return Math.max(1, Math.round(performance.now() - start));
  } finally {
    await rm(scratch, { recursive: true });
  }
}

export async function cached(
  plan: Plan,
  cacheDir: string,
  limitBytes = defaultLimitBytes,
  render: Render,
): Promise<{ path: string; renderMs: number }> {
  assert(Number.isSafeInteger(limitBytes), `invalid cache limit: ${limitBytes}`);
  assert(limitBytes > 0, `invalid cache limit: ${limitBytes}`);
  const stamps = await Promise.all(
    plan.paths.map(async (path) => [path, await stat(path, { bigint: true })] as const),
  );
  const key = cacheKey(plan, new Map(stamps));
  const dir = resolve(cacheDir);
  const path = join(dir, `${key}.${plan.extension}`);
  const active = pending.get(path);
  if (active) {
    await active;
    return { path, renderMs: 0 };
  }
  const work = renderMissing(path, dir, limitBytes, render);
  pending.set(path, work);
  try {
    return { path, renderMs: await work };
  } finally {
    pending.delete(path);
  }
}
