// Goal: chunk and still writers share one bounded LRU without deleting other files.
// Method: measure real encodes, age hits explicitly, then admit another file at a tight limit.
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { range } from "../../src/core/time.ts";
import type { Timeline } from "../../src/core/types.ts";
import { renderChunk, renderStill } from "../../src/render/index.ts";
import { raw } from "./fixtures.ts";

const episode = raw("/unused");
const timeline: Timeline = {
  frames: 24,
  shots: [{ out: range(0, 24), decision: null, source: { kind: "black" } }],
  sounds: [],
  markers: [],
};

async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-cache-"));
  onTestFinished(() => rm(dir, { recursive: true }));
  return dir;
}

async function chunk(dir: string, frames: number, limit?: number) {
  const request = { kind: "video", quality: "preview", range: range(0, frames) } as const;
  return (await renderChunk(episode, timeline, request, dir, limit)).path;
}

async function still(dir: string, width: number, limit?: number) {
  return (await renderStill(episode, timeline, 0, width, dir, limit)).path;
}

it.each(["chunk", "still"])("keeps a recently hit %s when writing the other kind", async (kind) => {
  const dir = await scratch();
  const measure = await scratch();
  const read = kind === "chunk" ? () => chunk(dir, 2) : () => still(dir, 320);
  const write = kind === "chunk" ? still : chunk;
  const first = kind === "chunk" ? 160 : 3;
  const next = kind === "chunk" ? 640 : 5;
  const recent = await read();
  const older = await write(dir, first);
  await utimes(recent, 10, 10);
  await utimes(older, 20, 20);
  expect(await read()).toBe(recent);
  const limit = (await stat(recent)).size + (await stat(await write(measure, next))).size;
  const added = await write(dir, next, limit);
  expect((await readdir(dir)).sort()).toEqual([basename(recent), basename(added)].sort());
});

it("evicts as many old files as needed, but never returns an evicted oversized file", async () => {
  const dir = await scratch();
  const size = (await stat(await chunk(await scratch(), 3))).size;
  await Promise.all([still(dir, 320), chunk(dir, 2), still(dir, 640)]);
  const added = await chunk(dir, 3, size);
  expect(await readdir(dir)).toEqual([basename(added)]);
  await expect(still(dir, 512, 1)).rejects.toThrow(/cache limit/);
  expect(await readdir(dir)).toEqual([basename(added)]);
});

it("clears day-old render scratch only, not current work or unrelated files", async () => {
  const dir = await scratch();
  const abandoned = join(dir, ".render-abcdef");
  const active = join(dir, ".render-123456");
  await mkdir(abandoned);
  await mkdir(active);
  await writeFile(join(abandoned, "chunk.mp4"), "unfinished");
  await writeFile(join(dir, "unrelated.mp4"), "not a cache entry");
  const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await utimes(abandoned, yesterday, yesterday);
  const added = await still(dir, 320);
  expect((await readdir(dir)).sort()).toEqual(
    [basename(active), "unrelated.mp4", basename(added)].sort(),
  );
});
