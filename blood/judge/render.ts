import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import type { Timeline } from "../../src/core/types.ts";
import { renderChunk, renderFinal, renderShare, renderStill } from "../../src/render/index.ts";
import { cameraWindow, frames, recording, samples, scratch } from "./media.ts";
import { invoke, real } from "./run.ts";

const { episode, timeline, blood, range } = recording();
const dir = scratch();
const old = join(dir, "ts");
const cacheDir = join(dir, "blood");
type Cached = { path: string; renderMs: number };
function sameImage(ref: { path: string }, port: { path: string }) {
  strictEqual(basename(ref.path), basename(port.path));
  ok(readFileSync(ref.path).equals(readFileSync(port.path)));
}
async function final(ref: Timeline, port: Timeline, name: string) {
  const a = join(dir, "old " + name + ".mov");
  const outPath = join(dir, "new " + name + ".mov");
  const progress: number[] = [];
  await renderFinal(episode, ref, a, (f) => progress.push(f));
  const result = invoke<{ progress: number[] }>(
    { op: "renderFinal", episode, timeline: port, outPath },
    240000,
  );
  deepStrictEqual(result.progress, progress);
  if (ref.frames === 240) {
    deepStrictEqual(frames(outPath), frames(a));
    ok(samples(outPath).equals(samples(a)), "final PCM differs");
  } else ok(readFileSync(outPath).equals(readFileSync(a)), "assembled movie differs");
  ok(!readdirSync(dir).some((f) => f.startsWith(".final-")));
}
try {
  for (const kind of ["video", "audio"] as const) {
    const request = { kind, range, quality: "final" } as const;
    const ref = await renderChunk(episode, timeline, request, old);
    const q = { op: "renderChunk", episode, timeline: blood, request, cacheDir };
    const port = invoke<Cached>(q, 120000);
    strictEqual(basename(port.path), basename(ref.path));
    ok(port.renderMs > 0);
    if (kind === "video") deepStrictEqual(frames(port.path), frames(ref.path));
    else ok(samples(port.path).equals(samples(ref.path)), "PCM differs");
    deepStrictEqual(invoke(q), { path: port.path, renderMs: 0 });
  }
  const out = range.start + 99,
    width = 320;
  sameImage(
    await renderStill(episode, timeline, out, width, old),
    invoke({ op: "renderStill", episode, timeline: blood, out, width, cacheDir }),
  );
  const media = real(30).episode.parts[0].shares[0].media;
  const frame = media.frames - 48;
  sameImage(
    await renderShare(media, frame, old),
    invoke({ op: "renderShare", media, frame, cacheDir }),
  );
  console.log("render (native): ep29 chunks and still, ep30 share, cache hits passed");
  if (!process.argv.includes("--chunks")) {
    await final(cameraWindow(timeline), cameraWindow(blood), "edit");
    const black: Timeline = {
      frames: 481,
      markers: [],
      sounds: [],
      shots: [{ out: { start: 0, end: 481 }, source: { kind: "black" }, decision: null }],
    };
    await final(black, black, "batches");
    console.log(
      "final (native): 240 decoded frames, 480000 stereo samples, multi-batch movie and progress passed",
    );
  }
} finally {
  rmSync(dir, { recursive: true });
}
