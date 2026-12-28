// Goal: work of every kind that was asked for and had not ended when the
// server stopped is gone on with by the next one, under the same job, from
// where its events say it was; and what cannot be gone on with says why.
// Method: a state folder whose log ends where a server can stop, and a real
// server started on it whose stand-ins record what they were asked.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { VideoOverError } from "../../src/generate/index.ts";
import type { AppDeps } from "../../src/server/app.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";
import type { Voice } from "../../src/server/voice.ts";
import {
  MODELS,
  PROPOSED,
  cut,
  getJson,
  jobEnd,
  media,
  postJson,
  segment,
  show,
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

const time = "2026-12-23T12:00:00.000Z";
const sound = (path: string) => ({ ...media(path, 12), width: 0, height: 0, hasVideo: false });
const recorded = (path: string) => ({
  recorded: sound(path),
  finalized: null,
  range: { start: 0, end: 12 },
  offset: 8,
});

/** A state folder left by a run that stopped after `steps`. `seg-1` is in it. */
async function left(decisions: object[], ...steps: object[]): Promise<string> {
  const dir = await tempDir("work");
  await mkdir(join(dir, "generated", "take"), { recursive: true });
  await writeFile(join(dir, "generated", "a_1.png"), "png");
  await writeFile(join(dir, "generated", "take", "audit.wav"), "wav");
  await writeFile(join(dir, "generated", "take", "audit_prepped.wav"), "wav");
  const start = { type: "episode-started", from: "defaults", revision: 0, decisions };
  await writeFile(
    join(dir, "events.jsonl"),
    [start, ...steps].map((event) => `${JSON.stringify({ time, ...event })}\n`).join(""),
  );
  return dir;
}

async function started(dir: string, overrides: Partial<AppDeps> = {}): Promise<Harness> {
  const harness = await startServer({ stateDir: dir, overrides: { jobRun: "r2", ...overrides } });
  open.push(harness);
  return harness;
}

async function eventsOf(dir: string): Promise<any[]> {
  const text = await readFile(join(dir, "events.jsonl"), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

/** The next start after that one asks for nothing and writes nothing. */
async function settled(harness: Harness, dir: string, overrides: Partial<AppDeps>): Promise<void> {
  await harness.close();
  open = [];
  const events = await eventsOf(dir);
  const calls = (await started(dir, overrides)).calls;
  await new Promise((done) => setTimeout(done, 30));
  expect(await eventsOf(dir)).toEqual(events);
  expect(calls.log).toEqual([]);
}

const start = [show(0, 100), segment("seg-1", 30, "Audit")];

describe("a bake-off that a stopped server left", () => {
  const job = "bakeoff-r1-1";
  const requested = {
    type: "bakeoff-requested",
    job,
    slot: "seg-1",
    still: "generated/a_1.png",
    prompt: "It rises.",
    seconds: 8,
    models: ["ended", "made", "taken", "unknown", "unsent"],
  };
  const submitted = (model: string) => ({
    type: "bakeoff-submitted",
    job,
    model,
    comfyJob: `comfy-${model}`,
    credits: 100,
  });
  const steps = [
    requested,
    submitted("ended"),
    submitted("made"),
    submitted("taken"),
    { type: "bakeoff-result", job, result: { model: "ended", seconds: 60, refused: "No." } },
    { type: "bakeoff-made", job, model: "made", file: "generated/take/made.mp4" },
    { type: "bakeoff-submitting", job, model: "unknown" },
  ];

  function generator(dir: string, collect: GenerateDeps["collect"]) {
    const asked: string[] = [];
    const refusing = (name: string) => () => Promise.reject(new Error(`${name} was not asked for`));
    const generate: GenerateDeps = {
      models: () => MODELS,
      ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
      balance: async () => ({ credits: 2190 }),
      sent: () => "",
      stills: refusing("stills"),
      video: refusing("video"),
      bakeoff: async (request, watch) => {
        for (const model of request.modelIds) {
          asked.push(`send ${model} for ${request.label}`);
          await watch.submitting(model);
          await watch.submitted(model, `comfy-${model}`, 100);
          const words = "Not now.";
          await watch.ended(model, { kind: "refused", modelId: model, stage: "execution", words });
        }
      },
      releaseUnsent: async (model, label) => void asked.push(`release ${model}/${label}`),
      fileStill: refusing("fileStill"),
      fileVideo: refusing("fileVideo"),
      scaleStill: refusing("scaleStill"),
      collect: (one) => {
        asked.push(one.comfyJob);
        return collect(one);
      },
    };
    const probe = async (path: string) => media(path, 192);
    return { asked, overrides: { generate, probe }, made: join(dir, "generated/take/made.mp4") };
  }

  it("fetches the models Comfy took, measures those that were fetched, and sends none again", async () => {
    const dir = await left(start, ...steps);
    const { asked, overrides, made } = generator(dir, async (one) => {
      const file = join(one.outDir, `${one.name}.mp4`);
      await writeFile(file, "mp4");
      return { kind: "accepted", modelId: one.modelId, file, credits: one.credits };
    });
    await writeFile(made, "mp4");
    const harness = await started(dir, overrides);
    const done = await jobEnd(harness, job);
    // Only the one that was never sent is sent, after what it had reserved is given back.
    expect(asked.toSorted()).toEqual([
      "comfy-taken",
      `release unsent/${job}`,
      `send unsent for ${job}`,
    ]);
    expect(done).toMatchObject({ kind: "bakeoff", state: "done", slot: "seg-1" });
    expect(done.result).toMatchObject([
      { model: "ended", refused: "No.", seconds: 60 },
      { model: "made", media: { path: made } },
      { model: "taken", media: { path: expect.stringContaining("bakeoff_taken.mp4") } },
      { model: "unknown", failed: expect.stringContaining("may be running and be billed") },
      { model: "unsent", refused: "Not now." },
    ]);
    const { bakeoffs } = (await getJson(`${harness.url}/api/videos`)).body as any;
    expect(bakeoffs).toMatchObject([{ job, state: "done", results: done.result }]);
    await settled(harness, dir, overrides);
  });

  it("ends when a model that had stalled has ended, so another can be asked for", async () => {
    const dir = await left(
      start,
      { ...requested, models: ["ended", "taken"] },
      submitted("taken"),
      { type: "bakeoff-result", job, result: { model: "ended", seconds: 60, refused: "No." } },
      { type: "bakeoff-stalled", job, model: "taken", error: "no route" },
    );
    const { overrides } = generator(dir, async () => {
      return { kind: "refused", modelId: "taken", stage: "execution", words: "Not now." };
    });
    const harness = await started(dir, overrides);
    expect((await jobEnd(harness, job)).state).toBe("done");
    const { bakeoffs } = (await getJson(`${harness.url}/api/videos`)).body as any;
    expect(bakeoffs).toMatchObject([
      { state: "done", results: [{ model: "ended" }, { model: "taken", refused: "Not now." }] },
    ]);
  });

  it("is not over while a model that is paid for cannot be fetched: each start tries again", async () => {
    const three = { ...requested, models: ["ended", "made", "taken"] };
    const refused = { model: "ended", seconds: 60, refused: "No." };
    const dir = await left(
      start,
      three,
      submitted("ended"),
      submitted("taken"),
      submitted("made"),
      { type: "bakeoff-result", job, result: refused },
    );
    let route = false;
    const { asked, overrides } = generator(dir, async (one) => {
      if (one.modelId === "made") throw new VideoOverError("the model failed: no frames");
      if (!route) throw new Error("no route to host");
      const file = join(one.outDir, `${one.name}.mp4`);
      await writeFile(file, "mp4");
      return { kind: "accepted", modelId: one.modelId, file, credits: one.credits };
    });
    const first = await started(dir, overrides);
    const ended = await jobEnd(first, job);
    expect(ended.state).toBe("failed");
    expect(ended.message).toMatch(/taken: no route to host.*paid for and not lost/);
    // Nothing works on it, and what there is can be seen.
    const { bakeoffs } = (await getJson(`${first.url}/api/videos`)).body as any;
    expect(bakeoffs).toMatchObject([
      { state: "stalled", error: expect.stringContaining("no route"), results: [refused, {}] },
    ]);
    await first.close();
    open = [];
    route = true;
    const second = await started(dir, overrides);
    expect((await jobEnd(second, job)).result).toMatchObject([
      refused,
      { model: "made", failed: "the model failed: no frames" },
      { model: "taken", media: { frames: 192 } },
    ]);
    // The models are fetched beside each other, in no order.
    expect(asked.toSorted()).toEqual(["comfy-made", "comfy-taken", "comfy-taken"]);
  });
});

describe("a final render that a stopped server left", () => {
  const job = "render-r1-1";
  const requested = { type: "render-requested", job, revision: 1, master: true };
  const change = (revision: number, end: number) => ({
    type: "change",
    revision,
    ops: [{ op: "put", decision: show(0, end) }],
  });

  it("is rendered again as the show was when it was asked for, and mastered", async () => {
    const dir = await left(start, change(1, 60), requested, change(2, 80));
    const harness = await started(dir);
    const done = await jobEnd(harness, job);
    expect(done).toMatchObject({ state: "done", result: { revision: 1 } });
    expect(harness.calls.finals).toHaveLength(1);
    // Revision 1 ends at frame 60. The show has gone on to 80 since.
    expect(harness.calls.finals[0]!.timeline.frames).toBe(60);
    expect(harness.calls.masters).toEqual([done.result.mov]);
  });

  it("is only mastered when it was rendered whole", async () => {
    const dir = await left(start, change(1, 60), requested);
    const mov = join(dir, "episode-99-revision-1.mov");
    await writeFile(mov, "mov");
    const steps = JSON.stringify({
      time,
      type: "render-made",
      job,
      mov: "episode-99-revision-1.mov",
    });
    await writeFile(join(dir, "events.jsonl"), `${steps}\n`, { flag: "a" });
    const { dirs } = await dirsOf();
    const harness = await started(dir, { dirs: { ...dirs, final: dir } });
    expect((await jobEnd(harness, job)).state).toBe("done");
    expect(harness.calls.finals).toEqual([]);
    expect(harness.calls.masters).toEqual([mov]);
  });
});

/** Folders for a server whose final renders go where a test says. */
async function dirsOf() {
  const root = await tempDir("dirs");
  const names = [
    "ui",
    "core",
    "config",
    "cache",
    "final",
    "generated",
    "assets",
    "library",
  ] as const;
  for (const name of names) await mkdir(join(root, name));
  const at = (name: (typeof names)[number]) => join(root, name);
  return {
    dirs: {
      ui: at("ui"),
      core: at("core"),
      config: at("config"),
      cache: at("cache"),
      final: at("final"),
      generated: at("generated"),
      assets: at("assets"),
      library: at("library"),
    },
  };
}

describe("a proposer's run that a stopped server left", () => {
  const job = "starting-point-r1-1";
  const requested = (applyOver: number | null) => ({
    type: "starting-point-requested",
    job,
    note: "shorter",
    runner: "codex",
    applyOver,
  });

  it("runs again with what was asked, and is applied when that was asked", async () => {
    const dir = await left(start, requested(0));
    const harness = await started(dir);
    expect((await jobEnd(harness, job)).result).toEqual({ proposal: 1, applied: true });
    expect(harness.calls.proposes).toEqual([{ note: "shorter", runner: "codex" }]);
    expect(((await getJson(`${harness.url}/api/state`)).body as any).decisions).toMatchObject(
      PROPOSED,
    );
  });

  it("is not applied over an edit that was made after it was asked for", async () => {
    const edit = { op: "put", decision: cut("mine", 40, 50) };
    const dir = await left(start, requested(0), { type: "change", revision: 1, ops: [edit] });
    const harness = await started(dir);
    expect((await jobEnd(harness, job)).result).toEqual({ proposal: 1, applied: false });
    expect(((await getJson(`${harness.url}/api/state`)).body as any).revision).toBe(1);
  });
});

describe("a voice-over that a stopped server left", () => {
  const job = "voice-over-r1-1";
  const requested = {
    type: "voice-over-requested",
    job,
    slot: "seg-1",
    raw: "generated/take/audit.wav",
  };

  function podio() {
    const asked: string[] = [];
    const voice: Voice = {
      limitMs: 60_000,
      devices: async () => [],
      record: () => {
        throw new Error("nothing is recorded");
      },
      measure: async (path) => sound(path),
      finalize: async (raw) => {
        asked.push(`finalize ${raw.split("/").at(-1)}`);
        return { file: raw.replace(/\.wav$/, "_final_1_prepped.wav"), bleeps: 2 };
      },
      speech: async () => {
        throw new Error("nobody asked for the speech");
      },
    };
    return { asked, voice };
  }
  const slotNow = async (harness: Harness) =>
    ((await getJson(`${harness.url}/api/state`)).body as any).decisions[1].slot;

  it("is placed as the microphone gave it when its recording was whole", async () => {
    const dir = await left(start, requested, { type: "voice-over-stopped", job });
    const { asked, voice } = podio();
    const harness = await started(dir, { voice });
    const path = join(dir, "generated/take/audit.wav");
    expect(await jobEnd(harness, job)).toMatchObject({
      state: "done",
      result: { media: { path } },
    });
    expect(asked).toEqual([]);
    expect(await slotNow(harness)).toMatchObject({ voiceOver: recorded(path) });
    await settled(harness, dir, { voice });
  });

  it.each([
    ["one recorded after it", [recorded("/lib/newer_prepped.wav")]],
    ["one recorded after it and removed", [recorded("/lib/newer_prepped.wav"), null]],
  ])("does not take the place of %s, over any number of starts", async (_what, later) => {
    // Placed, and removed, while an earlier start was still placing this one.
    const changes = later.map((voiceOver, index) => ({
      type: "change",
      revision: index + 1,
      ops: [{ op: "put", decision: segment("seg-1", 30, "Audit", { ...slot(), voiceOver }) }],
    }));
    const dir = await left(start, requested, { type: "voice-over-stopped", job }, ...changes);
    const harness = await started(dir, { voice: podio().voice });
    const ended = await jobEnd(harness, job);
    expect(ended.state).toBe("failed");
    expect(ended.message).toContain("another recording meanwhile");
    expect((await slotNow(harness)).voiceOver).toEqual(later.at(-1));
  });

  it("is not placed twice when only its end was not written", async () => {
    const dir = await left(start, requested, { type: "voice-over-stopped", job });
    const prepped = join(dir, "generated/take/audit_prepped.wav");
    const trimmed = { ...recorded(prepped), range: { start: 2, end: 9 } };
    const put = (revision: number, voiceOver: object, by = {}) => ({
      time,
      type: "change",
      revision,
      ...by,
      ops: [
        { op: "put", decision: segment("seg-1", 30, "Audit", { ...slot(), voiceOver } as never) },
      ],
    });
    // Placed by the job, and trimmed by the owner after that.
    const events = [put(1, recorded(prepped), { job }), put(2, trimmed)];
    await writeFile(
      join(dir, "events.jsonl"),
      events.map((event) => `${JSON.stringify(event)}\n`).join(""),
      { flag: "a" },
    );
    const { asked, voice } = podio();
    const harness = await started(dir, { voice });
    expect((await jobEnd(harness, job)).state).toBe("done");
    expect(asked).toEqual([]);
    expect((await slotNow(harness)).voiceOver).toEqual(trimmed);
  });

  it("ends when the server stopped while it was recorded, and says where the recording is", async () => {
    const dir = await left(start, requested);
    const { asked, voice } = podio();
    const harness = await started(dir, { voice });
    const ended = await jobEnd(harness, job);
    expect(ended.state).toBe("failed");
    expect(ended.message).toContain(join(dir, "generated/take/audit.wav"));
    expect(asked).toEqual([]);
    expect((await slotNow(harness)).voiceOver).toBeNull();
    await settled(harness, dir, { voice });
  });

  it("is finalized again when that had not ended, and holds its slot meanwhile", async () => {
    const path = "generated/take/audit_prepped.wav";
    const finalize = { type: "finalize-requested", job: "finalize-r1-1", slot: "seg-1" };
    const state = await left([]);
    const held = segment("seg-1", 30, "Audit", {
      ...slot(),
      voiceOver: recorded(join(state, path)),
    });
    const events = [
      { type: "episode-started", from: "defaults", revision: 0, decisions: [show(0, 100), held] },
      { ...finalize, recorded: path },
    ];
    await writeFile(
      join(state, "events.jsonl"),
      events.map((event) => `${JSON.stringify({ time, ...event })}\n`).join(""),
    );
    const { asked, voice } = podio();
    let finish: () => void = () => {};
    const gate = new Promise<void>((done) => (finish = done));
    const waiting: Voice = {
      ...voice,
      finalize: async (raw) => {
        await gate;
        return voice.finalize(raw);
      },
    };
    const harness = await started(state, { voice: waiting });
    const again = await postJson(`${harness.url}/api/slots/seg-1/voice-over/finalize`, {});
    expect(again.status).toBe(409);
    finish();
    const done = await jobEnd(harness, "finalize-r1-1");
    expect(done).toMatchObject({ state: "done", slot: "seg-1", result: { bleeps: 2 } });
    expect(asked).toEqual(["finalize audit.wav"]);
    expect((await slotNow(harness)).voiceOver.finalized.path).toContain(
      "audit_final_1_prepped.wav",
    );
  });
});

it("takes no request before what was left is taken up, so nothing new is taken for something left", async () => {
  const requested = {
    type: "stills-requested",
    job: "stills-r1-1",
    for: { slot: "seg-1" },
    prompt: "p",
    sent: "s",
    count: 1,
    dir: "generated/take",
    name: "audit",
  };
  const dir = await left(start, requested);
  const harness = await started(dir);
  // Asked the moment the server answers: it is one job, and it is made once.
  const asked = await postJson(`${harness.url}/api/render`, {});
  expect(asked).toEqual({ status: 200, body: { job: "render-r2-1" } });
  expect((await jobEnd(harness, "render-r2-1")).state).toBe("done");
  expect(harness.calls.finals).toHaveLength(1);
  expect((await jobEnd(harness, "stills-r1-1")).state).toBe("done");
});

it("goes on with what is paid for, though something else cannot be picked up", async () => {
  const job = "video-r1-1";
  const dir = await left(
    start,
    {
      type: "stills-requested",
      job: "stills-r1-1",
      for: { slot: "seg-1" },
      prompt: "p",
      sent: "s",
      count: 1,
      dir: "generated/locked",
      name: "a",
    },
    {
      type: "video-requested",
      job,
      slot: "seg-1",
      model: "seedance",
      seconds: 8,
      still: "generated/a_1.png",
      prompt: "It rises.",
      name: "audit",
    },
  );
  // The pictures' folder cannot be read.
  await mkdir(join(dir, "generated", "locked"), { mode: 0o000 });
  const harness = await started(dir);
  expect((await jobEnd(harness, job)).state).toBe("done");
  expect(harness.calls.videos).toHaveLength(1);
  expect(harness.calls.log.join("\n")).toMatch(/stills-r1-1 could not be picked up.*EACCES/);
});

it("ends work whose request cannot be read, with why, and goes on with the rest", async () => {
  const dir = await left(
    start,
    { type: "render-requested", job: "render-r1-1", revision: "one", master: false },
    {
      type: "starting-point-requested",
      job: "starting-point-r1-1",
      note: "",
      applyOver: null,
    },
  );
  const harness = await started(dir);
  expect(await jobEnd(harness, "render-r1-1")).toMatchObject({
    state: "failed",
    message: "render-r1-1 was asked for without a revision",
  });
  expect((await jobEnd(harness, "starting-point-r1-1")).state).toBe("done");
});
