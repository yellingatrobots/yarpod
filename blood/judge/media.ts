import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { derive, parseDecisions } from "../../src/core/index.ts";
import { intersect, overlaps, type Range } from "../../src/core/time.ts";
import type { Timeline } from "../../src/core/types.ts";
import { invoke, real } from "./run.ts";

// A real edit across two changes of camera and a cut. Both microphones
// restart at different frames. No generated insert or music is involved.
export const range = { start: 12128, end: 12368 };
export function recording() {
  const { episode, text, saved } = real(29);
  const timeline = derive(episode, parseDecisions(saved.decisions, episode));
  const blood = invoke<{ timeline: Timeline }>({ op: "timeline", episode, text }).timeline;
  deepStrictEqual(blood, timeline);
  strictEqual(timeline.shots.filter((s) => overlaps(s.out, range)).length, 4);
  strictEqual(
    timeline.sounds.filter((s) => overlaps(s.out, range) && s.source.kind !== "host").length,
    0,
  );
  return { episode, timeline, blood, range };
}
export function cameraWindow(t: Timeline): Timeline {
  function shift(r: Range) {
    return { start: r.start - range.start, end: r.end - range.start };
  }
  const shots = t.shots.flatMap((s) => {
    const r = intersect(range, s.out);
    if (!r) return [];
    if (s.source.kind !== "hosts") throw new Error("expected cameras");
    return [
      {
        ...s,
        out: shift(r),
        source: { ...s.source, start: s.source.start + r.start - s.out.start },
      },
    ];
  });
  const sounds = t.sounds.flatMap((s) => {
    const r = intersect(range, s.out);
    if (!r) return [];
    if (s.source.kind !== "host") throw new Error("expected microphones");
    const silent = (s.silent ?? []).flatMap((span) => {
      const piece = intersect(r, span);
      return piece ? [shift(piece)] : [];
    });
    return [
      {
        ...s,
        out: shift(r),
        source: { ...s.source, start: s.source.start + r.start - s.out.start },
        silent,
      },
    ];
  });
  return { frames: range.end - range.start, markers: [], shots, sounds };
}
export function scratch() {
  return mkdtempSync(fileURLToPath(new URL("../out/judge-", import.meta.url)));
}
function decode(path: string, args: string[]) {
  return execFileSync(
    "ffmpeg",
    ["-nostdin", "-v", "error", "-xerror", "-i", path, ...args, "pipe:1"],
    { timeout: 90000, maxBuffer: 16 << 20 },
  );
}
export function frames(path: string) {
  const lines = decode(path, [
    "-map",
    "0:v:0",
    "-pix_fmt",
    "yuv420p",
    "-c:v",
    "rawvideo",
    "-f",
    "framehash",
    "-hash",
    "sha256",
  ])
    .toString()
    .trim()
    .split("\n")
    .filter((line) => !line.startsWith("#"));
  strictEqual(lines.length, 240);
  return lines;
}
export function samples(path: string) {
  const pcm = decode(path, ["-map", "0:a:0", "-c:a", "pcm_s32le", "-f", "s32le"]);
  strictEqual(pcm.length, 480000 * 2 * 4);
  return pcm;
}
