// Goal: the voice-over routes of `docs/design/api.md`: a recording starts,
// stops and lands in its slot as the microphone gave it, in a new, logged
// revision; one
// recording at a time; a recording left running is stopped at the limit and
// not placed; a voice-over is removed.
// Method: real HTTP over the real `openVoice`, with a stand-in for podio that
// records its arguments and writes a short WAV when it reads `q`. The
// recording is measured by the real ffprobe. Asked for the speech of a file,
// it finds none, as podio does in a WAV of silence, or some when a file named
// `speaks` is beside it.
//
// Finalize, on the same stand-in: a `prep` with bleeping writes the second
// file and a manifest, as podio does. A file named `hold` beside the stand-in
// keeps it from ending, so a test can change the slot while the job runs; one
// named `fail` makes it leave its files half made and fail. It refuses to
// start over files of an earlier run, which the real podio would write over:
// that is how a test sees that each run has names of its own. One named `short` makes
// it give back half the recording, which the real podio never does.
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionError, derive, parseDecisions } from "../../src/core/index.ts";
import type { AppDeps } from "../../src/server/app.ts";
import { isInside } from "../../src/server/files.ts";
import {
  devicesOf,
  openVoice,
  preppedPathOf,
  rawPathOf,
  recordingNameOf,
  soundOfProbe,
} from "../../src/server/voice.ts";
import {
  getJson,
  jobEnd,
  postJson,
  segment,
  slot,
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
import { appendFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
const [command, ...args] = process.argv.slice(2);
const beside = (name) => new URL("./" + name, import.meta.url);
appendFileSync(beside("calls.jsonl"), JSON.stringify([command, ...args]) + "\\n");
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
} else if (command === "speech") {
  const speech = existsSync(beside("speaks")) ? { start: 0.1, end: 0.3 } : null;
  console.log(JSON.stringify({ version: 1, file: args[0], speech }));
} else if (command === "prep") {
  const prepped = args[0].replace(/\\.wav$/, "_prepped.wav");
  const name = basename(args[0], ".wav");
  const kept = join(args[args.indexOf("--keep-temp") + 1], name);
  if (existsSync(prepped) || existsSync(kept)) { console.error("left by an earlier run"); process.exit(5); }
  mkdirSync(kept, { recursive: true });
  const manifest = (terms) => writeFileSync(join(kept, name + "_manifest.json"), JSON.stringify({
    version: 1,
    spans: terms.map((term, at) => ({ term, start: at + 0.25, end: at + 0.5 })),
  }));
  if (existsSync(beside("fail"))) {
    writeFileSync(prepped, "half a file");
    manifest(["stale", "stale", "stale"]);
    console.error("whisper fell over");
    process.exit(3);
  }
  for (let waited = 0; existsSync(beside("hold")); waited += 10) {
    if (waited > 5000) { console.error("held too long"); process.exit(6); }
    await new Promise((done) => setTimeout(done, 10));
  }
  if (existsSync(beside("short"))) writeFileSync(prepped, wav(${SAMPLES} / 2));
  else copyFileSync(args[0], prepped);
  manifest(["heck"]);
} else {
  process.exit(64);
}
`;

interface Rig {
  readonly harness: Harness;
  /** The argument lists the stand-in podio was run with. */
  readonly calls: () => Promise<string[][]>;
  /** Put or take away a file beside the stand-in podio. */
  readonly flag: (name: "hold" | "fail" | "short" | "speaks", on: boolean) => Promise<void>;
}

/** A server with one segment, over a stand-in podio. */
async function rig(limitMs = 60_000, overrides: Partial<AppDeps> = {}): Promise<Rig> {
  const dir = await tempDir("podio");
  const program = join(dir, "podio.mjs");
  await writeFile(program, PODIO);
  const voice = openVoice({ command: [process.execPath, program], limitMs });
  const harness = await startServer({ overrides: { voice, ...overrides } });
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
    flag: (name, on) => (on ? writeFile(join(dir, name), "") : unlink(join(dir, name))),
  };
}

const slotUrl = (harness: Harness, id = "seg-1") => `${harness.url}/api/slots/${id}/voice-over`;

async function remove(url: string): Promise<{ status: number; body: any }> {
  const response = await fetch(url, { method: "DELETE" });
  return { status: response.status, body: await response.json() };
}

function voiceOverOf(state: any, id = "seg-1"): any {
  return state.decisions.find((decision: any) => decision.id === id).slot.voiceOver;
}

/** Record and stop: the state with the recording in its slot. */
async function recorded(harness: Harness, id = "seg-1"): Promise<any> {
  expect((await postJson(`${slotUrl(harness, id)}/start`, {})).status).toBe(200);
  const stopped = await postJson(`${slotUrl(harness, id)}/stop`, {});
  expect(stopped.status).toBe(200);
  return stopped.body;
}

/** Put a slot's decision as the browser does, with its voice-over changed. */
async function putVoiceOver(harness: Harness, state: any, voiceOver: unknown, id = "seg-1") {
  const decision = state.decisions.find((candidate: any) => candidate.id === id);
  const put = await postJson(`${harness.url}/api/decisions`, {
    revision: state.revision,
    ops: [{ op: "put", decision: { ...decision, slot: { ...decision.slot, voiceOver } } }],
  });
  expect(put.status).toBe(200);
  return put.body;
}

/** Wait until the stand-in podio has been started `count` times for a prep with bleeping. */
async function finalizesStarted(calls: Rig["calls"], count: number): Promise<void> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const started = (await calls()).filter(([command]) => command === "prep");
    if (started.length >= count) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`podio was not started ${count} times for a finalize within 3 s`);
}

async function logLines(harness: Harness): Promise<any[]> {
  const text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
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
    expect(again).toEqual({ status: 200, body: { job: "voice-over-2" } });
    const jobs = (await getJson(`${harness.url}/api/jobs`)).body as any[];
    expect(jobs.map(({ job, state }) => [job, state])).toEqual([
      ["voice-over-1", "failed"],
      ["voice-over-2", "running"],
    ]);
  });

  it("places what the microphone gave, untouched, as a new revision", async () => {
    const { harness, calls } = await rig();
    const started = await postJson(`${slotUrl(harness)}/start`, { device: "Desk Microphone" });
    expect(started).toEqual({ status: 200, body: { job: "voice-over-1" } });

    const second = await postJson(`${slotUrl(harness)}/start`, {});
    expect(second.status).toBe(409);
    expect((await postJson(`${slotUrl(harness, "other")}/stop`, {})).status).toBe(409);

    const stopped = await postJson(`${slotUrl(harness)}/stop`, {});
    expect(stopped.status).toBe(200);
    expect(stopped.body.revision).toBe(2);
    const voiceOver = voiceOverOf(stopped.body);
    const folder = join(harness.stateDir, "generated", "voice-over");
    // The recording, whole, 8 frames into its slot, not finalized.
    expect(voiceOver).toEqual({
      recorded: {
        path: expect.stringMatching(/the_tax_audit\.wav$/),
        frames: 12,
        width: 0,
        height: 0,
        hasVideo: false,
        hasAudio: true,
      },
      finalized: null,
      range: { start: 0, end: 12 },
      offset: 8,
    });
    const { recorded } = voiceOver;
    expect(dirname(dirname(recorded.path))).toBe(folder);
    expect((await stat(recorded.path)).size).toBe(44 + SAMPLES * 2);

    // By the name, not a number; and podio is asked for nothing but the recording.
    expect(await calls()).toEqual([["bumper", recorded.path, "--device", "Desk Microphone"]]);
    expect(await logLines(harness)).toContainEqual(
      expect.objectContaining({ type: "voice-over-requested", device: "Desk Microphone" }),
    );
    const job = await jobEnd(harness, "voice-over-1");
    expect(job).toMatchObject({ kind: "voice-over", state: "done", result: { media: recorded } });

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
      type: "voice-over-ended",
      job: "voice-over-1",
      result: { media: recorded },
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
    const path = voiceOverOf(placed.body).recorded.path;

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

  it("trims to speech only when it is asked to, and says when there is none", async () => {
    const { harness, calls, flag } = await rig();
    await flag("speaks", true);
    const whole = await recorded(harness);
    expect(voiceOverOf(whole).range).toEqual({ start: 0, end: 12 });
    expect((await calls()).map(([command]) => command)).toEqual(["bumper"]);

    // 0.1 to 0.3 s is frames 2.4 to 7.2.
    const trimmed = await postJson(`${slotUrl(harness)}/trim`, {});
    expect(trimmed.status).toBe(200);
    expect(voiceOverOf(trimmed.body)).toEqual({
      ...voiceOverOf(whole),
      range: { start: 2, end: 8 },
    });

    await flag("speaks", false);
    const none = await postJson(`${slotUrl(harness)}/trim`, {});
    expect(none.status).toBe(409);
    expect(none.body.error).toContain("podio found no speech");
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(trimmed.body);
  });

  it("lands a slot recorded again 8 frames in, whole, whatever the last recording's position was", async () => {
    const { harness } = await rig();
    const first = await recorded(harness);
    const positioned = await putVoiceOver(harness, first, {
      ...voiceOverOf(first),
      range: { start: 2, end: 9 },
      offset: 20,
    });
    const again = await recorded(harness);
    expect(again.revision).toBe(positioned.revision + 1);
    const voiceOver = voiceOverOf(again);
    expect(voiceOver.recorded.path).not.toBe(voiceOverOf(first).recorded.path);
    expect(voiceOver).toMatchObject({ finalized: null, range: { start: 0, end: 12 }, offset: 8 });
  });
});

describe("finalize", () => {
  it("sends the microphone's file through podio and places the result, logged", async () => {
    const { harness, calls } = await rig();
    const before = await recorded(harness);
    const placed = voiceOverOf(before);
    const folder = dirname(placed.recorded.path);
    const raw = join(folder, "the_tax_audit.wav");

    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(started).toEqual({ status: 200, body: { job: "finalize-1" } });
    const job = await jobEnd(harness, "finalize-1");
    const finalized = {
      ...placed.recorded,
      path: join(folder, "the_tax_audit_final_1_prepped.wav"),
    };
    expect(job).toMatchObject({
      kind: "finalize",
      state: "done",
      result: { media: finalized, bleeps: 1 },
    });
    // The second name is the recording itself, and the first prep's file is as it was.
    const second = join(folder, "the_tax_audit_final_1.wav");
    expect((await calls()).at(-1)).toEqual([
      "prep",
      second,
      "--rig",
      "josh",
      "--keep-temp",
      join(folder, "kept"),
    ]);
    expect(await readFile(second)).toEqual(await readFile(raw));
    expect((await stat(finalized.path)).size).toBe(44 + SAMPLES * 2);
    // podio's manifest stays where podio left it.
    const manifest = join(
      folder,
      "kept",
      "the_tax_audit_final_1",
      "the_tax_audit_final_1_manifest.json",
    );
    expect(JSON.parse(await readFile(manifest, "utf8")).spans).toHaveLength(1);

    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(before.revision + 1);
    expect(voiceOverOf(state)).toEqual({ ...placed, finalized });
    const log = await logLines(harness);
    expect(log.at(-2)).toMatchObject({
      type: "change",
      revision: state.revision,
      ops: [{ op: "put", decision: { id: "seg-1", slot: { voiceOver: { finalized } } } }],
    });
    expect(log.at(-1)).toEqual({
      time: expect.any(String),
      type: "finalize-ended",
      job: "finalize-1",
      result: { media: finalized, bleeps: 1 },
    });

    // There is nothing left to finalize.
    const twice = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(twice.status).toBe(409);
    expect(twice.body.error).toContain("finalized already");
    expect(await logLines(harness)).toHaveLength(log.length);
  });

  it("keeps an In, an Out and an offset that changed while it ran", async () => {
    const { harness, calls, flag } = await rig();
    const before = await recorded(harness);
    await flag("hold", true);
    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    await finalizesStarted(calls, 1);
    const moved = { ...voiceOverOf(before), range: { start: 3, end: 10 }, offset: 31 };
    await putVoiceOver(harness, before, moved);
    await flag("hold", false);

    expect((await jobEnd(harness, started.body.job)).state).toBe("done");
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(before.revision + 2);
    expect(voiceOverOf(state)).toEqual({
      ...moved,
      finalized: { ...moved.recorded, path: expect.stringMatching(/_final_1_prepped\.wav$/) },
    });
  });

  it("runs one job a slot, beside a recording and beside another slot's job", async () => {
    const { harness, calls, flag } = await rig();
    const one = await recorded(harness);
    const added = await postJson(`${harness.url}/api/decisions`, {
      revision: one.revision,
      ops: [{ op: "put", decision: segment("seg-2", 60, "Second Thoughts") }],
    });
    expect(added.status).toBe(200);
    await recorded(harness, "seg-2");

    await flag("hold", true);
    const first = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(first.status).toBe(200);
    const same = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(same.status).toBe(409);
    expect(same.body.error).toContain("being finalized already");
    const other = await postJson(`${slotUrl(harness, "seg-2")}/finalize`, {});
    expect(other.status).toBe(200);
    await finalizesStarted(calls, 2);
    await flag("hold", false);

    expect((await jobEnd(harness, first.body.job)).state).toBe("done");
    expect((await jobEnd(harness, other.body.job)).state).toBe("done");
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(voiceOverOf(state).finalized.path).toMatch(/the_tax_audit_final_1_prepped\.wav$/);
    expect(voiceOverOf(state, "seg-2").finalized.path).toMatch(
      /second_thoughts_final_1_prepped\.wav$/,
    );
  });

  it("fails and changes nothing when the slot was recorded again while it ran", async () => {
    const { harness, calls, flag } = await rig();
    const before = await recorded(harness);
    await flag("hold", true);
    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    await finalizesStarted(calls, 1);
    // The microphone is free while podio works.
    const again = await recorded(harness);
    await flag("hold", false);

    const job = await jobEnd(harness, started.body.job);
    expect(job.state).toBe("failed");
    const was = voiceOverOf(before).recorded.path;
    expect(job.message).toContain(`is no longer the recording at ${was}; nothing was changed`);
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(again);
    expect(voiceOverOf(again).finalized).toBeNull();
    expect((await logLines(harness)).at(-1)).toEqual({
      time: expect.any(String),
      type: "finalize-ended",
      job: started.body.job,
      error: job.message,
    });
  });

  it("fails and changes nothing when the voice-over was removed while it ran", async () => {
    const { harness, calls, flag } = await rig();
    await recorded(harness);
    await flag("hold", true);
    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    await finalizesStarted(calls, 1);
    const removed = await remove(slotUrl(harness));
    expect(removed.status).toBe(200);
    await flag("hold", false);

    const job = await jobEnd(harness, started.body.job);
    expect(job.state).toBe("failed");
    expect(job.message).toContain("nothing was changed");
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(removed.body);
  });

  it("refuses a slot that is not there, one with no voice-over, and a recording it cannot trace", async () => {
    const { harness, calls } = await rig();
    expect((await postJson(`${slotUrl(harness, "nope")}/finalize`, {})).status).toBe(404);
    const empty = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(empty).toEqual({ status: 404, body: { error: '"seg-1" has no voice-over' } });

    // A file the browser put that no microphone gave.
    const state = await recorded(harness);
    const placed = voiceOverOf(state);
    const odd = join(harness.stateDir, "generated", "line.mp3");
    await writeFile(odd, await readFile(placed.recorded.path));
    const put = await putVoiceOver(harness, state, {
      ...placed,
      recorded: { ...placed.recorded, path: odd },
    });
    const untraced = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(untraced.status).toBe(409);
    expect(untraced.body.error).toContain(`${odd} is not a .wav file`);

    // The microphone's file is gone.
    const back = await putVoiceOver(harness, put, placed);
    const raw = join(dirname(placed.recorded.path), "the_tax_audit.wav");
    await rm(raw);
    const gone = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(gone).toEqual({
      status: 409,
      body: { error: `the file the microphone gave, ${raw}, is gone` },
    });

    // None of them started podio, a job, or a line in the log; and the slot is not held.
    expect((await calls()).filter(([, , , , flag]) => flag === "--keep-temp")).toEqual([]);
    expect((await getJson(`${harness.url}/api/jobs`)).body).not.toContainEqual(
      expect.objectContaining({ kind: "finalize" }),
    );
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(back);
    expect((await logLines(harness)).map((line) => line.type)).not.toContain(
      "voice-over-finalized",
    );
    const still = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(still.body.error).toContain("is gone");
  });

  it("says why the microphone's file cannot be read when that is not for being gone", async () => {
    const { harness } = await rig();
    const state = await recorded(harness);
    const raw = join(dirname(voiceOverOf(state).recorded.path), "the_tax_audit.wav");
    // A link to itself: it is there, and no program can follow it.
    await rm(raw);
    await symlink(raw, raw);
    const looped = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(looped.status).toBe(409);
    expect(looped.body.error).toContain(`the file the microphone gave, ${raw}, cannot be read`);
    expect(looped.body.error).toContain("ELOOP");
    expect(looped.body.error).not.toContain("is gone");

    await rm(raw);
    await mkdir(raw);
    const folder = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(folder).toEqual({
      status: 409,
      body: { error: `the file the microphone gave, ${raw}, is not a file` },
    });
    // The slot is not held by either.
    expect((await postJson(`${slotUrl(harness)}/finalize`, {})).body.error).toContain("not a file");
  });

  it("says the microphone's file is under something that is no folder, not that it is gone", async () => {
    const { harness } = await rig();
    const state = await recorded(harness);
    const folder = dirname(voiceOverOf(state).recorded.path);
    const raw = join(folder, "the_tax_audit.wav");
    // A file where the recording's folder was: nothing can be below it.
    await rm(folder, { recursive: true });
    await writeFile(folder, "a file");
    const under = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(under.status).toBe(409);
    expect(under.body.error).toContain(`the file the microphone gave, ${raw}, cannot be read`);
    expect(under.body.error).toContain("ENOTDIR");
    expect(under.body.error).not.toContain("is gone");
  });

  it("refuses, and touches nothing, when a link leads Finalize out of the state folder", async () => {
    const { harness, calls } = await rig();
    const state = await recorded(harness);
    const placed = voiceOverOf(state);
    const folder = dirname(placed.recorded.path);
    const raw = join(folder, "the_tax_audit.wav");
    const outside = await realpath(await tempDir("outside"));
    const theirs = join(outside, "the_tax_audit_final_1", "theirs.txt");
    await mkdir(dirname(theirs));
    await writeFile(theirs, "not yarpod's");
    const untouched = async (dir: string, names: string[]) => {
      expect((await readdir(dir)).sort()).toEqual(names);
      expect(await readFile(theirs, "utf8")).toBe("not yarpod's");
    };

    // The folder podio keeps its intermediates in is a link to another place.
    const keep = join(folder, "kept");
    await symlink(outside, keep);
    const kept = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(kept.status).toBe(409);
    expect(kept.body.error).toContain(`${keep}, is outside the episode's state folder`);
    expect(kept.body.error).toContain(`it leads to ${outside}`);
    await untouched(outside, ["the_tax_audit_final_1"]);
    await untouched(folder, ["kept", "the_tax_audit.wav"]);
    await rm(keep);

    // The file the microphone gave is a link to one elsewhere.
    const elsewhere = join(outside, "line.wav");
    await writeFile(elsewhere, await readFile(raw));
    await rm(raw);
    await symlink(elsewhere, raw);
    const linked = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(linked.status).toBe(409);
    expect(linked.body.error).toContain(`${raw}, is outside the episode's state folder`);
    expect(linked.body.error).toContain(`it leads to ${elsewhere}`);
    await untouched(outside, ["line.wav", "the_tax_audit_final_1"]);
    await untouched(folder, ["the_tax_audit.wav"]);

    // The recording is in the library, where the browser may put a slot's media.
    const shelf = join(harness.libraryDir, "ASSETS");
    await mkdir(shelf);
    const filed = join(shelf, "line_prepped.wav");
    await writeFile(filed, await readFile(placed.recorded.path));
    await writeFile(join(shelf, "line.wav"), await readFile(elsewhere));
    await putVoiceOver(harness, state, {
      ...placed,
      recorded: { ...placed.recorded, path: filed },
    });
    const library = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(library.status).toBe(409);
    expect(library.body.error).toContain(`${join(shelf, "line.wav")}, is outside`);
    await untouched(shelf, ["line.wav", "line_prepped.wav"]);

    // None of them started podio or a job, and the slot is not held.
    expect((await calls()).filter(([, , , , flag]) => flag === "--keep-temp")).toEqual([]);
    expect((await getJson(`${harness.url}/api/jobs`)).body).not.toContainEqual(
      expect.objectContaining({ kind: "finalize" }),
    );
    expect((await postJson(`${slotUrl(harness)}/finalize`, {})).body.error).toContain("is outside");
  });

  it("finalizes a recording that lies directly in the state folder", async () => {
    // Inside the state folder is the folder itself or below it, and not a folder named like it.
    const { harness } = await rig();
    const state = await recorded(harness);
    const placed = voiceOverOf(state);
    const direct = join(harness.stateDir, "line_prepped.wav");
    await writeFile(direct, await readFile(placed.recorded.path));
    await writeFile(
      join(harness.stateDir, "line.wav"),
      await readFile(join(dirname(placed.recorded.path), "the_tax_audit.wav")),
    );
    await putVoiceOver(harness, state, {
      ...placed,
      recorded: { ...placed.recorded, path: direct },
    });

    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(started).toEqual({ status: 200, body: { job: expect.any(String) } });
    expect(await jobEnd(harness, started.body.job)).toMatchObject({
      state: "done",
      result: { media: { path: join(harness.stateDir, "line_final_1_prepped.wav") } },
    });

    const root = await realpath(harness.stateDir);
    expect(await isInside(root, harness.stateDir)).toBe(true);
    expect(await isInside(join(root, "generated"), harness.stateDir)).toBe(true);
    const beside = `${root}-beside`;
    await mkdir(beside);
    expect(await isInside(beside, harness.stateDir)).toBe(false);
    expect(await isInside(dirname(root), harness.stateDir)).toBe(false);
  });

  it("fails and changes nothing when podio gives back another length", async () => {
    // Core's own rules, which hold a finalized file to its recording's length.
    const { harness, flag } = await rig(60_000, { derive, parseDecisions, DecisionError });
    const before = await recorded(harness);
    await flag("short", true);
    const started = await postJson(`${slotUrl(harness)}/finalize`, {});
    const job = await jobEnd(harness, started.body.job);
    expect(job.state).toBe("failed");
    expect(job.message).toMatch(/finalized.*6 frames.*12/);
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(before);
    expect((await logLines(harness)).at(-1)).toMatchObject({
      type: "finalize-ended",
      error: job.message,
    });
  });

  it("leaves one slot's finalized file whole when another slot's finalize of the same recording fails", async () => {
    const { harness, flag } = await rig();
    const before = await recorded(harness);
    const first = await jobEnd(
      harness,
      (await postJson(`${slotUrl(harness)}/finalize`, {})).body.job,
    );
    expect(first.state).toBe("done");
    const done = (await getJson(`${harness.url}/api/state`)).body as any;
    const finalized = voiceOverOf(done).finalized;
    const manifestOf = (file: string) => {
      const name = basename(file, "_prepped.wav");
      return join(dirname(file), "kept", name, `${name}_manifest.json`);
    };
    const whole = await readFile(finalized.path);
    const words = await readFile(manifestOf(finalized.path), "utf8");

    // A second slot holds the same recording, not finalized.
    const shared = { ...voiceOverOf(before), finalized: null };
    const added = await postJson(`${harness.url}/api/decisions`, {
      revision: done.revision,
      ops: [
        {
          op: "put",
          decision: segment("seg-2", 60, "Second Thoughts", { ...slot(), voiceOver: shared }),
        },
      ],
    });
    expect(added.status).toBe(200);
    await flag("fail", true);
    const second = await jobEnd(
      harness,
      (await postJson(`${slotUrl(harness, "seg-2")}/finalize`, {})).body.job,
    );
    expect(second.state).toBe("failed");

    // What the first slot names is as podio made it, manifest and all.
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(added.body);
    expect(await readFile(finalized.path)).toEqual(whole);
    expect(await readFile(manifestOf(finalized.path), "utf8")).toBe(words);
  });

  it("finalizes after a finalize that failed and left its files", async () => {
    const { harness, flag } = await rig();
    const before = await recorded(harness);
    const folder = dirname(voiceOverOf(before).recorded.path);
    await flag("fail", true);
    const failed = await jobEnd(
      harness,
      (await postJson(`${slotUrl(harness)}/finalize`, {})).body.job,
    );
    expect(failed).toMatchObject({
      state: "failed",
      message: "podio prep failed (3): whisper fell over",
    });
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(before);
    expect((await logLines(harness)).at(-1)).toMatchObject({
      type: "finalize-ended",
      error: failed.message,
    });
    // What it left is half a file and a manifest of three words.
    const left = join(folder, "the_tax_audit_final_1_prepped.wav");
    expect(await readFile(left, "utf8")).toBe("half a file");

    await flag("fail", false);
    const second = await postJson(`${slotUrl(harness)}/finalize`, {});
    expect(second.status).toBe(200);
    const job = await jobEnd(harness, second.body.job);
    // Under names of its own: the failed run's files are not its result, and are as they were.
    const made = join(folder, "the_tax_audit_final_2_prepped.wav");
    expect(job).toMatchObject({ state: "done", result: { media: { path: made }, bleeps: 1 } });
    expect((await stat(made)).size).toBe(44 + SAMPLES * 2);
    expect(await readFile(left, "utf8")).toBe("half a file");
    const stale = join(
      folder,
      "kept",
      "the_tax_audit_final_1",
      "the_tax_audit_final_1_manifest.json",
    );
    expect(JSON.parse(await readFile(stale, "utf8")).spans).toHaveLength(3);
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(voiceOverOf(state).finalized).toEqual(job.result.media);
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

  it("names the prepared file as podio does, and finds the file the microphone gave", () => {
    expect(preppedPathOf("/a/b/line.wav")).toBe("/a/b/line_prepped.wav");
    expect(rawPathOf("/a/b/line_prepped.wav")).toBe("/a/b/line.wav");
    expect(rawPathOf("/a/b/x_prepped_prepped.wav")).toBe("/a/b/x_prepped.wav");
    expect(rawPathOf("/a/b/line.wav")).toBe("/a/b/line.wav");
    // A new recording is never taken for podio's work on another.
    for (const stem of ["line", "line_prepped", "_prepped"]) {
      const file = `/a/b/${recordingNameOf(stem)}`;
      expect(rawPathOf(file)).toBe(file);
    }
    expect(rawPathOf("/a/b/line_prepped.mov")).toBeNull();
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
