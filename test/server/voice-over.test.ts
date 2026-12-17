// Goal: the voice-over routes of `docs/design/api.md`: a recording starts,
// stops, is prepared and lands in its slot as a new, logged revision; one
// recording at a time; a recording left running is stopped at the limit and
// not placed; a voice-over is removed.
// Method: real HTTP over the real `openVoice`, with a stand-in for podio that
// records its arguments, writes a short WAV when it reads `q`, and "prepares"
// by copying. The prepared file is measured by the real ffprobe.
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { devicesOf, openVoice, preppedPathOf, soundOfProbe } from "../../src/server/voice.ts";
import {
  getJson,
  jobEnd,
  postJson,
  segment,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

/** 24 100 samples at 48 kHz: 12.05 frames, so 12 when rounded down. */
const SAMPLES = 24_100;

const PODIO = `
import { appendFileSync, copyFileSync, existsSync, writeFileSync } from "node:fs";
const [command, ...args] = process.argv.slice(2);
appendFileSync(new URL("./calls.jsonl", import.meta.url), JSON.stringify([command, ...args]) + "\\n");
function wav(samples) {
  const data = Buffer.alloc(samples * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(48000, 24); head.writeUInt32LE(96000, 28); head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
if (command === "devices") {
  console.error("capture devices (openal):");
  console.log("*  0  Desk Microphone\\n   1  Raw Mic Device (do not use)");
} else if (command === "bumper") {
  if (args.includes("broken")) { console.error("no such device"); process.exit(2); }
  if (existsSync(args[0])) { console.error("already here"); process.exit(1); }
  let heard = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (text) => {
    heard += text;
    if (heard !== "q\\n") return;
    writeFileSync(args[0], wav(${SAMPLES}));
    process.exit(0);
  });
} else if (command === "prep") {
  copyFileSync(args[0], args[0].replace(/\\.wav$/, "_prepped.wav"));
} else {
  process.exit(64);
}
`;

interface Rig {
  readonly harness: Harness;
  /** The argument lists the stand-in podio was run with. */
  readonly calls: () => Promise<string[][]>;
}

/** A server with one segment, over a stand-in podio. */
async function rig(limitMs = 60_000): Promise<Rig> {
  const dir = await tempDir("podio");
  const program = join(dir, "podio.mjs");
  await writeFile(program, PODIO);
  const voice = openVoice({ command: [process.execPath, program], limitMs });
  const harness = await startServer({ overrides: { voice } });
  open.push(harness);
  const added = await postJson(`${harness.url}/api/decisions`, {
    revision: 0,
    ops: [{ op: "put", decision: segment("seg-1", 30, "The Tax Audit!") }],
  });
  expect(added.status).toBe(200);
  return {
    harness,
    calls: async () =>
      (await readFile(join(dir, "calls.jsonl"), "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as string[]),
  };
}

const slotUrl = (harness: Harness, id = "seg-1") => `${harness.url}/api/slots/${id}/voice-over`;

async function remove(url: string): Promise<{ status: number; body: any }> {
  const response = await fetch(url, { method: "DELETE" });
  return { status: response.status, body: await response.json() };
}

function voiceOverOf(state: any): any {
  return state.decisions.find((decision: any) => decision.id === "seg-1").slot.voiceOver;
}

describe("voice-over", () => {
  it("lists podio's microphones", async () => {
    const { harness } = await rig();
    expect(await getJson(`${harness.url}/api/devices`)).toEqual({
      status: 200,
      body: [
        { id: "0", name: "Desk Microphone" },
        { id: "1", name: "Raw Mic Device (do not use)" },
      ],
    });
  });

  it("refuses a microphone name no program can be given, and records again afterwards", async () => {
    const { harness, calls } = await rig();
    const bad = await postJson(`${slotUrl(harness)}/start`, { device: "Desk\u0000Microphone" });
    expect(bad).toEqual({ status: 400, body: { error: "device holds a NUL character" } });
    const started = await postJson(`${slotUrl(harness)}/start`, {});
    expect(started).toEqual({ status: 200, body: { job: "voice-over-1" } });
    expect((await postJson(`${slotUrl(harness)}/stop`, {})).status).toBe(200);
    expect((await calls()).filter(([command]) => command === "bumper")).toHaveLength(1);
  });

  it("is idle again when a recording could not be started at all", async () => {
    // A podio that ends at once: all that matters is whether it is started.
    const real = openVoice({ command: [process.execPath, "--eval", ""] });
    let refusals = 1;
    const voice = {
      ...real,
      record: (out: string, device: string | undefined) => {
        if (refusals > 0) {
          refusals -= 1;
          throw new TypeError("The argument 'args[3]' must be a string without null bytes");
        }
        return real.record(out, device);
      },
    };
    const harness = await startServer({ overrides: { voice } });
    open.push(harness);
    const added = await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [{ op: "put", decision: segment("seg-1", 30, "The Tax Audit!") }],
    });
    expect(added.status).toBe(200);
    expect((await postJson(`${slotUrl(harness)}/start`, {})).status).toBe(500);
    // Not 409: the failed start left nothing recording.
    const again = await postJson(`${slotUrl(harness)}/start`, {});
    expect(again).toEqual({ status: 200, body: { job: "voice-over-1" } });
  });

  it("records, stops, prepares and places the voice-over as a new revision", async () => {
    const { harness, calls } = await rig();
    const started = await postJson(`${slotUrl(harness)}/start`, { device: "1" });
    expect(started).toEqual({ status: 200, body: { job: "voice-over-1" } });

    const second = await postJson(`${slotUrl(harness)}/start`, {});
    expect(second.status).toBe(409);
    expect((await postJson(`${slotUrl(harness, "other")}/stop`, {})).status).toBe(409);

    const stopped = await postJson(`${slotUrl(harness)}/stop`, {});
    expect(stopped.status).toBe(200);
    expect(stopped.body.revision).toBe(2);
    const voiceOver = voiceOverOf(stopped.body);
    const folder = join(harness.stateDir, "generated", "voice-over");
    expect(voiceOver).toEqual({
      path: expect.stringMatching(/the_tax_audit_prepped\.wav$/),
      frames: 12,
      width: 0,
      height: 0,
      hasVideo: false,
      hasAudio: true,
    });
    expect(dirname(dirname(voiceOver.path))).toBe(folder);
    expect((await stat(voiceOver.path)).size).toBe(44 + SAMPLES * 2);

    const raw = join(dirname(voiceOver.path), "the_tax_audit.wav");
    expect(await calls()).toEqual([
      ["bumper", raw, "--device", "1"],
      ["prep", raw, "--rig", "josh", "--no-bleep"],
    ]);
    const job = await jobEnd(harness, "voice-over-1");
    expect(job).toMatchObject({ kind: "voice-over", state: "done", result: { media: voiceOver } });

    // Through the same path as any change: the log has it, and a restart reads it.
    const log = (await readFile(join(harness.stateDir, "events.jsonl"), "utf8")).trim().split("\n");
    expect(JSON.parse(log.at(-2)!)).toMatchObject({
      type: "change",
      revision: 2,
      ops: [{ op: "put", decision: { id: "seg-1", slot: { voiceOver } } }],
    });
    // And after it, the line that says which file was placed where.
    expect(JSON.parse(log.at(-1)!)).toEqual({
      time: expect.any(String),
      type: "voice-over",
      slot: "seg-1",
      file: voiceOver.path,
    });
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(stopped.body);

    // Nothing is recording now.
    expect((await postJson(`${slotUrl(harness)}/stop`, {})).status).toBe(409);
  });

  it("refuses a slot that is not there, and a device that reads as an option", async () => {
    const { harness } = await rig();
    expect((await postJson(`${slotUrl(harness, "nope")}/start`, {})).status).toBe(404);
    expect((await postJson(`${slotUrl(harness)}/start`, { device: "--force" })).status).toBe(400);
    // Neither left a recording behind.
    expect((await postJson(`${slotUrl(harness)}/stop`, {})).status).toBe(409);
  });

  it("stops a recording left running at the limit, and does not place it", async () => {
    const { harness, calls } = await rig(150);
    const started = await postJson(`${slotUrl(harness)}/start`, {});
    expect(started.status).toBe(200);
    const job = await jobEnd(harness, started.body.job);
    expect(job.state).toBe("failed");
    expect(job.message).toMatch(/passed its limit of 0\.15 s and was stopped; it was not placed/);

    // podio was told to stop and wrote what it had; the decisions are as they were.
    const raw = (await calls())[0]![1]!;
    expect(basename(raw)).toBe("the_tax_audit.wav");
    expect((await stat(raw)).size).toBeGreaterThan(44);
    expect(job.message).toContain(raw);
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(1);
    expect(voiceOverOf(state)).toBeNull();
    expect((await calls()).map(([command]) => command)).toEqual(["bumper"]);

    // The microphone is free again.
    expect((await postJson(`${slotUrl(harness)}/stop`, {})).status).toBe(409);
    expect((await postJson(`${slotUrl(harness)}/start`, {})).status).toBe(200);
    expect((await postJson(`${slotUrl(harness)}/stop`, {})).status).toBe(200);
  });

  it("fails the job when podio ends by itself, and frees the microphone", async () => {
    const { harness } = await rig();
    const started = await postJson(`${slotUrl(harness)}/start`, { device: "broken" });
    const job = await jobEnd(harness, started.body.job);
    expect(job).toMatchObject({
      state: "failed",
      message: "podio bumper failed (2): no such device",
    });
    expect((await postJson(`${slotUrl(harness)}/start`, {})).status).toBe(200);
  });

  it("removes a voice-over as a new revision, and has nothing to remove twice", async () => {
    const { harness } = await rig();
    await postJson(`${slotUrl(harness)}/start`, {});
    const placed = await postJson(`${slotUrl(harness)}/stop`, {});
    const path = voiceOverOf(placed.body).path;

    const removed = await remove(slotUrl(harness));
    expect(removed.status).toBe(200);
    expect(removed.body.revision).toBe(placed.body.revision + 1);
    expect(voiceOverOf(removed.body)).toBeNull();
    // The recording itself stays: the log still names it.
    expect((await stat(path)).isFile()).toBe(true);

    expect((await remove(slotUrl(harness))).status).toBe(404);
    expect((await remove(slotUrl(harness, "nope"))).status).toBe(404);
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(removed.body);
  });
});

describe("what podio and ffprobe print", () => {
  it("reads the devices from `podio devices` as this machine printed it", () => {
    const printed =
      "   0  MacBook Pro J316 Microphone\n" +
      "   1  Raw Mic Device (do not use)\n" +
      "* 12  Monitor of MacBook Pro J316 Speakers\n";
    expect(devicesOf(printed)).toEqual([
      { id: "0", name: "MacBook Pro J316 Microphone" },
      { id: "1", name: "Raw Mic Device (do not use)" },
      { id: "12", name: "Monitor of MacBook Pro J316 Speakers" },
    ]);
    expect(devicesOf("capture devices (openal):\n\n")).toEqual([]);
  });

  it("names the prepared file as podio does", () => {
    expect(preppedPathOf("/a/b/line.wav")).toBe("/a/b/line_prepped.wav");
  });

  it("measures sound in whole frames, rounded down, and refuses what is not a voice-over", () => {
    const sound = (ticks: number) => ({
      streams: [{ codec_type: "audio", duration_ts: ticks, time_base: "1/48000" }],
    });
    expect(soundOfProbe("/v.wav", sound(47_999))).toEqual({
      path: "/v.wav",
      frames: 23,
      width: 0,
      height: 0,
      hasVideo: false,
      hasAudio: true,
    });
    expect(soundOfProbe("/v.wav", sound(48_000)).frames).toBe(24);
    expect(() => soundOfProbe("/v.wav", sound(1999))).toThrow("shorter than one frame");
    expect(() => soundOfProbe("/v.wav", { streams: [] })).toThrow("no sound");
    expect(() =>
      soundOfProbe("/v.wav", { streams: [{ codec_type: "video" }, ...sound(48_000).streams] }),
    ).toThrow("has one");
    expect(() => soundOfProbe("/v.wav", { streams: [{ codec_type: "audio" }] })).toThrow(
      "no length",
    );
  });
});
