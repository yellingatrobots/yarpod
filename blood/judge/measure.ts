import { deepStrictEqual, ok } from "node:assert/strict";
import { existsSync } from "node:fs";
import { mediaOfProbe, probe } from "../../src/ingest/probe.ts";
import {
  scanArgsOf,
  framesOfScan,
  firstChangeOf,
  refusalOf,
  requireSteadyPicture,
} from "../../src/ingest/steady.ts";
import { activeRangesOf } from "../../src/ingest/shares.ts";
import { talkingOf, firstOf, levelsOf } from "../../src/ingest/order.ts";
import { clapDetector, clapsOf } from "../../src/ingest/claps.ts";
import { filePeaksOf, finePeaksOf, peaksOf } from "../../src/ingest/peaks.ts";
import { turnsOf } from "../../src/ingest/turns.ts";
import { run } from "../../src/ingest/run.ts";
import { compare, random, real, report, response } from "./run.ts";
const pick = random(2911);
const path = "/take a.mp4";
for (let n = 0; n < 80; n++) {
  const rate = pick(5) ? "24/1" : "30/1";
  const video = {
    codec_type: "video",
    r_frame_rate: rate,
    avg_frame_rate: rate,
    nb_frames: String(pick(1000)),
    width: pick(32),
    height: 32,
  };
  const audio = {
    codec_type: "audio",
    duration_ts: pick(999999),
    time_base: `1/${pick(10) ? 48000 : 0}`,
  };
  const probed = { streams: [null, ...(pick(4) ? [video] : []), ...(pick(4) ? [audio] : [])] };
  const role = (["take", "asset", "share"] as const)[pick(3)]!;
  compare({ op: "ingestMedia", path, probed, role }, () => mediaOfProbe(path, probed, role));
  const log = Array.from(
    { length: pick(6) },
    () => `[blackdetect] black_start:${pick(200) / 24} black_end:${pick(200) / 24}`,
  ).join("\n");
  compare({ op: "ingestActive", log, frames: 180 }, () => activeRangesOf(log, 180));
  const codec = ["hevc", "h264", "vp9"][pick(3)]!;
  compare({ op: "ingestScanArgs", path, codec }, () => scanArgsOf(path, codec));
  const scan = Array.from(
    { length: pick(8) },
    (_, i) =>
      `width=64|pix_fmt=${pick(4) ? "yuv420p" : "rgb24"}|height=${pick(3) ? 64 : 0}|best_effort_timestamp_time=${i / 24}`,
  ).join("\r\n");
  compare({ op: "ingestFrames", path, scan }, () => framesOfScan(path, scan));
  if (scan && !scan.includes("height=0")) {
    const frames = framesOfScan(path, scan);
    compare({ op: "ingestChange", frames }, () => firstChangeOf(frames));
    const change = firstChangeOf(frames);
    if (change) compare({ op: "ingestRefusal", path, change }, () => refusalOf(path, change));
  }
  const levels = Float32Array.from({ length: pick(150) }, () => -pick(80) / 3);
  compare({ op: "ingestTalking", levels: [...levels] }, () => [...talkingOf(levels)]);
  const talks = (length: number) => Uint8Array.from({ length }, () => pick(2));
  const a = talks(pick(55)),
    b = talks(pick(55)),
    other = talks(100);
  compare({ op: "ingestFirst", a: [...a], b: [...b], other: [...other] }, () =>
    firstOf([a, b], other),
  );
}
for (let n = 0; n < 6; n++) {
  const samples = Int16Array.from(
    { length: 240 * 155 + pick(240) },
    (_, i) => pick(i >= 7200 && i < 7440 ? 65536 : 5) - (i >= 7200 && i < 7440 ? 32768 : 2),
  );
  const detector = clapDetector();
  detector.push(samples.slice(0, 77));
  detector.push(samples.slice(77));
  compare({ op: "ingestClapTimes", samples: [...samples] }, () => detector.finish());
}
for (const n of [29, 30, 31]) {
  const { episode } = real(n);
  for (const pastPart of ["held", "left-out"] as const)
    compare({ op: "ingestTurns", episode, pastPart }, () => turnsOf(episode, { pastPart }));
}
async function check(request: object, oracle: () => Promise<unknown>) {
  let expected;
  try {
    expected = { ok: await oracle() };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    expected = { error: e.constructor.name, message: e.message };
  }
  deepStrictEqual(response(request, 120000), expected);
}
for (const args of [
  ["-e", "console.log('out');console.error('a\\rb')"],
  ["-e", "console.error('x'.repeat(2500));process.exit(3)"],
  ["-e", "setTimeout(()=>{},5000)"],
]) {
  const deadlineMs = args[1]!.startsWith("setTimeout") ? 100 : 3000;
  await check({ op: "ingestRun", program: process.execPath, args, deadlineMs }, () =>
    run(process.execPath, args, { deadlineMs }),
  );
}
const { episode } = real(29);
const opening = episode.assets.opening.path;
ok(existsSync(opening));
await check({ op: "ingestProbe", path: opening, role: "asset" }, () => probe(opening, "asset"));
await check({ op: "ingestSteady", path: opening }, async () => {
  await requireSteadyPicture(opening);
  return null;
});
await check({ op: "ingestLevels", path: opening }, async () => [...(await levelsOf(opening))]);
await check({ op: "ingestClaps", path: opening }, () => clapsOf(opening));
await check({ op: "ingestFilePeaks", path: opening }, () => filePeaksOf(opening));
const window = { start: 12047, end: 12200 };
await check({ op: "ingestFinePeaks", episode, window }, () => finePeaksOf(episode, window));
const short = structuredClone(episode);
short.parts = short.parts.slice(0, 1);
short.frames = short.parts[0].frames = 300;
for (const host of ["josh", "ian"]) short.parts[0].takes[host].media = short.assets.opening;
await check({ op: "ingestPeaks", episode: short, framesPerPeak: 7 }, () => peaksOf(short, 7));
report("measure + 10 process/media checks");
