// Exercise the real preview loader and pass changes. The Web Audio stand-in reads the
// request URL out of each chunk so the tests can check the mix as well as the offset.
import { afterEach, expect, it, vi } from "vitest";
import { CHUNK_FRAMES } from "../../src/core/rules.ts";
import { frameToSeconds } from "../../src/core/time.ts";
import { stage } from "./stage.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function studio() {
  const starts: {
    url: string;
    when: number;
    offset: number;
    duration: number;
    stopped: boolean;
  }[] = [];
  const decoded: string[] = [];
  const gate = { wait: Promise.resolve() };
  class Audio {
    destination = {};
    async resume() {}
    async decodeAudioData(bytes: ArrayBuffer) {
      const url = new TextDecoder().decode(bytes);
      decoded.push(url);
      await gate.wait;
      return url;
    }
    createBufferSource() {
      let stopped = false;
      return {
        buffer: "",
        connect() {},
        start(when: number, offset: number, duration: number) {
          starts.push({
            url: this.buffer,
            when,
            offset,
            duration,
            get stopped() {
              return stopped;
            },
          });
        },
        stop() {
          stopped = true;
        },
      };
    }
  }
  vi.stubGlobal("AudioContext", Audio);
  return { ...(await stage()), starts, decoded, gate };
}

it("plays one landing frame, crossing the chunk boundary both ways, with video paused", async () => {
  const { hearing, preview, video, settle, starts } = await studio();
  hearing.seek(CHUNK_FRAMES - 1);
  await settle();
  expect(starts).toEqual([]);
  hearing.step(1);
  await settle();
  expect(preview.frame()).toBe(CHUNK_FRAMES);
  expect(video.paused).toBe(true);
  expect(starts).toMatchObject([
    { url: "/api/chunk/audio/1?rev=1", when: 0, offset: 0, duration: frameToSeconds(1) },
  ]);
  hearing.step(-1);
  await settle();
  expect(starts[0]!.stopped).toBe(true);
  expect(starts[1]).toMatchObject({
    url: "/api/chunk/audio/0?rev=1",
    offset: frameToSeconds(CHUNK_FRAMES - 1),
    duration: frameToSeconds(1),
  });
});

it("shares a held step's decode, plays only the newest offset and stops it on a silent jump", async () => {
  const { hearing, settle, starts, decoded, gate } = await studio();
  const pending = Promise.withResolvers<void>();
  gate.wait = pending.promise;
  hearing.step(1);
  await settle();
  hearing.step(1);
  await settle();
  expect(decoded).toEqual(["/api/chunk/audio/0?rev=1"]);
  pending.resolve();
  await settle();
  expect(starts.map((s) => s.offset)).toEqual([frameToSeconds(2)]);
  hearing.step(1);
  expect(starts[0]!.stopped).toBe(true);
  await settle();
  hearing.seek(20);
  await settle();
  expect(starts.map((s) => s.stopped)).toEqual([true, true]);
  expect(decoded).toHaveLength(1);
});

it("keeps muted and clamped steps silent and cuts a sounding step off on mute", async () => {
  const { hearing, video, settle, starts, decoded } = await studio();
  hearing.step(-1);
  await settle();
  video.muted = true;
  hearing.step(1);
  await settle();
  expect(decoded).toEqual([]);
  video.muted = false;
  hearing.step(1);
  await settle();
  video.muted = true;
  video.dispatchEvent(new Event("volumechange"));
  expect(starts.map((s) => s.stopped)).toEqual([true]);
});

it("waits for the preview of a cold chunk, including a pass with the cut put back", async () => {
  const { hearing, settle, starts } = await studio();
  await hearing.play("uncut");
  hearing.seek(191);
  hearing.step(1);
  await settle();
  expect(starts).toMatchObject([{ url: "/api/without/removed/chunk/audio/4?rev=1", offset: 0 }]);
  hearing.leave();
  expect(starts[0]!.stopped).toBe(true);
});

it("waits for the revised mix while the previous audio at that index is being removed", async () => {
  const { hearing, world, change, starts, settle } = await studio();
  hearing.step(1);
  await settle();
  change();
  world.state = {
    ...world.state,
    timeline: {
      ...world.state.timeline,
      sounds: [
        {
          role: "host",
          decision: null,
          gainDb: 0,
          out: { start: 0, end: 100 },
          source: { kind: "host", host: "josh", part: "b", start: 400 },
        },
      ],
    },
  };
  hearing.revise(true);
  hearing.step(1);
  await settle();
  expect(starts.map((s) => s.url)).toEqual([
    "/api/chunk/audio/0?rev=1",
    "/api/chunk/audio/0?rev=2",
  ]);
});

it.each(["seek", "play", "mute", "revision"] as const)(
  "never plays a late decode after %s",
  async (event) => {
    const { hearing, preview, video, settle, starts, decoded, gate, change } = await studio();
    const pending = Promise.withResolvers<void>();
    gate.wait = pending.promise;
    hearing.step(1);
    await settle();
    expect(decoded).toHaveLength(1);
    switch (event) {
      case "seek":
        hearing.seek(40);
        break;
      case "play":
        preview.play();
        break;
      case "mute":
        video.muted = true;
        video.dispatchEvent(new Event("volumechange"));
        video.muted = false;
        break;
      case "revision":
        change();
        hearing.revise(true);
        break;
    }
    pending.resolve();
    await settle();
    expect(starts).toEqual([]);
  },
);

it("reports a failed decode and retries on a new step without breaking playback", async () => {
  const { hearing, preview, world, settle, starts, gate, decoded } = await studio();
  const pending = Promise.withResolvers<void>();
  gate.wait = pending.promise;
  hearing.step(1);
  await settle();
  expect(decoded).toHaveLength(1);
  pending.reject(Error("bad audio"));
  await settle();
  expect(world.problems).toEqual(["Frame sound: bad audio"]);
  gate.wait = Promise.resolve();
  hearing.step(1);
  await settle();
  expect(starts).toHaveLength(1);
  expect(world.problems.at(-1)).toBe("");
  preview.play();
  expect(preview.rate).toBe(1);
});

it("discards a failed decode even when a jump canceled the step", async () => {
  const { hearing, world, settle, starts, gate } = await studio();
  const pending = Promise.withResolvers<void>();
  gate.wait = pending.promise;
  hearing.step(1);
  await settle();
  hearing.seek(20);
  pending.reject(Error("abandoned"));
  await settle();
  gate.wait = Promise.resolve();
  hearing.step(1);
  await settle();
  expect(starts.map((s) => s.offset)).toEqual([frameToSeconds(21)]);
  expect(world.problems).toEqual([]);
});
