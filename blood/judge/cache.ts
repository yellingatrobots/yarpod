import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { Timeline } from "../../src/core/types.ts";
import { renderChunk, renderStill } from "../../src/render/index.ts";
import { raw } from "../../test/render/fixtures.ts";
import { scratch } from "./media.ts";
import { invoke, invokeAsync, random } from "./run.ts";

const episode = raw("/unused");
const timeline: Timeline = {
  frames: 24,
  shots: [{ out: { start: 0, end: 24 }, decision: null, source: { kind: "black" } }],
  sounds: [],
  markers: [],
};
const dir = scratch();
const old = join(dir, "ts");
const port = join(dir, "blood");
const pick = random(774);
const names = (dir: string) => readdirSync(dir).sort();
const chunk = (end: number) =>
  ({ kind: "video", quality: "preview", range: { start: 0, end } }) as const;
type Cached = { path: string; renderMs: number };
let count = 0;
async function check(kind: "chunk" | "still", n: number, limitBytes?: number) {
  const request = chunk(n);
  const q = {
    episode,
    timeline,
    cacheDir: port,
    limitBytes,
    ...(kind === "chunk"
      ? { op: "renderChunk", request }
      : { op: "renderStill", out: 0, width: n }),
  };
  let expected;
  try {
    expected =
      kind === "chunk"
        ? await renderChunk(episode, timeline, request, old, limitBytes)
        : await renderStill(episode, timeline, 0, n, old, limitBytes);
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    let actual;
    try {
      invoke(q);
    } catch (error) {
      if (error instanceof Error) actual = error.message;
    }
    strictEqual(actual, `Error: ${e.message.replaceAll(old, port)}`);
    count++;
    return;
  }
  const result = invoke<Cached>(q);
  strictEqual(result.path, join(port, basename(expected.path)));
  if ("renderMs" in expected) strictEqual(result.renderMs === 0, expected.renderMs === 0);
  else deepStrictEqual(Object.keys(result), ["path"]);
  ok(readFileSync(result.path).equals(readFileSync(expected.path)));
  deepStrictEqual(names(port), names(old));
  count++;
  return result.path;
}
const concurrent = (q: object) => invokeAsync<Cached>(q, 30000);
try {
  for (const cache of [old, port]) {
    mkdirSync(cache);
    const abandoned = join(cache, ".render-old");
    mkdirSync(abandoned);
    mkdirSync(join(cache, ".render-active"));
    writeFileSync(join(abandoned, "unfinished.mp4"), "x");
    utimesSync(abandoned, 1, 1);
    writeFileSync(join(cache, "unrelated.mp4"), "unrelated");
  }
  const first = (await check("chunk", 2))!;
  const second = (await check("still", 160))!;
  for (const cache of [old, port]) {
    utimesSync(join(cache, basename(first)), 10, 10);
    utimesSync(join(cache, basename(second)), 20, 20);
  }
  await check("chunk", 2);
  const reference = await renderStill(episode, timeline, 0, 320, join(dir, "measure"));
  const limit = statSync(first).size + statSync(reference.path).size;
  await check("still", 320, limit);
  ok(names(port).includes(basename(first)) && !names(port).includes(basename(second)));
  for (const n of [0, -5, 1, Number.MAX_SAFE_INTEGER + 1]) await check("still", 512, n);
  for (let i = 0; i < 20; i++) {
    const n = 1 + pick(4);
    if (pick(2)) await check("chunk", n);
    else await check("still", n * 96);
  }
  for (const cache of [old, port]) writeFileSync(join(cache, basename(first)), "");
  await check("chunk", 2);
  const q = {
    op: "renderChunk",
    episode,
    timeline,
    cacheDir: join(dir, "concurrent"),
    request: chunk(23),
  };
  const results = await Promise.all([concurrent(q), concurrent(q), concurrent(q)]);
  strictEqual(new Set(results.map((r) => r.path)).size, 1);
  strictEqual(results.filter((r) => r.renderMs > 0).length, 1);
  deepStrictEqual(names(q.cacheDir), [basename(results[0]!.path)]);
  const path = join(dir, "marker.mov");
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=mono:d=6",
      "-c:a",
      "pcm_s16le",
      path,
    ],
    { timeout: 30000 },
  );
  const media = { path, width: 0, height: 0, hasVideo: false, hasAudio: true, frames: 500 };
  for (const start of [25, 144, 180]) {
    const range = { start: 0, end: 120 };
    const request = { kind: "audio", quality: "preview", range } as const;
    const t: Timeline = {
      frames: 120,
      shots: [],
      markers: [],
      sounds: [0, start].map((at) => ({
        out: range,
        source: { kind: "file", media, start: at },
        role: "voiceOver",
        decision: null,
        gainDb: 0,
      })),
    };
    const cacheDir = join(dir, "short");
    let expected, actual;
    try {
      await renderChunk(episode, t, request, cacheDir);
    } catch (e) {
      if (e instanceof Error) expected = e.message;
    }
    strictEqual(expected, `short sound: ${path} [${start}, ${start + 120})`);
    try {
      invoke({ op: "renderChunk", episode, timeline: t, request, cacheDir });
    } catch (e) {
      if (e instanceof Error) actual = e.message;
    }
    strictEqual(actual, `Error: ${expected}`);
    deepStrictEqual(names(cacheDir), []);
    count++;
  }
  console.log(`cache (native): ${count} comparisons passed; 3 concurrent requests, 1 encode`);
} finally {
  rmSync(dir, { recursive: true });
}
