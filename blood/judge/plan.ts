import * as fc from "fast-check";
import { deepStrictEqual } from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { derive, parseDecisions } from "../../src/core/index.ts";
import type { ChunkRequest, Episode, Timeline } from "../../src/core/types.ts";
import { cacheKey, planChunk, planRecorded, planStill, type Plan } from "../../src/render/plan.ts";
import { escaped, signLines } from "../../src/render/sign.ts";
import { viewedShare } from "../../src/render/layout.ts";
import { aScenario, aView } from "../../test/core/scenario.ts";
import { edit, insert, prepared, raw, share, shareStarts } from "../../test/render/fixtures.ts";
import { compare, random, real, report } from "./run.ts";

// The reference embeds its absolute font path in drawtext. Check the bytes
// before relocating just that literal, then compare the entire argv AND key.
const font = "src/render/fonts/OrbitronMedium.otf";
const original = resolve("..", font);
const installed = resolve(realpathSync("out"), "../assets/fonts/OrbitronMedium.otf");
deepStrictEqual(readFileSync(installed), readFileSync(original));
const pick = random(7761);
function check(params: object, make: () => Plan) {
  const size = String(pick(100_000_000_000));
  const mtimeNs = String(1720000000000000000n + BigInt(pick(1e12)));
  const stamps: Record<string, { size: string; mtimeNs: string }> = {};
  compare({ op: "renderPlan", ...params, stamps }, () => {
    const ref = make();
    const args = ref.args.map((arg) => arg.replaceAll(escaped(original), escaped(installed)));
    const plan = { ...ref, args };
    const inputs = new Map(
      plan.paths.map((path, i) => {
        stamps[path] = { size: String(BigInt(size) + BigInt(i)), mtimeNs };
        return [path, { size: BigInt(size) + BigInt(i), mtimeNs: BigInt(mtimeNs) }];
      }),
    );
    return { plan, key: cacheKey(plan, inputs) };
  });
}
function chunk(episode: Episode, timeline: Timeline, request: ChunkRequest, pcm: string[] = []) {
  check({ episode, timeline, request, pcm }, () =>
    planChunk(episode, timeline, request, new Set(pcm)),
  );
}
function still(episode: Episode, timeline: Timeline, out: number, width: number) {
  check({ episode, timeline, out, width }, () => planStill(episode, timeline, out, width));
}
function recording(episode: Episode, timeline: Timeline, start: number, length: number) {
  const range = { start, end: Math.min(timeline.frames, start + length) };
  for (const kind of ["audio", "video"] as const) {
    const quality = pick(2) ? "preview" : "final";
    chunk(
      episode,
      timeline,
      { kind, quality, range },
      pick(2) ? episode.parts.map((p) => p.takes.josh.media.path) : [],
    );
  }
  still(episode, timeline, start, [128, 320, 640][pick(3)]!);
}
const request: ChunkRequest = { kind: "video", quality: "preview", range: { start: 0, end: 48 } };
const e = prepared({ dir: "/takes 💿", library: "/library" });
const t = edit(e, insert("/library"));
recording(e, t, 0, t.frames);
for (const { episode, decisions } of fc.sample(aScenario, { numRuns: 116, seed: 210 })) {
  const timeline = derive(episode, decisions);
  recording(episode, timeline, pick(timeline.frames), 1 + pick(500));
  const media = episode.parts[0]!.takes.ian.media;
  const frame = pick(media.frames);
  check({ media, frame }, () => planRecorded(media, frame));
}
for (const n of [29, 30, 31]) {
  const { episode, saved } = real(n);
  const timeline = derive(episode, parseDecisions(saved.decisions, episode));
  const host = timeline.shots.find((shot) => shot.source.kind === "hosts")!;
  for (const start of [0, host.out.start, pick(timeline.frames), timeline.frames - 1])
    recording(episode, timeline, start, 240);
}
const screen = raw("/library");
chunk(screen, shareStarts(21166, 29, "terminal"), request);
// Check the crop numbers as strings, not just as decoded JSON numbers.
for (const width of [1, 1279, 1280, 1921, 1e16, 1e19, 1e20, 1e21, 1e300]) {
  const media = { ...screen.parts[0]!.shares[0]!.media, width, height: width };
  const layout = { kind: "share", share: "terminal", preset: "rail", corner: "topLeft" } as const;
  const view = { x: 0.125, y: 0.75, zoom: 2 };
  compare({ op: "renderViewedShare", media, layout, view }, () => viewedShare(media, layout, view));
}
for (const preset of ["shelf", "rail", "overlay", "loupe"] as const)
  for (const corner of ["topLeft", "bottomRight", "topRight", "bottomLeft"] as const)
    for (const solo of [true, false]) {
      const episode = structuredClone(screen);
      if (solo) Object.assign(episode.parts[0]!.takes.ian.media, { hasVideo: false });
      if (pick(2)) Object.assign(episode.parts[0]!.takes.josh.media, { width: 1920, height: 1080 });
      const timeline = share(preset, corner);
      chunk(episode, timeline, request);
      for (const view of fc.sample(aView, { numRuns: 3, seed: pick(100000) })) {
        Object.assign(
          timeline.shots[0]!.source.kind === "hosts" && timeline.shots[0]!.source.layout,
          { view },
        );
        chunk(episode, timeline, request);
      }
    }
for (const title of [
  "A message",
  "Test: 'escape', slash \\ ; [new] 42% 🎥",
  "Épisode  title\n spaced…",
  ...fc
    .sample(fc.string({ minLength: 1, maxLength: 85 }), { numRuns: 80, seed: 17 })
    .filter((s) => s.trim()),
]) {
  compare({ op: "renderSign", title }, () => ({ escaped: escaped(title), ...signLines(title) }));
  const timeline: Timeline = {
    frames: 48,
    sounds: [],
    markers: [],
    shots: [
      {
        out: request.range,
        decision: null,
        source: {
          kind: "clip",
          media: e.assets.codingOpening!,
          start: 450,
          sign: { text: title, range: { start: 466, end: 636 } },
        },
      },
    ],
  };
  chunk(e, timeline, request);
}
for (const split of [1, 13, 46]) {
  const source = t.shots[0]!.source;
  const shots = [0, split, split + 1].map((at, i) => ({
    out: { start: at, end: [split, split + 1, 48][i]! },
    decision: String(i),
    source: { ...source, start: at },
  }));
  chunk(e, { ...t, shots }, request);
}
for (const range of [
  { start: -1, end: 3 },
  { start: 90, end: 30 },
  { start: 9, end: 9 },
  { start: 719, end: 721 },
])
  chunk(e, t, { ...request, range });
chunk(e, { ...t, shots: [] }, request);
chunk(e, { ...t, shots: t.shots.slice(1) }, { ...request, range: { start: 4, end: 50 } });
chunk(e, share("rail"), request);
chunk({ ...screen, parts: [{ ...screen.parts[0]!, shares: [] }] }, share("shelf"), request);
still(e, t, 720, 128);
still(e, t, 0, 0);
for (const media of [
  { ...e.assets.opening, path: "relative.mov" },
  e.assets.transitionMusic,
  e.assets.opening,
])
  for (const frame of [-1, 0, media.frames])
    check({ media, frame }, () => planRecorded(media, frame));
report("plan");
