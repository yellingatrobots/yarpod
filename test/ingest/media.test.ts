// Goal: ingest reads the real recordings as measured by hand (docs/research/05 and 13).
// Method: loadEpisode on folders of links to the read-only media, so the cache it writes lands
// in scratch. Each suite is skipped, with a message, when its media is absent.
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FRAME_RATE } from "../../src/core/time.ts";
import { loadEpisode, peaksOf, turnsOf } from "../../src/ingest/index.ts";

const library = process.env.YELLING_AT_ROBOTS_LIBRARY ?? "/home/jshlyd/sbox/yellingatrobots";
const ep29 = join(homedir(), ".cache/yarpod/research/ep29-prep");
const ep30 = "/home/jshlyd/sbox/yellingatrobots/ep30";

/** Null when everything is there, else what is not. */
function absent(...paths: string[]): string | null {
  const missing = paths.filter((path) => !existsSync(path));
  if (missing.length === 0) return null;
  const message = `SKIPPED, media absent: ${missing.join(", ")}`;
  console.warn(message);
  return message;
}

/** Within two frames of a time measured by hand. */
function expectNear(frame: number, seconds: number): void {
  expect(Math.abs(frame - seconds * FRAME_RATE)).toBeLessThanOrEqual(2);
}

let scratch: string;
beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-ingest-"));
});
afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

/** A folder of links to everything in `source`, except what is named. */
async function linked(source: string, target: string, except: string[] = []): Promise<string> {
  await mkdir(target, { recursive: true });
  for (const name of await readdir(source)) {
    if (!except.includes(name)) await symlink(join(source, name), join(target, name));
  }
  return target;
}

const ep29Absent = absent(library, join(ep29, "josh_prepped.mov"), join(ep29, "kept"));
describe.skipIf(ep29Absent !== null)(`episode 29, prepared${ep29Absent ?? ""}`, () => {
  it("is one part of prepped takes with podio's words, four claps, and is cached", async () => {
    const dir = await linked(ep29, join(scratch, "ep29"), ["yarpod"]);
    const started = performance.now();
    const episode = await loadEpisode(dir, { library });
    const coldMs = performance.now() - started;
    console.info(`cold loadEpisode of ep29: ${(coldMs / 1000).toFixed(1)} s`);

    expect(episode.number).toBe(29);
    expect(episode.dir).toBe(dir);
    expect(episode.parts).toHaveLength(1);
    const part = episode.parts[0]!;
    expect(part.offset).toBe(0);
    expect(part.takes.josh.media.path).toBe(join(dir, "josh_prepped.mov"));
    expect(part.takes.ian.media.path).toBe(join(dir, "ian_prepped.mov"));
    // Josh's sound stops 1.8 frames before his picture; a take is as long as it has both for.
    expect(part.takes.josh.media.frames).toBe(85942);
    expect(part.takes.ian.media.frames).toBe(85941);
    expect(part.frames).toBe(85941);
    expect(episode.frames).toBe(85941);
    expect(part.shares).toEqual([]);

    // Words: as many as podio wrote, later by the take's audio delay (Josh 4 frames, Ian none).
    for (const [host, delayFrames] of [
      ["josh", 4],
      ["ian", 0],
    ] as const) {
      const kept = join(ep29, "kept", host);
      const transcript = JSON.parse(await readFile(join(kept, `${host}_transcript.json`), "utf8"));
      const manifest = JSON.parse(await readFile(join(kept, `${host}_manifest.json`), "utf8"));
      const take = part.takes[host];
      expect(take.words.length).toBeGreaterThan(1000);
      expect(take.words).toHaveLength(transcript.words.length);
      expect(take.bleeps).toHaveLength(manifest.spans.length);
      for (const index of [0, 1000, transcript.words.length - 1]) {
        expect(take.words[index]!.text).toBe(transcript.words[index].text);
        expect(take.words[index]!.start).toBeCloseTo(
          transcript.words[index].start + delayFrames / FRAME_RATE,
          9,
        );
      }
      expect(take.bleeps[0]!.start).toBeCloseTo(
        manifest.spans[0].start + delayFrames / FRAME_RATE,
        9,
      );
    }

    expect(part.claps).toHaveLength(4);
    for (const [index, seconds] of [14.66, 543.634, 2173.576, 3561.025].entries()) {
      expectNear(part.claps[index]!, seconds);
    }

    expect(episode.assets.opening.frames).toBe(528);
    expect(episode.assets.closing.frames).toBe(295);
    expect(episode.assets.transitionMusic.hasVideo).toBe(false);
    expect(episode.assets.transitionMusic.frames).toBe(5449);

    const turns = turnsOf(episode);
    for (const host of ["josh", "ian"] as const) {
      const told = turns.filter((turn) => turn.host === host).flatMap((turn) => turn.words);
      expect(told.map((word) => word.text)).toEqual(
        part.takes[host].words.map((word) => word.text),
      );
    }
    expect(turns.at(-1)!.range.end).toBeLessThanOrEqual(episode.frames);

    // The second load is the cache: a change made to the cached file comes back.
    const cachePath = join(dir, "yarpod", "episode.json");
    const cached = JSON.parse(await readFile(cachePath, "utf8"));
    expect(cached.episode).toEqual(episode);
    cached.episode.number = 2929;
    await writeFile(cachePath, JSON.stringify(cached));
    const again = await loadEpisode(dir, { library });
    expect(again).toEqual({ ...episode, number: 2929 });

    // And a change to the files it was made from is noticed: Ian's transcript is gone.
    await rm(join(dir, "kept"));
    await mkdir(join(dir, "kept"));
    await linked(join(ep29, "kept"), join(dir, "kept"), ["ian"]);
    const fresh = await loadEpisode(dir, { library });
    expect(fresh.number).toBe(29);
    expect(fresh.parts[0]!.takes.ian.words).toEqual([]);
    expect(fresh.parts[0]!.takes.josh.words).toHaveLength(part.takes.josh.words.length);
  }, 300_000);

  it("measures both hosts' loudness along the source clock", async () => {
    const dir = await linked(ep29, join(scratch, "peaks", "ep29"), ["yarpod", "kept"]);
    const episode = await loadEpisode(dir, { library });
    const peaks = await peaksOf(episode, 24);
    expect(peaks.framesPerPeak).toBe(24);
    for (const host of ["josh", "ian"] as const) {
      const values = peaks.hosts[host];
      expect(values).toHaveLength(Math.ceil(episode.frames / 24));
      expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...values)).toBeLessThanOrEqual(1);
      expect(Math.max(...values)).toBeGreaterThan(0.5);
      expect(values.filter((value) => value > 0.05).length).toBeGreaterThan(values.length / 10);
    }
  }, 300_000);
});

const ep30Absent = absent(library, join(ep30, "pt1", "josh.mp4"), join(ep30, "pt2", "josh.mp4"));
describe.skipIf(ep30Absent !== null)(`episode 30, raw${ep30Absent ?? ""}`, () => {
  it("reads part 1 alone as a one-part episode of raw takes with a clap and two shares", async () => {
    const dir = await linked(join(ep30, "pt1"), join(scratch, "ep30", "pt1"), ["yarpod"]);
    const episode = await loadEpisode(dir, { library });
    expect(episode.number).toBe(30);
    expect(episode.parts).toHaveLength(1);
    const part = episode.parts[0]!;
    expect(part.takes.josh.media.path).toBe(join(dir, "josh.mp4"));
    expect(part.takes.ian.media.path).toBe(join(dir, "foz.mp4"));
    expect(part.takes.josh.words).toEqual([]);
    expect(part.takes.ian.words).toEqual([]);
    expect(part.takes.ian.bleeps).toEqual([]);
    expect(part.frames).toBe(24937);

    expect(part.claps).toHaveLength(1);
    expectNear(part.claps[0]!, 58.839);

    expect(part.shares.map((share) => share.id)).toEqual(["screenshare1", "screenshare2"]);
    const [share1, share2] = part.shares;
    expect(share1!.active).toHaveLength(1);
    expect(share1!.active[0]!.start).toBe(21_196);
    expect(share1!.active[0]!.end).toBe(24913);
    expect(share2!.active).toHaveLength(1);
    expect(share2!.active[0]!.start).toBe(17_473);
    expect(share2!.active[0]!.end).toBe(20896);
  }, 600_000);

  it("refuses the whole episode: part 2 has no Ian", async () => {
    const dir = join(scratch, "whole", "ep30");
    await mkdir(dir, { recursive: true });
    await symlink(join(ep30, "pt1"), join(dir, "pt1"));
    await symlink(join(ep30, "pt2"), join(dir, "pt2"));
    await expect(loadEpisode(dir, { library })).rejects.toThrow(/pt2 is missing Ian/);
    expect(existsSync(join(dir, "yarpod"))).toBe(false);
  }, 60_000);
});
