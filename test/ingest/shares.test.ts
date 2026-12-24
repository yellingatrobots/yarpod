// Goal: a screen share starts at its first real picture, though the recorder
// changes a property of the picture on that very frame, as Riverside's files do.
// Method: ffmpeg's own files, black and then a picture, with and without the change.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activeRangesOfShare } from "../../src/ingest/shares.ts";
import { run } from "../../src/ingest/run.ts";

const BLACK_FRAMES = 48;
const PICTURE_FRAMES = 30;
const TAGS = ["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709"];

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "yarpod-shares-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function encode(name: string, source: string, frames: number, tags: string[]) {
  const path = join(dir, name);
  const input = [
    "-f",
    "lavfi",
    "-i",
    `${source}${source.includes("=") ? ":" : "="}s=160x90:r=24`,
    "-frames:v",
    String(frames),
  ];
  const codec = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", ...tags];
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", ...input, ...codec, path], {
    deadlineMs: 60_000,
  });
  return path;
}

it.each([
  ["on the frame it starts", TAGS],
  ["nowhere", []],
])("starts at the first real picture when a property changes %s", async (_where, tags) => {
  const name = `share-${tags.length}`;
  const parts = [
    await encode(`${name}-black.mp4`, "color=black", BLACK_FRAMES, []),
    await encode(`${name}-picture.mp4`, "testsrc", PICTURE_FRAMES, tags),
  ];
  const list = join(dir, `${name}.txt`);
  await writeFile(list, parts.map((path) => `file '${path}'\n`).join(""));
  const path = join(dir, `${name}.mp4`);
  const joined = ["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", path];
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", ...joined], { deadlineMs: 60_000 });

  const frames = BLACK_FRAMES + PICTURE_FRAMES;
  const media = { path, frames, width: 160, height: 90, hasVideo: true, hasAudio: false };
  expect(await activeRangesOfShare(media)).toEqual([{ start: BLACK_FRAMES, end: frames }]);
});
