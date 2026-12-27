// Goal: a chunk request asks the renderer for the right stretch of the current
// timeline, once, and serves the file it names.
// Method: a stand-in renderer that records what it was asked, real HTTP.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChunkRequest } from "../../src/core/types.ts";
import {
  getJson,
  postJson,
  show,
  startServer,
  type Harness,
  type HarnessOptions,
} from "./helpers.ts";

let open: Harness[] = [];
async function server(options?: HarnessOptions): Promise<Harness> {
  const harness = await startServer(options);
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

describe("chunks", () => {
  it("asks the renderer for 48 frames of preview and serves the file", async () => {
    const harness = await server({ showFrames: 100 });
    const video = await fetch(`${harness.url}/api/chunk/video/1?rev=0`);
    expect(video.status).toBe(200);
    expect(video.headers.get("content-type")).toBe("video/mp4");
    expect(video.headers.get("x-render-ms")).toBe("12");
    expect(await video.text()).toBe("video 48..96");

    const audio = await fetch(`${harness.url}/api/chunk/audio/0`);
    expect(audio.headers.get("content-type")).toBe("audio/mp4");
    expect(await audio.text()).toBe("audio 0..48");

    expect(harness.calls.chunks.map((call) => call.request)).toEqual<ChunkRequest[]>([
      { range: { start: 48, end: 96 }, kind: "video", quality: "preview" },
      { range: { start: 0, end: 48 }, kind: "audio", quality: "preview" },
    ]);
    expect(harness.calls.chunks[0]!.timeline.frames).toBe(100);
  });

  it("asks for a short last chunk and answers 404 past the end", async () => {
    const harness = await server({ showFrames: 100 });
    const last = await fetch(`${harness.url}/api/chunk/video/2`);
    expect(last.status).toBe(200);
    expect(await last.text()).toBe("video 96..100");
    expect(harness.calls.chunks[0]!.request.range).toEqual({ start: 96, end: 100 });

    for (const path of ["/api/chunk/video/3", "/api/chunk/audio/3", "/api/chunk/audio/999999"]) {
      const past = await getJson(`${harness.url}${path}`);
      expect(past.status, path).toBe(404);
      expect(typeof (past.body as { error: unknown }).error).toBe("string");
    }
    expect(harness.calls.chunks).toHaveLength(1);
  });

  it("has no chunk past a show that ends on a chunk boundary", async () => {
    const harness = await server({ showFrames: 96 });
    const last = await fetch(`${harness.url}/api/chunk/audio/1`);
    expect(await last.text()).toBe("audio 48..96");
    expect((await getJson(`${harness.url}/api/chunk/audio/2`)).status).toBe(404);
  });

  it("answers 404 to a chunk that is not a number or a kind", async () => {
    const harness = await server();
    for (const path of ["/api/chunk/video/-1", "/api/chunk/video/1.5", "/api/chunk/still/0"]) {
      expect((await getJson(`${harness.url}${path}`)).status, path).toBe(404);
    }
    expect(harness.calls.chunks).toEqual([]);
  });

  it("renders once for requests that arrive while the chunk renders", async () => {
    let renders = 0;
    let finish: () => void = () => {};
    const rendered = new Promise<void>((done) => (finish = done));
    const harness = await server({
      overrides: {
        renderChunk: async (_episode, _timeline, request, dir) => {
          renders += 1;
          await rendered;
          const path = join(dir, `shared-${request.kind}`);
          await writeFile(path, `rendered ${renders}`);
          return { path, renderMs: 250 };
        },
      },
    });
    const url = `${harness.url}/api/chunk/video/0`;
    const pending = [fetch(url), fetch(url), fetch(url)];
    // The audio of the same chunk is a different render.
    const audio = fetch(`${harness.url}/api/chunk/audio/0`);
    while (renders < 2) await new Promise((tick) => setTimeout(tick, 5));
    await new Promise((tick) => setTimeout(tick, 50));
    expect(renders).toBe(2);
    finish();
    const answers = await Promise.all(pending);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(answers.map((answer) => answer.headers.get("x-render-ms"))).toEqual([
      "250",
      "250",
      "250",
    ]);
    expect((await audio).status).toBe(200);
    expect(renders).toBe(2);

    // Once it has finished, the next request asks the renderer again: the cache is the renderer's.
    await fetch(url);
    expect(renders).toBe(3);
  });

  it("renders from the timeline of the current revision", async () => {
    const harness = await server({ showFrames: 100 });
    await fetch(`${harness.url}/api/chunk/video/0`);
    await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [{ op: "put", decision: show(0, 30) }],
    });
    const short = await fetch(`${harness.url}/api/chunk/video/0`);
    expect(await short.text()).toBe("video 0..30");
    expect((await getJson(`${harness.url}/api/chunk/video/1`)).status).toBe(404);
    expect(harness.calls.chunks.map((call) => call.timeline.frames)).toEqual([100, 30]);
  });

  it("answers 500 with the renderer's message when a render fails", async () => {
    const harness = await server({
      overrides: { renderChunk: () => Promise.reject(new Error("ffmpeg exited with 1")) },
    });
    const failed = await getJson(`${harness.url}/api/chunk/video/0`);
    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({ error: "ffmpeg exited with 1" });
    expect(harness.calls.log.join("\n")).toContain("ffmpeg exited with 1");
  });

  it("serves a still of an output frame, 320 wide unless told", async () => {
    const harness = await server({ showFrames: 100 });
    const still = await fetch(`${harness.url}/api/frame?out=99`);
    expect(still.status).toBe(200);
    expect(still.headers.get("content-type")).toBe("image/jpeg");
    expect(await still.text()).toBe("jpeg 99 320");
    await fetch(`${harness.url}/api/frame?out=0&width=640`);
    expect(harness.calls.stills).toEqual([
      { out: 99, width: 320 },
      { out: 0, width: 640 },
    ]);

    expect((await getJson(`${harness.url}/api/frame?out=100`)).status).toBe(404);
    for (const query of ["", "out=x", "out=-1", "out=1&width=0", "out=1&width=5000"]) {
      expect((await getJson(`${harness.url}/api/frame?${query}`)).status, query).toBe(400);
    }
    expect(harness.calls.stills).toHaveLength(2);
  });

  it("serves a frame of a share as it was recorded, and 404 for one there is not", async () => {
    const harness = await server();
    const asked = (query: string) => fetch(`${harness.url}/api/share?${query}`);
    const frame = await asked("part=pt1&share=screenshare1&frame=12");
    expect(frame.headers.get("content-type")).toBe("image/jpeg");
    expect(await frame.text()).toMatch(/^jpeg of .+ at 12$/);
    for (const query of [
      "part=pt2&share=screenshare1&frame=12",
      "part=pt1&share=other&frame=12",
      "part=pt1&share=screenshare1&frame=9999999",
    ])
      expect((await asked(query)).status, query).toBe(404);
    expect((await asked("part=pt1&share=screenshare1")).status).toBe(400);
  });
});
