// Goal: a share is rendered where the page shows it while it is dragged, and the name of a
// coding episode is on the sign, whole and as it was typed.
// Method: render frames of made and of real pictures, and measure where the light is.
import { fc, test } from "@fast-check/vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { hostsArea, placeShare, plainShare, shareArea, withView } from "../../src/core/share.ts";
import { range } from "../../src/core/time.ts";
import type { Episode, ShareLayout, Timeline } from "../../src/core/types.ts";
import { renderShare, renderStill } from "../../src/render/index.ts";
import { viewedShare } from "../../src/render/layout.ts";
import { planChunk } from "../../src/render/plan.ts";
import { escaped, signLines } from "../../src/render/sign.ts";
import { aView } from "../core/scenario.ts";
import { LIBRARY } from "../recordings.ts";
import { raw, share } from "./fixtures.ts";

const timeout = 120_000;
async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-placed-"));
  onTestFinished(() => rm(dir, { recursive: true }));
  return dir;
}
function ffmpeg(args: string[]) {
  return execFileSync("ffmpeg", ["-v", "error", "-y", ...args], {
    timeout: 30_000,
    maxBuffer: 1e8,
  });
}
const gray = (path: string) =>
  ffmpeg(["-i", path, "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"]);

/** A layout of one share, over 48 frames. */
function shown(layout: ShareLayout): Timeline {
  const timeline = share("overlay");
  const [shot] = timeline.shots;
  const source = { kind: "hosts", part: "pt1", start: 0, layout } as const;
  return { ...timeline, shots: [{ ...shot!, source }] };
}

test.prop([
  fc.record({
    width: fc.integer({ min: 240, max: 4000 }),
    height: fc.integer({ min: 240, max: 4000 }),
  }),
  fc.constantFrom("overlay", "rail", "shelf", "loupe"),
  aView,
])("what is read of a share is in it, and what is drawn is in its area", (size, preset, view) => {
  const media = { path: "/s.mp4", frames: 9, hasVideo: true, hasAudio: false, ...size };
  const filter = viewedShare(media, { ...plainShare("s"), preset }, view);
  const [cw, ch, cx, cy] = /^crop=(\d+):(\d+):(\d+):(\d+),/.exec(filter)!.slice(1).map(Number);
  expect(cx! + cw!).toBeLessThanOrEqual(size.width);
  expect(cy! + ch!).toBeLessThanOrEqual(size.height);
  const area = shareArea(preset);
  const [w, h] = /scale=(\d+):(\d+):/.exec(filter)!.slice(1).map(Number);
  const [x, y] = /pad=1280:720:(\d+):(\d+):/.exec(filter)!.slice(1).map(Number);
  for (const value of [cw, ch, w, h]) expect(value! % 2 === 0 && value! >= 2).toBe(true);
  expect(x).toBeGreaterThanOrEqual(area.x);
  expect(y).toBeGreaterThanOrEqual(area.y);
  expect(x! + w!).toBeLessThanOrEqual(area.x + area.width);
  expect(y! + h!).toBeLessThanOrEqual(area.y + area.height);
  // No strip is left open at an edge that the share reaches.
  const at = placeShare(size, preset, view);
  if (at.x <= area.x && at.x + at.width >= area.x + area.width) expect(w).toBe(area.width);
  if (at.y <= area.y && at.y + at.height >= area.y + area.height) expect(h).toBe(area.height);
});

it("leaves the command of a share without a view as it was", () => {
  const episode = raw("/library");
  const request = { range: range(0, 48), kind: "video", quality: "preview" } as const;
  const command = planChunk(episode, share("overlay"), request).args.join(" ");
  expect(command).toContain(
    "scale=1280:720:force_original_aspect_ratio=increase:force_divisible_by=2:reset_sar=1," +
      "crop=1280:720,drawbox=x=934:y=514:w=324:h=184:color=0x101014:t=2[f1]",
  );
});

describe("with ffmpeg", () => {
  it("draws a mark of the share where the geometry has it", { timeout }, async () => {
    const dir = await scratch();
    const path = join(dir, "share.mp4");
    const [size, mark] = [
      { width: 1920, height: 970 },
      { x: 1200, y: 300, side: 40 },
    ];
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      `color=black:s=${size.width}x${size.height}:r=24`,
      "-vf",
      `drawbox=x=${mark.x}:y=${mark.y}:w=${mark.side}:h=${mark.side}:color=white:t=fill`,
      "-frames:v",
      "60",
      "-pix_fmt",
      "yuv420p",
      path,
    ]);
    const camera = join(dir, "camera.mp4");
    ffmpeg(["-f", "lavfi", "-i", "color=black:s=1280x720:r=24", "-frames:v", "60", camera]);
    const base = raw("/library");
    const part = base.parts[0]!;
    const take = (host: "josh" | "ian") => {
      return { ...part.takes[host], media: { ...part.takes[host].media, path: camera } };
    };
    const episode: Episode = {
      ...base,
      parts: [
        {
          ...part,
          takes: { josh: take("josh"), ian: take("ian") },
          shares: [{ ...part.shares[0]!, media: { ...part.shares[0]!.media, ...size, path } }],
        },
      ],
    };
    for (const [preset, view] of [
      ["overlay", { zoom: 1, x: 0, y: 0.5 }],
      ["overlay", { zoom: 0.898, x: 0.5, y: 0 }],
      ["overlay", { zoom: 2.5, x: 0.7, y: 0.2 }],
      ["rail", { zoom: 1.6, x: 0.9, y: 0.1 }],
      ["shelf", { zoom: 1, x: 0, y: 1 }],
    ] as const) {
      const layout = withView({ ...plainShare("terminal"), preset }, view);
      const { path: still } = await renderStill(episode, shown(layout), 0, 1280, dir);
      const pixels = gray(still);
      const [xs, ys]: [number[], number[]] = [[], []];
      const hosts = hostsArea(layout);
      for (let y = 0; y < 720; y += 1)
        for (let x = 0; x < 1280; x += 1) {
          const isHost =
            x >= hosts.x && x < hosts.x + hosts.width && y >= hosts.y && y < hosts.y + hosts.height;
          if (pixels[y * 1280 + x]! > 128 && !isHost) {
            xs.push(x);
            ys.push(y);
          }
        }
      const at = placeShare(size, preset, view);
      const scale = at.width / size.width;
      const centre = (values: number[]) => (Math.min(...values) + Math.max(...values) + 1) / 2;
      const middle = mark.side / 2;
      expect(Math.abs(centre(xs) - (at.x + (mark.x + middle) * scale))).toBeLessThan(3);
      expect(Math.abs(centre(ys) - (at.y + (mark.y + middle) * scale))).toBeLessThan(3);
    }
    const whole = await renderShare({ ...part.shares[0]!.media, ...size, path }, 5, dir);
    expect(gray(whole.path)).toHaveLength(size.width * size.height);
  });

  it("draws every character of a name as it was typed", { timeout }, async () => {
    const dir = await scratch();
    const name = `100% [a]:\\b, 'c'; "d" = {e} %{pts} \\n -f`;
    const textFile = join(dir, "name.txt");
    await writeFile(textFile, name);
    const draw = (text: string) =>
      ffmpeg([
        "-f",
        "lavfi",
        "-i",
        "color=black:s=1200x100",
        "-filter_complex",
        `[0:v]drawtext=${text}:expansion=none:fontsize=30:fontcolor=white`,
        "-frames:v",
        "1",
        "-pix_fmt",
        "gray",
        "-f",
        "rawvideo",
        "pipe:1",
      ]);
    const typed = draw(`text=${escaped(name)}`);
    expect(typed.some((value) => value > 128)).toBe(true);
    expect(typed.equals(draw(`textfile=${escaped(textFile)}`))).toBe(true);
  });

  const coding = raw(LIBRARY).assets.codingOpening!;
  const credits = (text: string): Timeline => ({
    frames: 647,
    sounds: [],
    markers: [],
    shots: [
      {
        out: range(0, 647),
        decision: "opening",
        source: {
          kind: "clip",
          media: coding,
          start: 0,
          sign: { text, range: { start: 466, end: 636 } },
        },
      },
    ],
  });
  it("puts the name on the sign and nowhere else, until the fade", { timeout }, async (context) => {
    if (!existsSync(coding.path)) context.skip(`missing ${coding.path}`);
    const dir = await scratch();
    const plain = credits("");
    const without = {
      ...plain,
      shots: [{ ...plain.shots[0]!, source: { kind: "clip", media: coding, start: 0 } as const }],
    };
    const still = async (timeline: Timeline, out: number) =>
      gray((await renderStill(raw(LIBRARY), timeline, out, 1280, dir)).path);
    /** The box of what differs clearly from the credits without a name; null when nothing does. */
    async function lit(name: string, out: number) {
      const [named, empty] = [await still(credits(name), out), await still(without, out)];
      const box = { left: 1280, right: 0, top: 720, bottom: 0, most: 0 };
      for (let i = 0; i < named.length; i += 1) {
        const difference = Math.abs(named[i]! - empty[i]!);
        if (difference < 60) continue;
        const [x, y] = [i % 1280, Math.floor(i / 1280)];
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
        box.most = Math.max(box.most, difference);
      }
      return box.most === 0 ? null : box;
    }
    const longest =
      "Wwwwwwwwwwwwwwwwwww mmmmmmmmmmmmmmmmmmm wwwwwwwwwwwwwwwwwww MMMMMMMMMMMMMMMMMMMM";
    expect(longest).toHaveLength(80);
    for (const name of ["Big Pickling a Homepage", "X", longest, "W".repeat(80)]) {
      const box = (await lit(name, 528))!;
      expect(box.left).toBeGreaterThan(264 + 15);
      expect(box.right).toBeLessThan(264 + 778 - 15);
      expect(box.top).toBeGreaterThan(234 + 15);
      expect(box.bottom).toBeLessThan(234 + 292 - 15);
      expect(Math.abs((box.left + box.right) / 2 - (264 + 778 / 2))).toBeLessThan(4);
    }
    expect(await lit("Big Pickling", 465)).toBeNull();
    expect(await lit("Big Pickling", 466)).not.toBeNull();
    expect(await lit("Big Pickling", 634)).toBeNull();
  });
});

it("sets a name on one line, or on two where it is larger so", () => {
  expect(signLines("Big Pickling a Homepage")).toEqual({
    lines: ["Today’s Episode:", "Big Pickling a Homepage"],
    size: 50,
  });
  const { lines, size } = signLines("Rewriting the whole podcast editor in one night");
  expect(lines).toHaveLength(3);
  expect(lines.slice(1).join(" ")).toBe("Rewriting the whole podcast editor in one night");
  expect(size).toBeGreaterThan(35);
});
