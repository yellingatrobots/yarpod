// One recording, not two copies: even paths and file stamps in the cache must agree.
import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "measure-"));
const dir = join(root, "ep72");
const stock = join(root, "stock");
const music = join(stock, "MX/31 70S COP SHOW");
mkdirSync(music, { recursive: true });
function ff(...args: string[]) {
  execFileSync("ffmpeg", ["-v", "error", "-nostdin", ...args], { timeout: 180000 });
}
function camera(path: string, seconds: number, tone: number) {
  ff(
    "-f",
    "lavfi",
    "-i",
    `smptebars=s=320x180:r=24:d=${seconds}`,
    "-f",
    "lavfi",
    "-i",
    `sine=f=${tone}:r=48000:d=${seconds}`,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-c:a",
    "aac",
    path,
  );
}
camera(join(stock, "opening_sequence.mp4"), 23, 440);
camera(join(stock, "closing_credits.mp4"), 13, 440);
ff(
  "-f",
  "lavfi",
  "-i",
  "anullsrc=r=8000:d=230",
  "-f",
  "aiff",
  join(music, "POOR BUT HONEST s.AIF"),
);
for (const part of [1, 2]) {
  const folder = join(dir, `pt${part}`);
  mkdirSync(folder, { recursive: true });
  camera(join(folder, "josh.mp4"), 600, 440 + part);
  camera(join(folder, "foz.mp4"), 600, 700 + part);
  for (let share = 1; share <= 2 + part; share++) {
    const gap = 10 * part + share;
    ff(
      "-f",
      "lavfi",
      "-i",
      `smptebars=s=1280x720:r=24:d=600`,
      "-vf",
      `drawbox=color=black:t=fill:enable='lt(mod(t,120),${gap})'`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      join(folder, `screenshare${share}.mp4`),
    );
  }
}
const cache = join(dir, "yarpod/episode.json");
const times: number[][] = [[], []];
let reference: Buffer | undefined;
for (let run = 1; run <= 3; run++) {
  for (const index of [0, 1]) {
    const name = index ? "Blood" : "Node";
    const env = {
      ...process.env,
      YELLING_AT_ROBOTS_LIBRARY: stock,
      XDG_CACHE_HOME: join(root, `${run}-${name}`),
    };
    const start = performance.now();
    const summary = execFileSync(
      index ? "out/yarpod" : process.execPath,
      [index ? "ingest" : "../src/ingest/main.ts", dir],
      { env, timeout: 900000, encoding: "utf8" },
    );
    const seconds = (performance.now() - start) / 1000;
    times[index]!.push(seconds);
    equal(summary.match(/    share /g)?.length, 7);
    ok(summary.includes("2 part(s)"));
    const bytes = readFileSync(cache);
    reference ??= bytes;
    deepStrictEqual(bytes, reference);
    renameSync(cache, join(root, `${run}-${name}.json`));
    console.log(run, name, seconds.toFixed(3), "s", bytes.length, "bytes");
  }
}
const [node, blood] = times.map((row) => row.sort((a, b) => a - b)[1]!);
console.log("ingest-speed: identical episode.json; median seconds Node", node, "Blood", blood);
ok(blood! <= node!, "slower cold measurement");
