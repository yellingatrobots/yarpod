// Goal: a generated video is measured on the timeline's clock: its length is
// its duration times 24, rounded down, whatever its own frame rate, and the
// renderer gets that many frames out of it.
// Method: `videoOfProbe` on what ffprobe prints; a real 30 fps, 8 second file
// made by ffmpeg in a scratch folder, measured by the real ffprobe and then
// rendered whole by the real renderer; and a file made of two encodes of
// different sizes, which is refused.
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { range } from "../../src/core/time.ts";
import type { Timeline } from "../../src/core/types.ts";
import { renderChunk } from "../../src/render/index.ts";
import { probeVideo, videoOfProbe } from "../../src/server/probe.ts";
import { episode, tempDir } from "./helpers.ts";

const FFMPEG_DEADLINE_MS = 60_000;

function run(program: string, args: readonly string[]): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      program,
      [...args],
      { timeout: FFMPEG_DEADLINE_MS, killSignal: "SIGKILL" },
      (error, stdout, stderr) => {
        if (error !== null) fail(new Error(`${program}: ${stderr.trim() || error.message}`));
        else done(stdout);
      },
    );
  });
}

const picture = (fields: Record<string, unknown>) => ({
  streams: [{ codec_type: "video", width: 1280, height: 720, ...fields }],
});

describe("videoOfProbe", () => {
  it("counts frames at 24 a second, not the file's own", () => {
    // Eight seconds at 30 fps: 240 frames of its own.
    const probed = picture({ nb_frames: "240", duration_ts: 122_880, time_base: "1/15360" });
    expect(videoOfProbe("/x/wan.mp4", probed)).toEqual({
      path: "/x/wan.mp4",
      frames: 192,
      width: 1280,
      height: 720,
      hasVideo: true,
      hasAudio: false,
    });
  });

  it("rounds down, and keeps a 24 fps file's own count", () => {
    const at24 = picture({ nb_frames: "193", duration_ts: 98_816, time_base: "1/12288" });
    expect(videoOfProbe("/x/a.mp4", at24).frames).toBe(193);
    // 8.04 s at 25 fps: 192.96 frames.
    const at25 = picture({ nb_frames: "201", duration_ts: 8040, time_base: "1/1000" });
    expect(videoOfProbe("/x/b.mp4", at25).frames).toBe(192);
  });

  it("refuses a picture whose length it cannot tell", () => {
    for (const fields of [
      { nb_frames: "240" },
      { duration_ts: 100, time_base: "1/0" },
      { duration_ts: "100", time_base: "1/1000" },
      { duration_ts: -1, time_base: "1/1000" },
      { duration_ts: 100 },
    ]) {
      expect(() => videoOfProbe("/x/c.mp4", picture(fields)), JSON.stringify(fields)).toThrow(
        "/x/c.mp4: its picture has no length",
      );
    }
    expect(() =>
      videoOfProbe("/x/d.mp4", picture({ duration_ts: 10, time_base: "1/1000" })),
    ).toThrow("/x/d.mp4: its picture is shorter than one frame");
  });
});

describe("a real 30 fps, 8 second video", () => {
  it("measures 192 frames and renders as 192 frames", { timeout: 120_000 }, async () => {
    const dir = await tempDir("probe");
    const file = join(dir, "wan.mp4");
    await run("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1280x720:rate=30:duration=8",
      "-pix_fmt",
      "yuv420p",
      file,
    ]);
    const own = await run("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=nb_frames,r_frame_rate",
      "-of",
      "csv=p=0",
      file,
    ]);
    expect(own.trim()).toBe("30/1,240");

    const media = await probeVideo(file);
    expect(media).toEqual({
      path: file,
      frames: 192,
      width: 1280,
      height: 720,
      hasVideo: true,
      hasAudio: false,
    });

    // The whole of it as a slot's video: the renderer refuses output of another length.
    const timeline: Timeline = {
      frames: media.frames,
      shots: [
        {
          out: range(0, media.frames),
          source: { kind: "clip", media, start: 0 },
          decision: null,
        },
      ],
      sounds: [],
      markers: [],
    };
    const chunk = await renderChunk(
      episode,
      timeline,
      { range: range(0, media.frames), kind: "video", quality: "preview" },
      await tempDir("probe-cache"),
    );
    const rendered = await run("ffprobe", [
      "-v",
      "error",
      "-count_frames",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=nb_read_frames",
      "-of",
      "csv=p=0",
      chunk.path,
    ]);
    expect(rendered.trim()).toBe("192");
  });
});

describe("a video whose picture changes size part way through", () => {
  it("is refused when it is measured", { timeout: 120_000 }, async () => {
    const dir = await tempDir("probe-unsteady");
    const encode = (size: string, name: string) =>
      run(
        "ffmpeg",
        ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=24:duration=1`].concat([
          "-pix_fmt",
          "yuv420p",
          join(dir, name),
        ]),
      );
    await Promise.all([encode("160x90", "small.mp4"), encode("320x180", "large.mp4")]);
    await writeFile(join(dir, "list.txt"), "file 'small.mp4'\nfile 'large.mp4'\n");
    const file = join(dir, "both.mp4");
    const joined = ["-v", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt")];
    await run("ffmpeg", [...joined, "-c", "copy", file]);

    await expect(probeVideo(file)).rejects.toThrow(
      `${file}: its picture changes size at 1.000 s, from 160x90 to 320x180. ` +
        "yarpod needs one size and pixel format throughout: re-encode the file and start again.",
    );
    // Each half alone is a video like any other.
    expect((await probeVideo(join(dir, "small.mp4"))).frames).toBe(24);
    expect((await probeVideo(join(dir, "large.mp4"))).frames).toBe(24);
  });
});
