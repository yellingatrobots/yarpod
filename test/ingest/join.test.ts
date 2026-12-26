// Goal: a host's two files become one take as long as the other host's: the first from the
// start, the second to the end, with the time between known. The downloads are only read.
// Method: a made conversation of twenty seconds. Josh's first file is red and lasts 12 s; his
// second lasts 6 s, black for its first second and then blue. Ian talks when Josh does not.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Range } from "../../src/core/time.ts";
import { joinedLines, recordingOf } from "../../src/ingest/join.ts";
import { decodeSound, run, runStreaming } from "../../src/ingest/run.ts";
import { EP31 } from "../recordings.ts";

const FIRST = "riverside_josh_raw-video-cfr_yelling_at robots s_9282.mp4";
const SECOND = "riverside_josh_raw-video-cfr_yelling_at robots s_2561.mp4";
const IAN = "riverside_foz_raw-video-cfr_yelling_at robots s_5573.mp4";
/** When Josh talks, in seconds of the conversation, as ffmpeg writes it. */
const JOSH = "(between(t,0,4)+between(t,6,9)+between(t,15,16)+between(t,18.5,19.5))";

const soundOf = (when: string, seconds: number, hertz: number, from = 0): string[] => {
  const shifted = when.replaceAll("(t,", `(t+${from},`);
  const tone = `aevalsrc='0.5*sin(${hertz}*2*PI*t)*${shifted}':s=48000:d=${seconds}`;
  return ["-f", "lavfi", "-i", tone];
};
const wavOf = (camera: string): string =>
  camera.replace("raw-video-cfr", "raw-audio").replace(".mp4", ".wav");
const colour = (name: string, seconds: number): string =>
  `color=c=${name}:s=160x90:r=24:d=${seconds},format=yuv420p`;
const ENCODE = ["-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest"];

async function ffmpeg(...args: string[]): Promise<void> {
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args], { deadlineMs: 60_000 });
}

/** What colour one frame is. */
async function colourAt(path: string, frame: number): Promise<string> {
  const pixel: number[] = [];
  const filter = `select=eq(n\\,${frame}),scale=1:1,format=rgb24`;
  const args = ["-v", "error", "-i", path, "-vf", filter, "-frames:v", "1", "-f", "rawvideo", "-"];
  await runStreaming("ffmpeg", args, {
    deadlineMs: 60_000,
    onStdout: (chunk) => pixel.push(...chunk),
  });
  const [red, , blue] = pixel;
  return red! > 128 ? "red" : blue! > 128 ? "blue" : "black";
}

/** The pitch of a tenth of a second of a file's sound, in Hz; 0 for silence. */
async function pitchAt(path: string, second: number): Promise<number> {
  const samples: number[] = [];
  const stretch = { start: second * 24, frames: 12 };
  await decodeSound(path, 48_000, 60_000, (chunk) => samples.push(...chunk), stretch);
  if (Math.max(...samples.map(Math.abs)) < 100) return 0;
  const rises = samples.filter(
    (sample, index) => index > 0 && samples[index - 1]! < 0 && sample >= 0,
  );
  return Math.round((rises.length * 2) / 100) * 100;
}

async function digestsOf(dir: string): Promise<Record<string, string>> {
  const names = (await readdir(dir)).filter((name) => /\.(mp4|wav)$/.test(name));
  const digest = async (name: string) =>
    createHash("sha256")
      .update(await readFile(join(dir, name)))
      .digest("hex");
  return Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await digest(name)])),
  );
}

let scratch: string;
let folder: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-join-"));
  const second = `${colour("black", 1)}[k];${colour("blue", 5)}[b];[k][b]concat=n=2:v=1[v]`;
  await Promise.all([
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      colour("red", 12),
      ...soundOf(JOSH, 12, 300),
      ...ENCODE,
      join(scratch, FIRST),
    ),
    ffmpeg(
      ...soundOf(JOSH, 6, 500, 14),
      "-filter_complex",
      second,
      "-map",
      "[v]",
      "-map",
      "0:a",
      ...ENCODE,
      join(scratch, SECOND),
    ),
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      colour("green", 20),
      ...soundOf(`(1-${JOSH})`, 20, 400),
      ...ENCODE,
      join(scratch, IAN),
    ),
    // Each at a pitch of its own, so that what is heard says which file it is from.
    ffmpeg(...soundOf(JOSH, 12, 700), join(scratch, wavOf(FIRST))),
    ffmpeg(...soundOf(JOSH, 6, 900, 14), join(scratch, wavOf(SECOND))),
  ]);
}, 60_000);

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

beforeEach(async () => {
  folder = await mkdtemp(join(scratch, "ep31-"));
  await Promise.all(
    [FIRST, SECOND, IAN, wavOf(FIRST), wavOf(SECOND)].map(async (name) =>
      writeFile(join(folder, name), await readFile(join(scratch, name))),
    ),
  );
});

describe("recordingOf, for a host with two files", () => {
  it("makes one take of them: in order, as long as the other host's, away between", async () => {
    const downloads = await digestsOf(folder);
    const { parts, joined } = await recordingOf(folder);
    const { josh } = parts[0]!.takes;
    expect(joined).toMatchObject([{ first: FIRST, second: SECOND, secondKey: "2561" }]);
    // From the end of the first file to the end of the second one's black.
    expect(josh.away).toEqual([{ start: 12 * 24, end: 15 * 24 }]);
    expect(joinedLines(joined)[0]).toMatch(/away for 3\.0 s from 0:12.*--first "2561"/);

    const whole = join(folder, josh.camera!);
    const { stdout } = await run(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v",
        "-show_entries",
        "stream=nb_frames",
        "-of",
        "csv=p=0",
        whole,
      ],
      { deadlineMs: 60_000 },
    );
    expect(Number(stdout)).toBe(20 * 24);
    const colours = await Promise.all(
      [0, 287, 288, 359, 360, 479].map((frame) => colourAt(whole, frame)),
    );
    expect(colours).toEqual(["red", "red", "black", "black", "blue", "blue"]);
    // Both talk in turn, then the silence between the files, then Josh again.
    const seconds = [1, 5, 13, 15.25, 17];
    const heard = (path: string) => Promise.all(seconds.map((second) => pitchAt(path, second)));
    expect(await heard(whole)).toEqual([300, 0, 0, 500, 0]);
    expect(await heard(join(folder, josh.sound!))).toEqual([700, 0, 0, 900, 0]);
    expect(await digestsOf(folder)).toEqual(downloads);
  }, 60_000);

  it("is made once, and again when the owner says the other file came first, which is remembered", async () => {
    const camera = join(folder, (await recordingOf(folder)).parts[0]!.takes.josh.camera!);
    const made = (await stat(camera)).mtimeMs;
    const prepped = join(folder, "yarpod/prep/josh_prepped.mov");
    await writeFile(prepped, "podio made this from the joined take");
    expect((await recordingOf(folder)).parts[0]!.takes.josh.prepped).not.toBeNull();
    expect((await stat(camera)).mtimeMs).toBe(made);

    const swapped = await recordingOf(folder, "2561");
    expect(swapped.joined).toMatchObject([{ first: SECOND, second: FIRST }]);
    expect(swapped.parts[0]!.takes.josh.away).toEqual([{ start: 6 * 24, end: 8 * 24 }]);
    // What podio made of the old order is of no use.
    expect(swapped.parts[0]!.takes.josh.prepped).toBeNull();
    await expect(stat(prepped)).rejects.toThrow(/ENOENT/);
    expect((await recordingOf(folder)).joined).toEqual(swapped.joined);
    await expect(recordingOf(folder, "77")).rejects.toThrow(/--first 77: no file/);
  }, 60_000);

  it("is made again when a file it was made from changes, or what was made is gone", async () => {
    const { josh } = (await recordingOf(folder)).parts[0]!.takes;
    const [camera, sound] = [join(folder, josh.camera!), join(folder, josh.sound!)];
    await writeFile(camera, "cut short");
    await recordingOf(folder);
    expect((await stat(camera)).size).toBeGreaterThan(1000);

    await rm(join(folder, wavOf(FIRST)));
    await rm(join(folder, wavOf(SECOND)));
    expect((await recordingOf(folder)).parts[0]!.takes.josh.sound).toBeNull();
    await expect(stat(sound)).rejects.toThrow(/ENOENT/);
  }, 60_000);

  it("drops what podio made of two files once there is one", async () => {
    await recordingOf(folder);
    const prepped = join(folder, "yarpod/prep/josh_prepped.mov");
    await writeFile(prepped, "podio made this from the joined take");
    await rm(join(folder, SECOND));
    await rm(join(folder, wavOf(SECOND)));
    for (const _start of [1, 2]) {
      const { josh } = (await recordingOf(folder)).parts[0]!.takes;
      expect(josh).toMatchObject({ camera: FIRST, prepped: null, away: [] });
    }
    await expect(stat(prepped)).rejects.toThrow(/ENOENT/);
  }, 60_000);

  it("never removes a take the owner prepared himself", async () => {
    await rm(join(folder, SECOND));
    await rm(join(folder, wavOf(SECOND)));
    await mkdir(join(folder, "joined"));
    await writeFile(join(folder, "joined/josh.json"), "the owner's");
    await writeFile(join(folder, "josh_prepped.mov"), "the owner's");
    expect((await recordingOf(folder)).parts[0]!.takes.josh.prepped).toBe("josh_prepped.mov");
    expect(await readFile(join(folder, "josh_prepped.mov"), "utf8")).toBe("the owner's");
  });

  it("asks which came first when the sound does not say", async () => {
    await ffmpeg("-i", join(scratch, IAN), "-af", "volume=0", "-c:v", "copy", join(folder, IAN));
    await expect(recordingOf(folder)).rejects.toThrow(/--first 2561 or --first 9282/);
    expect((await recordingOf(folder, "9282")).joined).toMatchObject([{ first: FIRST }]);
  }, 60_000);

  it("refuses two files longer than the other host's, and two files of both hosts", async () => {
    const short = ["-t", "15", "-c", "copy", join(folder, IAN)];
    await ffmpeg("-i", join(scratch, IAN), ...short);
    await expect(recordingOf(folder)).rejects.toThrow(
      /0:18 together, longer than.*0:15.*another part/,
    );
    await writeFile(join(folder, IAN.replace("5573", "1")), "another");
    await expect(recordingOf(folder)).rejects.toThrow(/both in two files/);
  }, 60_000);

  it("leaves a recording in one file each as it is", async () => {
    await rm(join(folder, SECOND));
    await rm(join(folder, wavOf(SECOND)));
    const { parts, joined } = await recordingOf(folder);
    expect(joined).toEqual([]);
    expect(parts[0]!.takes.josh).toMatchObject({ camera: FIRST, away: [] });
    expect(await readdir(folder)).not.toContain("yarpod");
  });
});

const PT1 = join(EP31, "pt1");

describe.skipIf(!existsSync(join(PT1, SECOND)))("episode 31 (skipped without its files)", () => {
  // Riverside's second file is black and without colour labels for 30 frames, then has them:
  // a join that builds its filters again there fails.
  it("joins the first seconds of its two files", async () => {
    const excerpt = (name: string, seconds: number) =>
      ffmpeg("-i", join(PT1, name), "-t", String(seconds), "-c", "copy", join(folder, name));
    await Promise.all([
      excerpt(FIRST, 8),
      excerpt(SECOND, 8),
      excerpt(wavOf(FIRST), 8),
      excerpt(wavOf(SECOND), 8),
      excerpt(IAN, 20),
    ]);
    const { josh } = (await recordingOf(folder, "9282")).parts[0]!.takes;
    expect(josh.away).toHaveLength(1);
    const [{ start, end }] = josh.away as [Range];
    // A copy without encoding can keep a few frames more than asked for.
    expect(Math.abs(start - 8 * 24)).toBeLessThanOrEqual(3);
    expect(Math.abs(end - (12 * 24 + 30))).toBeLessThanOrEqual(3);
    const whole = join(folder, josh.camera!);
    expect(await colourAt(whole, end - 1)).toBe("black");
  }, 60_000);
});
