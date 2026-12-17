// Goal: loadEpisode, end to end, on what the measured recordings do not show: a folder that is
// renamed after it was cached, a screen share whose sound is much shorter than its picture, and
// one whose picture changes size part way through.
// Method: a few seconds of media made by ffmpeg in scratch, the show's assets included.
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cachePathsOf } from "../../src/ingest/episode.ts";
import { loadEpisode } from "../../src/ingest/index.ts";
import { run } from "../../src/ingest/run.ts";

async function ffmpeg(...args: string[]): Promise<void> {
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args], { deadlineMs: 60_000 });
}

const picture = (seconds: number) => ["-f", "lavfi", "-i", `testsrc=s=160x90:r=24:d=${seconds}`];
const tone = (seconds: number) => ["-f", "lavfi", "-i", `sine=f=440:r=48000:d=${seconds}`];
const H264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];

const OPENING = "opening_sequence.mp4";
const MUSIC_SECONDS = 230;

let scratch: string;
let library: string;
let folder: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-synthetic-"));
  library = join(scratch, "library");
  const music = join(library, "MX", "31 70S COP SHOW");
  const MUSIC = join(music, "POOR BUT HONEST s.AIF");
  folder = join(scratch, "ep29");
  await mkdir(music, { recursive: true });
  await mkdir(folder);
  await Promise.all([
    // As long as core's rules need the show's assets to be, and no longer.
    ffmpeg(...picture(18), ...tone(18), ...H264, "-c:a", "aac", join(library, OPENING)),
    ffmpeg(...picture(1), ...tone(1), ...H264, "-c:a", "aac", join(library, "closing_credits.mp4")),
    ffmpeg("-f", "lavfi", "-i", `sine=f=440:r=8000:d=${MUSIC_SECONDS}`, "-f", "aiff", MUSIC),
    ffmpeg(...picture(12), ...tone(12), ...H264, "-c:a", "aac", join(folder, "josh.mp4")),
    ffmpeg(...picture(12), ...tone(12), ...H264, "-c:a", "aac", join(folder, "ian.mp4")),
    // Ten seconds of picture, one of sound.
    ffmpeg(...picture(10), ...tone(1), ...H264, "-c:a", "aac", join(folder, "screenshare1.mp4")),
  ]);
}, 120_000);

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("loadEpisode on made media", () => {
  it("measures a screen share by its picture, however short its sound", async () => {
    const episode = await loadEpisode(folder, { library });
    expect(episode.number).toBe(29);
    const part = episode.parts[0]!;
    expect(part.frames).toBeGreaterThanOrEqual(11 * 24);
    expect(part.frames).toBeLessThanOrEqual(12 * 24);
    expect(part.shares.map((share) => share.id)).toEqual(["screenshare1"]);
    expect(part.shares[0]!.media.frames).toBe(240);
    expect(part.shares[0]!.media.hasAudio).toBe(true);
  }, 120_000);

  it("reads a renamed folder afresh: the cache that moved with it describes the old one", async () => {
    const before = await loadEpisode(folder, { library });
    expect(before.dir).toBe(folder);
    const renamed = join(scratch, "ep30");
    await rename(folder, renamed);
    try {
      const after = await loadEpisode(renamed, { library });
      expect(after.number).toBe(30);
      expect(after.dir).toBe(renamed);
      const part = after.parts[0]!;
      expect(part.takes.josh.media.path).toBe(join(renamed, "josh.mp4"));
      expect(part.takes.ian.media.path).toBe(join(renamed, "ian.mp4"));
      expect(part.shares[0]!.media.path).toBe(join(renamed, "screenshare1.mp4"));
      // And the cache written for the new name is used: the same answer, without measuring.
      expect(await loadEpisode(renamed, { library })).toEqual(after);
    } finally {
      await rename(renamed, folder);
    }
  }, 120_000);

  it("refuses a screen share that changes size part way through, and caches nothing", async () => {
    const unsteady = join(scratch, "ep31");
    const pieces = join(scratch, "pieces");
    await Promise.all([mkdir(unsteady), mkdir(pieces)]);
    const large = ["-f", "lavfi", "-i", "testsrc=s=320x180:r=24:d=5"];
    await Promise.all([
      copyFile(join(folder, "josh.mp4"), join(unsteady, "josh.mp4")),
      copyFile(join(folder, "ian.mp4"), join(unsteady, "ian.mp4")),
      ffmpeg(...picture(5), ...H264, join(pieces, "small.mp4")),
      ffmpeg(...large, ...H264, join(pieces, "large.mp4")),
    ]);
    const list = join(pieces, "list.txt");
    await writeFile(list, "file 'small.mp4'\nfile 'large.mp4'\n");
    const share = join(unsteady, "screenshare1.mp4");
    await ffmpeg("-f", "concat", "-safe", "0", "-i", list, "-c", "copy", share);

    await expect(loadEpisode(unsteady, { library })).rejects.toThrow(
      `${share}: its picture changes size at 5.000 s, from 160x90 to 320x180. ` +
        "yarpod needs one size and pixel format throughout: re-encode the file and start again.",
    );
    const cacheHome = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
    const caches = (dir: string) => Object.values(cachePathsOf(dir, cacheHome));
    expect(caches(unsteady).filter((path) => existsSync(path))).toEqual([]);
    // The same folder with a steady share is cached, in one of those places.
    await copyFile(join(folder, "screenshare1.mp4"), share);
    await loadEpisode(unsteady, { library });
    expect(caches(unsteady).filter((path) => existsSync(path))).toHaveLength(1);
  }, 120_000);
});
