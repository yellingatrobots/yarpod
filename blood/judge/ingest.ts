import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  cacheKeyOf,
  cachePathsOf,
  episodeNumberOf,
  listFolder,
  parseCachedEpisode,
} from "../../src/ingest/episode.ts";
import { joinedLines, joinArgsOf, recordingOf } from "../../src/ingest/join.ts";
import { summaryOf } from "../../src/ingest/main.ts";
import { listEpisode, runPodioPrep } from "../../src/ingest/podio.ts";
import { compare, invoke, random, real, report } from "./run.ts";
import { fakes, normalize } from "./fake-assist.ts";
const pick = random(309);
for (let i = 0; i < 38; i++) {
  const dir = `/home/é/${i % 4 ? `Episode-${pick(500)}` : "recording"}/pt${pick(3)}`;
  compare({ op: "ingestNumber", dir }, () => episodeNumberOf(dir));
  compare({ op: "ingestCachePaths", dir, cacheHome: "/a" }, () => cachePathsOf(dir, "/a"));
  const files = Array.from({ length: pick(9) }, (_, i) => ({
    path: ["😃", "é", "\ue001", "+", "i"][pick(5)] + String(i),
    size: pick(999),
    mtimeMs: pick(9999999) / 100,
  }));
  compare({ op: "ingestCacheKey", dir, files }, () => cacheKeyOf(dir, files));
  const first = { camera: "josh 2.mp4", sound: i % 2 ? "1.wav" : null, frames: pick(250) };
  const second = { camera: "josh 1.mp4", sound: i % 2 ? "2.wav" : null, frames: pick(250) };
  const size = { width: 1280, height: 720 },
    frames = first.frames + second.frames + pick(4) - 1,
    out = { camera: "./t.mp4", sound: "./s.wav" };
  compare({ op: "ingestJoinArgs", first, second, size, frames, out }, () =>
    joinArgsOf(first, second, size, frames, out),
  );
  const joined = [
    {
      part: "pt1",
      host: "josh" as const,
      first: first.camera,
      second: second.camera,
      secondKey: 'a"b',
      away: [{ start: first.frames, end: frames }],
    },
  ];
  compare({ op: "ingestJoinedLines", joined }, () => joinedLines(joined));
}
for (const n of [29, 30, 31]) {
  const { episode } = real(n);
  const dir = n === 31 ? `${process.env.HOME}/sbox/yellingatrobots/ep31` : episode.dir;
  const files = await listFolder(dir);
  compare({ op: "ingestListFolder", dir }, () => files);
  const listed = await listEpisode(dir);
  compare({ op: "ingestList", dir }, () => listed);
  compare({ op: "ingestParseCached", episode }, () => parseCachedEpisode(episode));
  compare({ op: "ingestSummary", episode }, () => summaryOf(episode));
  for (const key of ["assets", "frames", "dir", "number", "parts"]) {
    const bad = { ...episode, [key]: null };
    compare({ op: "ingestParseCached", episode: bad }, () => parseCachedEpisode(bad));
  }
}
const root = mkdtempSync(resolve("out/episode-"));
const lib = join(root, "stock"),
  dir = join(root, "ep72"),
  music = join(lib, "MX/31 70S COP SHOW"),
  bin = join(root, "bin");
const env = { ...process.env, YELLING_AT_ROBOTS_LIBRARY: lib, XDG_CACHE_HOME: join(root, "cache") };
function ff(...args: string[]) {
  execFileSync("ffmpeg", ["-v", "error", "-nostdin", ...args], { timeout: 30000 });
}
function movie(file: string, seconds: number, freq: number) {
  ff(
    "-f",
    "lavfi",
    "-i",
    `testsrc2=s=160x90:r=24:d=${seconds}`,
    "-f",
    "lavfi",
    "-i",
    `sine=f=${freq}:r=48000:d=${seconds}`,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-c:a",
    "aac",
    file,
  );
}
try {
  for (const d of [dir, music, bin]) mkdirSync(d, { recursive: true });
  movie(join(lib, "opening_sequence.mp4"), 18, 440);
  movie(join(lib, "closing_credits.mp4"), 1, 440);
  ff(
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=8000:d=230",
    "-f",
    "aiff",
    join(music, "POOR BUT HONEST s.AIF"),
  );
  movie(join(dir, "josh.mp4"), 4, 440);
  movie(join(dir, "foz.mp4"), 5, 900);
  movie(join(dir, "screenshare2.mp4"), 6, 350);
  const file = join(dir, "yarpod/episode.json");
  function cli(args: string[]) {
    return execFileSync(args[0]!, args.slice(1), { env, timeout: 60000, encoding: "utf8" }).replace(
      /  loaded in .* s\n$/,
      "",
    );
  }
  function proposeFromCache() {
    // Both CLIs read the same warm cache. No loader stubs and no fallback
    // to installed model programs (or even ffmpeg) if the key changes.
    const fake = fakes();
    try {
      fake.reset({
        coldOpen: {
          show: { start: 0, end: 4, turns: [1], reason: "Hello" },
          coldOpen: [],
          segments: [],
          cuts: [],
        },
      });
      const args = ["propose", dir, "--note", "Keep this.", "--runner", "claude"];
      const opts = {
        env: { ...env, PATH: fake.root, TMPDIR: fake.root },
        timeout: 30000,
        encoding: "utf8" as const,
      };
      const original = execFileSync(process.execPath, ["../src/assist/main.ts", ...args], opts);
      const path = join(dir, "yarpod/proposals/1.json");
      const expected = JSON.parse(readFileSync(path, "utf8"));
      renameSync(path, join(root, "reference-proposal.json"));
      const actual = execFileSync("out/yarpod", ["assist", ...args], opts);
      equal(actual, original);
      deepStrictEqual(normalize(JSON.parse(readFileSync(path, "utf8"))), normalize(expected));
      const calls = fake.calls();
      equal(calls.length, 2);
      deepStrictEqual(calls[0], calls[1]);
      console.log(
        "generated recording: both assist CLIs produced the same table, invocation and saved proposal (except elapsedMs)",
      );
    } finally {
      fake.close();
    }
  }
  function roundtrip(stage: string) {
    const expected = cli([process.execPath, "../src/ingest/main.ts", dir]);
    const raw = readFileSync(file);
    renameSync(file, join(root, stage + ".reference"));
    const actual = cli(["out/yarpod", "ingest", dir]);
    equal(actual, expected);
    const bytes = readFileSync(file);
    deepStrictEqual(JSON.parse(bytes.toString()), JSON.parse(raw.toString()));
    deepStrictEqual(bytes, raw);
    equal(cli(["out/yarpod", "ingest", dir]), expected);
    if (stage === "prepared") proposeFromCache();
    renameSync(file, join(root, stage + ".blood"));
    return bytes.length;
  }
  const raw = roundtrip("raw");
  // The fake emits kept data and copies the take, never invokes podio.
  writeFileSync(
    join(bin, "podio"),
    `#!${process.execPath}
const fs=process.getBuiltinModule('fs');
for(const name of process.argv.slice(3,-2)) {
 const h=name.split('.')[0],d='kept/'+h+'/';fs.mkdirSync(d,{recursive:true});
 fs.copyFileSync(name,h+'_prepped.mov');
 fs.writeFileSync(d+h+'_transcript.json',JSON.stringify({version:1,words:[{text:'[1.0] café 🚀',start:0,end:0.23,confidence:1},{text:'hi',start:1,end:1.75,confidence:0.91}]}));
 fs.writeFileSync(d+h+'_manifest.json',JSON.stringify({version:1,spans:[{start:1,end:1.5,term:'foo'}]}));
 fs.writeFileSync(d+'audio_analysis.toml','audio_delay_frames = 4');
 console.log('prepared '+h);
}`,
    { mode: 0o755 },
  );
  const path = process.env.PATH;
  process.env.PATH = bin;
  try {
    const events: unknown[] = [];
    const prepared = await runPodioPrep(dir, {
      deadlineMs: 5000,
      onPart: (part, hosts, prepDir) => events.push({ part, hosts, prepDir }),
      onProgress: (line) => events.push(line),
    });
    renameSync(join(dir, "yarpod/prep"), join(root, "ref-prep"));
    deepStrictEqual(invoke({ op: "ingestPrep", dir, deadlineMs: 5000 }), { prepared, events });
  } finally {
    process.env.PATH = path;
  }
  const prepared = roundtrip("prepared");
  const split = join(root, "ep73");
  mkdirSync(split);
  movie(join(split, "ian.mp4"), 6, 600);
  for (const id of [1, 2])
    movie(join(split, `riverside_josh_raw-video-cfr_${id}.mp4`), 2, 300 * id);
  const reference = await recordingOf(split, "2");
  const record = join(split, "yarpod/prep/joined/josh.json");
  const old = readFileSync(record);
  renameSync(join(split, "yarpod"), join(root, "old-join"));
  const made = invoke<typeof reference>({ op: "ingestRecording", dir: split, first: "2" });
  deepStrictEqual(made.parts, reference.parts);
  deepStrictEqual(made.joined, reference.joined);
  deepStrictEqual(readFileSync(record), old);
  deepStrictEqual(invoke({ op: "ingestRecording", dir: split }), made);
  ok(made.joined.length);
  report(
    `ingest; byte-identical episode.json (raw ${raw}, prepared ${prepared} bytes), fake prep, join and cache hits`,
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
