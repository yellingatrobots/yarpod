// Goal: the cover and the thumbnail are asked for as their own kinds of
// still, a pick is filed under the show's name for its kind, with the one
// before it in the archive, the cover at the size the candidate was made and the
// thumbnail at 1280x720, only this episode's generated stills are taken, and
// the real scaler makes exactly the size it is asked for.
// Method: real HTTP with stand-ins for generate (the stand-in scaler writes
// the size it was asked for); the real scaler on a
// picture ffmpeg makes.
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32 } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  ART,
  artNumberOf,
  jpegUnder,
  newestArt,
  scaleArguments,
  scaleStill,
  THUMBNAIL_BYTES_MAX,
} from "../../src/server/art.ts";
import { getJson, jobEnd, postJson, startServer, tempDir, type Harness } from "./helpers.ts";

const run = promisify(execFile);

let open: Harness[] = [];
async function server(): Promise<Harness> {
  const harness = await startServer();
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const assetsOf = (harness: Harness) => harness.assetsDir;

/** A candidate as a stills job leaves it. */
async function candidate(harness: Harness, name: string, bytes: string): Promise<string> {
  const dir = join(harness.stateDir, "generated", "stills-earlier");
  await mkdir(dir, { recursive: true });
  const still = join(dir, name);
  await writeFile(still, bytes);
  return still;
}

describe("the cover and the thumbnail", () => {
  it("asks for stills of the kind named, with the owner's prompt as written", async () => {
    const harness = await server();
    const prompt = "  Two plush hosts yell at a robot.  ";
    const cover = await postJson(`${harness.url}/api/art/cover/stills`, { prompt, count: 3 });
    expect(cover).toEqual({ status: 200, body: { job: "stills-1" } });
    const done = await jobEnd(harness, "stills-1");
    const request = harness.calls.stillSets[0]!;
    expect(request).toMatchObject({ kind: "cover", prompt, count: 3, name: "podcast_cover" });
    expect(request.outDir.startsWith(join(harness.stateDir, "generated", "stills-"))).toBe(true);
    expect(done).toMatchObject({
      kind: "stills",
      state: "done",
      result: {
        candidates: [
          { file: join(request.outDir, "podcast_cover_1.png"), reply: "A hand." },
          { refused: "I can't create that image." },
          { failed: "codex exited with 1" },
        ],
      },
    });

    await postJson(`${harness.url}/api/art/thumbnail/stills`, { prompt: "Wide." });
    await jobEnd(harness, "stills-2");
    expect(harness.calls.stillSets[1]).toMatchObject({
      kind: "thumbnail",
      name: "video_thumbnail",
      // As many as there are when nothing was said.
      count: 3,
    });

    expect((await postJson(`${harness.url}/api/art/poster/stills`, { prompt: "x" })).status).toBe(
      404,
    );
    expect((await postJson(`${harness.url}/api/art/cover/stills`, {})).status).toBe(400);
    expect((await getJson(`${harness.url}/api/art/cover/stills`)).status).toBe(405);
    expect(harness.calls.stillSets).toHaveLength(2);
  });

  it("files a cover at its own size and a thumbnail at 1280x720, and archives the one before", async () => {
    const harness = await server();
    const assets = assetsOf(harness);
    expect((await getJson(`${harness.url}/api/art`)).body).toEqual({
      cover: null,
      thumbnail: null,
    });

    const first = await candidate(harness, "a_1.png", "first");
    const second = await candidate(harness, "a_2.png", "second");
    const pick = (kind: string, still: string) =>
      postJson(`${harness.url}/api/art/${kind}/pick`, { still });

    expect(await pick("cover", first)).toEqual({
      status: 200,
      body: { file: join(assets, "podcast_cover.png") },
    });
    expect(await pick("cover", second)).toEqual({
      status: 200,
      body: { file: join(assets, "podcast_cover.png") },
    });
    expect(await pick("thumbnail", first)).toEqual({
      status: 200,
      body: { file: join(assets, "video_thumbnail.jpg") },
    });
    // The bare name is the last one's; a cover is not scaled, a thumbnail is.
    const archive = join(assets, "archive");
    expect(await readFile(join(assets, "podcast_cover.png"), "utf8")).toBe("own size of second");
    expect(await readFile(join(archive, "podcast_cover_1.png"), "utf8")).toBe("own size of first");
    expect(await readFile(join(assets, "video_thumbnail.jpg"), "utf8")).toBe("1280x720 of first");
    expect((await readdir(assets)).sort()).toEqual([
      "archive",
      "podcast_cover.png",
      "video_thumbnail.jpg",
    ]);
    expect(harness.calls.scales.map(({ size }) => size)).toEqual([
      null,
      null,
      { width: 1280, height: 720 },
    ]);
    // Nothing of the scaling is left among the generated files.
    const left = await readdir(join(harness.stateDir, "generated"));
    expect(left).toEqual(["stills-earlier"]);

    // One of another format, which the server did not write, makes way as well.
    await rm(join(assets, "video_thumbnail.jpg"));
    await writeFile(join(assets, "video_thumbnail.png"), "the owner's own");
    expect((await pick("thumbnail", second)).body).toEqual({
      file: join(assets, "video_thumbnail.jpg"),
    });
    expect(await readFile(join(archive, "video_thumbnail_1.png"), "utf8")).toBe("the owner's own");
    expect(await readdir(harness.libraryDir)).toEqual([]);

    expect((await getJson(`${harness.url}/api/art`)).body).toEqual({
      cover: join(assets, "podcast_cover.png"),
      thumbnail: join(assets, "video_thumbnail.jpg"),
    });
    const shown = await fetch(
      `${harness.url}/api/file?path=${encodeURIComponent(join(assets, "podcast_cover.png"))}`,
    );
    expect(shown.status).toBe(200);
  });

  it("refuses a still that is not one of the episode's generated files", async () => {
    const harness = await server();
    const pick = (still: unknown) => postJson(`${harness.url}/api/art/cover/pick`, { still });
    // In the state folder, but not among the generated files.
    const beside = join(harness.stateDir, "beside.png");
    await writeFile(beside, "png");
    // In the library: a filed picture is not a candidate.
    await mkdir(assetsOf(harness), { recursive: true });
    const filed = join(assetsOf(harness), "podcast_cover.png");
    await writeFile(filed, "filed");
    // Elsewhere altogether, and reached through `..` from inside.
    const outside = join(await tempDir("art-outside"), "x.png");
    await writeFile(outside, "png");
    const video = await candidate(harness, "clip.mp4", "mp4");

    expect((await pick(beside)).status).toBe(403);
    expect((await pick(filed)).status).toBe(403);
    expect((await pick(outside)).status).toBe(403);
    expect((await pick(join(harness.stateDir, "generated", "..", "beside.png"))).status).toBe(403);
    expect((await pick(join(harness.stateDir, "generated", "nothing.png"))).status).toBe(404);
    expect((await pick("relative.png")).status).toBe(400);
    expect((await pick(video)).status).toBe(400);
    expect((await pick(7)).status).toBe(400);
    expect(harness.calls.scales).toEqual([]);
    expect(await readdir(assetsOf(harness))).toEqual(["podcast_cover.png"]);
    expect(await readFile(filed, "utf8")).toBe("filed");
  });
});

describe("naming", () => {
  it("tells a kind's filed pictures from every other file", () => {
    expect(artNumberOf("podcast_cover.png", "cover")).toBe(1);
    expect(artNumberOf("podcast_cover_12.png", "cover")).toBe(12);
    for (const other of [
      "podcast_cover.jpg",
      "podcast_cover_1.png",
      "podcast_cover_02.png",
      "podcast_cover_final.png",
      "podcast_cover_2.png.bak",
      "old_podcast_cover.png",
      "video_thumbnail.jpg",
    ]) {
      expect(artNumberOf(other, "cover")).toBeNull();
    }
  });

  it("finds no filed picture in a folder that does not exist", async () => {
    expect(await newestArt(join(await tempDir("art-none"), "ASSETS", "episode01"), "cover")).toBe(
      null,
    );
  });
});

describe("the real scaler", () => {
  it("builds a command that fills the size without stretching", () => {
    expect(scaleArguments("/in/a.png", "/out/b.jpg", { width: 1280, height: 720 })).toEqual([
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      "/in/a.png",
      "-vf",
      "scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720,setsar=1",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      "-update",
      "1",
      "/out/b.jpg",
    ]);
    // At its own size: no filter at all, so nothing is scaled or cropped.
    expect(scaleArguments("/in/a.jpg", "/out/b.png", null)).toEqual([
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      "/in/a.jpg",
      "-frames:v",
      "1",
      "-update",
      "1",
      "/out/b.png",
    ]);
  });

  it("keeps a thumbnail under the limit, at the best quality that fits, or makes none", async () => {
    const dir = await tempDir("art-limit");
    // Noise is the hardest picture there is for a JPEG.
    const source = join(dir, "noise.png");
    const noise = "color=gray:s=1672x941,noise=alls=100:allf=t";
    await run(
      "ffmpeg",
      ["-loglevel", "error", "-f", "lavfi", "-i", noise, "-frames:v", "1", source],
      { timeout: 30_000 },
    );
    const target = join(dir, "video_thumbnail.jpg");
    const { size } = ART.thumbnail;
    const bytes = async () => (await stat(target)).size;
    await scaleStill(source, target, size);
    expect(await bytes()).toBeLessThan(THUMBNAIL_BYTES_MAX);
    await jpegUnder(source, target, size, Infinity);
    const best = await bytes();
    await jpegUnder(source, target, size, best);
    const next = await bytes();
    expect(next).toBeLessThan(best);
    // One quality down, and no further than it has to go.
    await jpegUnder(source, target, size, next + 1);
    expect(await bytes()).toBe(next);
    await expect(jpegUnder(source, target, size, 1000)).rejects.toThrow(/not under 1000/);
    expect(await readdir(dir)).toEqual(["noise.png"]);
  }, 60_000);

  it("files a PNG candidate as the cover byte for byte, with what its maker wrote into it", async () => {
    const dir = await tempDir("art-whole");
    const plain = join(dir, "plain.png");
    await run(
      "ffmpeg",
      ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=64x64", "-frames:v", "1", plain],
      { timeout: 30_000 },
    );
    // The image model's PNGs carry a `caBX` chunk, its record of where the
    // picture came from. One is added here before the closing chunk.
    const bytes = await readFile(plain);
    const end = bytes.length - 12;
    expect(bytes.subarray(end + 4, end + 8).toString("latin1")).toBe("IEND");
    const body = Buffer.from("caBX made by a model", "latin1");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length - 4);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    const source = join(dir, "candidate.png");
    const candidate = Buffer.concat([
      bytes.subarray(0, end),
      length,
      body,
      sum,
      bytes.subarray(end),
    ]);
    await writeFile(source, candidate);

    const cover = join(dir, "podcast_cover.png");
    await scaleStill(source, cover, ART.cover.size);
    expect((await readFile(cover)).equals(candidate)).toBe(true);
  }, 60_000);

  it("refuses a PNG candidate that cannot be decoded, and writes no cover", async () => {
    const dir = await tempDir("art-broken");
    const whole = join(dir, "whole.png");
    await run(
      "ffmpeg",
      ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=64x64", "-frames:v", "1", whole],
      { timeout: 30_000 },
    );
    const bytes = await readFile(whole);
    // The signature alone, and a picture cut off part way through its data.
    for (const [name, length] of [
      ["signature.png", 8],
      ["half.png", Math.floor(bytes.length / 2)],
    ] as const) {
      const source = join(dir, name);
      await writeFile(source, bytes.subarray(0, length));
      const cover = join(dir, `${name}.cover.png`);
      await expect(scaleStill(source, cover, ART.cover.size), name).rejects.toThrow(
        /could not read/,
      );
      expect(await readdir(dir), name).not.toContain(`${name}.cover.png`);
    }
  }, 60_000);

  it("makes a PNG of the candidate's own size and a 1280x720 JPEG, whatever the candidate is", async () => {
    const dir = await tempDir("art-scale");
    const sizeOf = async (path: string) => {
      const { stdout } = await run(
        "ffprobe",
        ["-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", path],
        { timeout: 30_000 },
      );
      return stdout.trim();
    };
    // 1254x1254 is what the image model makes; the JPEG is a candidate of another format and shape.
    for (const [name, size] of [
      ["square.png", "1254x1254"],
      ["wide.jpg", "300x200"],
    ] as const) {
      const source = join(dir, name);
      await run(
        "ffmpeg",
        [
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          `testsrc=size=${size}`,
          "-frames:v",
          "1",
          source,
        ],
        { timeout: 30_000 },
      );
      expect(ART.cover.size).toBeNull();
      const cover = join(dir, `${name}.cover.png`);
      await scaleStill(source, cover, ART.cover.size);
      expect(await sizeOf(cover)).toBe(`png,${size.replace("x", ",")}`);
      const thumbnail = join(dir, `${name}.thumbnail.jpg`);
      await scaleStill(source, thumbnail, ART.thumbnail.size);
      expect(await sizeOf(thumbnail)).toBe("mjpeg,1280,720");
    }
    await expect(
      scaleStill(join(dir, "missing.png"), join(dir, "x.png"), { width: 10, height: 10 }),
    ).rejects.toThrow(/could not scale/);
  }, 60_000);
});
