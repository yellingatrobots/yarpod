// Goal: the episode cache returns only what was written for the same key, and moves when the folder is read-only.
// Method: real folders under a temporary directory; no media.
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Episode, Media } from "../../src/core/types.ts";
import {
  cacheKeyOf,
  cachePathsOf,
  episodeNumberOf,
  parseCachedEpisode,
  readCache,
  writeCache,
  writeWhole,
} from "../../src/ingest/episode.ts";

const media = (path: string, frames: number): Media => ({
  path,
  frames,
  width: 1280,
  height: 720,
  hasVideo: true,
  hasAudio: true,
});

function episodeIn(dir: string): Episode {
  const part = (id: string, offset: number, frames: number) => ({
    id,
    offset,
    frames,
    takes: {
      josh: {
        host: "josh" as const,
        media: media(`${dir}/${id}/josh.mp4`, frames + 3),
        words: [{ text: "Hey,", start: 1.5, end: 1.75, confidence: 0.9 }],
        bleeps: [{ start: 2, end: 2.25, term: "shit" }],
        away: [{ start: 20, end: 30 }],
      },
      ian: {
        host: "ian" as const,
        media: media(`${dir}/${id}/foz.mp4`, frames),
        words: [],
        bleeps: [],
        away: [],
      },
    },
    shares: [
      {
        id: "screenshare1",
        media: media(`${dir}/${id}/screenshare1.mp4`, 50),
        active: [{ start: 10, end: 50 }],
      },
    ],
    claps: [14],
  });
  return {
    number: 30,
    dir,
    frames: 300,
    parts: [part("pt1", 0, 100), part("pt2", 100, 200)],
    assets: {
      opening: media("/library/opening_sequence.mp4", 528),
      codingOpening: media("/library/hackers_opening_sequence.mp4", 940),
      closing: media("/library/closing_credits.mp4", 295),
      transitionMusic: {
        ...media("/library/music.aif", 5449),
        width: 0,
        height: 0,
        hasVideo: false,
      },
    },
  };
}

let scratch: string;
beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-cache-"));
});
afterAll(async () => {
  await chmod(join(scratch, "locked"), 0o755).catch(() => undefined);
  await rm(scratch, { recursive: true, force: true });
});

describe("the episode cache", () => {
  it("gives back what was written, for the same key only", async () => {
    const dir = join(scratch, "ep30");
    await mkdir(dir);
    const cacheHome = join(scratch, "home-a");
    const episode = episodeIn(dir);
    expect(await readCache(dir, cacheHome, "key")).toBeNull();
    expect(await writeCache(dir, cacheHome, "key", episode)).toBe(
      join(dir, "yarpod", "episode.json"),
    );
    expect(await readCache(dir, cacheHome, "key")).toEqual(episode);
    expect(await readCache(dir, cacheHome, "other key")).toBeNull();
  });

  it("treats a damaged cache as no cache", async () => {
    const dir = join(scratch, "ep31");
    await mkdir(dir);
    const cacheHome = join(scratch, "home-b");
    const path = await writeCache(dir, cacheHome, "key", episodeIn(dir));
    const whole = await readFile(path, "utf8");
    await writeFile(path, whole.slice(0, whole.length / 2));
    expect(await readCache(dir, cacheHome, "key")).toBeNull();
    await writeFile(path, whole.replace('"frames":300', '"frames":301'));
    expect(await readCache(dir, cacheHome, "key")).toBeNull();
  });

  it("is kept under the cache home when the episode folder is read-only", async () => {
    const dir = join(scratch, "locked");
    await mkdir(dir);
    await chmod(dir, 0o555);
    const cacheHome = join(scratch, "home-c");
    const episode = episodeIn(dir);
    const path = await writeCache(dir, cacheHome, "key", episode);
    expect(path).toBe(cachePathsOf(dir, cacheHome).inCache);
    expect(path.startsWith(join(cacheHome, "yarpod"))).toBe(true);
    expect(await readCache(dir, cacheHome, "key")).toEqual(episode);
    // Another folder of the same name does not share it.
    expect(cachePathsOf(join(scratch, "elsewhere", "locked"), cacheHome).inCache).not.toBe(path);
  });
});

describe("writing the cache", () => {
  const RECORDING = "the owner's recording";

  it("does not write through a link left where a temporary file once went", async () => {
    const dir = join(scratch, "ep32");
    await mkdir(join(dir, "yarpod"), { recursive: true });
    const recording = join(dir, "ian.wav");
    await writeFile(recording, RECORDING);
    await symlink(recording, join(dir, "yarpod", "episode.json.partial"));
    const cacheHome = join(scratch, "home-d");
    const episode = episodeIn(dir);

    const path = await writeCache(dir, cacheHome, "key", episode);
    expect(await readFile(recording, "utf8")).toBe(RECORDING);
    expect((await lstat(path)).isFile()).toBe(true);
    expect(await readCache(dir, cacheHome, "key")).toEqual(episode);
    // Nothing temporary of this write is left beside it.
    expect((await readdir(join(dir, "yarpod"))).toSorted()).toEqual([
      "episode.json",
      "episode.json.partial",
    ]);
  });

  it("replaces a link at the cache's own name instead of writing through it", async () => {
    const dir = join(scratch, "ep33");
    await mkdir(join(dir, "yarpod"), { recursive: true });
    const recording = join(dir, "ian.wav");
    await writeFile(recording, RECORDING);
    await symlink(recording, join(dir, "yarpod", "episode.json"));
    const path = await writeCache(dir, join(scratch, "home-e"), "key", episodeIn(dir));
    expect(await readFile(recording, "utf8")).toBe(RECORDING);
    expect((await lstat(path)).isFile()).toBe(true);
  });

  it("creates its temporary file itself, and fails when the name is taken", async () => {
    // The names are random; here one is forced onto a link, as if it had been guessed.
    const dir = join(scratch, "whole");
    await mkdir(dir);
    const recording = join(dir, "ian.wav");
    await writeFile(recording, RECORDING);
    const target = join(dir, "episode.json");
    await symlink(recording, `${target}.guessed.partial`);
    await expect(writeWhole(target, "{}", () => "guessed")).rejects.toThrow(/EEXIST/);
    expect(await readFile(recording, "utf8")).toBe(RECORDING);
    expect((await readdir(dir)).toSorted()).toEqual(["episode.json.guessed.partial", "ian.wav"]);

    // Left to itself it takes a new name each time and leaves none behind.
    for (let count = 0; count < 3; count++) await writeWhole(target, `{"count":${count}}`);
    expect((await readdir(dir)).toSorted()).toEqual([
      "episode.json",
      "episode.json.guessed.partial",
      "ian.wav",
    ]);
    expect(await readFile(target, "utf8")).toBe('{"count":2}');
  });
});

describe("cacheKeyOf", () => {
  it("is another key in another folder, for the same files", () => {
    const files = [
      { path: "josh_prepped.mov", size: 10, mtimeMs: 1 },
      { path: "ian_prepped.mov", size: 11, mtimeMs: 2 },
    ];
    const key = cacheKeyOf("/episodes/ep29", files);
    expect(cacheKeyOf("/episodes/ep29", files.toReversed())).toBe(key);
    expect(cacheKeyOf("/episodes/ep30", files)).not.toBe(key);
    expect(cacheKeyOf("/episodes/ep29", [files[0]!, { ...files[1]!, mtimeMs: 3 }])).not.toBe(key);
    expect(() => cacheKeyOf("ep29", files)).toThrow(/absolute/);
  });
});

describe("parseCachedEpisode", () => {
  const good = episodeIn("/episodes/ep30");
  const broken = (change: (episode: Record<string, any>) => void): unknown => {
    const copy = JSON.parse(JSON.stringify(good)) as Record<string, any>;
    change(copy);
    return copy;
  };

  it("accepts an episode and returns it unchanged", () => {
    expect(parseCachedEpisode(JSON.parse(JSON.stringify(good)))).toEqual(good);
  });

  it("names what is wrong", () => {
    expect(() => parseCachedEpisode(null)).toThrow(/not an episode/);
    expect(() => parseCachedEpisode(broken((e) => (e.parts[1].offset = 99)))).toThrow(
      /part pt2 does not start where/,
    );
    expect(() => parseCachedEpisode(broken((e) => (e.frames = 10)))).toThrow(/sum of the parts/);
    expect(() => parseCachedEpisode(broken((e) => (e.parts[0].claps = [1.5])))).toThrow(
      /parts\[0\]\.claps\[0\] is not a frame/,
    );
    expect(() => parseCachedEpisode(broken((e) => (e.parts[0].takes.ian.host = "josh")))).toThrow(
      /takes\.ian\.host is not ian/,
    );
    expect(() => parseCachedEpisode(broken((e) => delete e.assets.closing))).toThrow(
      /assets\.closing is not a media file/,
    );
    expect(() =>
      parseCachedEpisode(broken((e) => (e.parts[0].shares[0].active[0] = { start: 5, end: 4 }))),
    ).toThrow(/active\[0\] ends before it starts/);
    expect(() =>
      parseCachedEpisode(broken((e) => (e.parts[0].takes.josh.words[0].start = "1"))),
    ).toThrow(/words\[0\]\.start is not a time/);
  });
});

describe("episodeNumberOf", () => {
  it("reads the number from the nearest folder named for an episode", () => {
    expect(episodeNumberOf("/home/me/.cache/yarpod/research/ep29-prep")).toBe(29);
    expect(episodeNumberOf("/library/ep30/pt1")).toBe(30);
    expect(episodeNumberOf("/library/ep30")).toBe(30);
    expect(episodeNumberOf("/shows/Episode 7")).toBe(7);
    expect(() => episodeNumberOf("/tmp/recording")).toThrow(
      /\/tmp\/recording.*named for an episode/,
    );
  });
});
