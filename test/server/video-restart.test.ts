// Goal: a video that was paid for is never lost and never paid for twice. A
// server that starts goes on with each one from where the log says it was,
// and does only what is left; one that nobody knows Comfy took is not sent
// again.
// Method: a state folder whose log holds the events up to each point where a
// server can stop, and a real server started on it with a generator that
// records what it was asked.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EPISODE_FRAMES,
  MODELS,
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
import { VideoOverError } from "../../src/generate/index.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const job = "video-r1-1";
const FILED = "/library/BUMPERS/audit.mp4";
const refusing = (name: string) => () => Promise.reject(new Error(`${name} was not asked for`));

/** A state folder left by a run that stopped after `steps`, with a still and a downloaded video in it. */
async function left(...steps: object[]) {
  const dir = await tempDir("video");
  await mkdir(join(dir, "generated", "video-1"), { recursive: true });
  await writeFile(join(dir, "generated", "a_1.png"), "png");
  await writeFile(join(dir, "generated", "video-1", "audit.mp4"), "mp4");
  const decisions = [show(0, EPISODE_FRAMES), segment("seg-1", 30, "Audit")];
  const events = [
    { type: "episode-started", from: "defaults", revision: 0, decisions },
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
    ...steps,
  ];
  const time = "2026-12-23T12:00:00.000Z";
  await writeFile(
    join(dir, "events.jsonl"),
    events.map((event) => `${JSON.stringify({ time, ...event })}\n`).join(""),
  );
  return dir;
}

/** A server started on that folder. `calls` is what it asked of the generator, in order. */
async function started(dir: string, overrides: Partial<GenerateDeps> = {}) {
  const calls: string[] = [];
  const generate: GenerateDeps = {
    models: () => MODELS,
    ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
    balance: async () => ({ credits: 2190 }),
    sent: () => "",
    stills: refusing("stills"),
    video: refusing("video"),
    collect: async ({ comfyJob, outDir, name, credits, modelId }) => {
      calls.push(`collect ${comfyJob}`);
      const file = join(outDir, `${name}.mp4`);
      await writeFile(file, "mp4");
      return { kind: "accepted", modelId, file, credits };
    },
    bakeoff: refusing("bakeoff"),
    releaseUnsent: async () => undefined,
    fileStill: async ({ source }) => {
      calls.push(`file still ${source.slice(dir.length + 1)}`);
      return "/library/GFX/audit.png";
    },
    fileVideo: async ({ source }) => {
      calls.push(`file video ${source.slice(dir.length + 1).replace(/video-[^/]+/, "video-*")}`);
      return FILED;
    },
    scaleStill: refusing("scaleStill"),
    ...overrides,
  };
  const harness = await startServer({
    stateDir: dir,
    overrides: { generate, jobRun: "r2", probe: async (path) => media(path, 192) },
  });
  open.push(harness);
  return { harness, calls };
}

async function eventsOf(dir: string): Promise<any[]> {
  const text = await readFile(join(dir, "events.jsonl"), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}
async function videoIn(harness: Harness) {
  const { decisions, revision } = (await getJson(`${harness.url}/api/state`)).body as any;
  const { slot: filled } = decisions.find((decision: any) => decision.id === "seg-1");
  return { path: filled.video?.path ?? null, revision };
}

const submitted = { type: "video-submitted", job, comfyJob: "comfy-7", credits: 560.8 };
const made = { type: "video-made", job, file: "generated/video-1/audit.mp4" };
const filed = { type: "video-filed", job, file: FILED };
const placed = {
  type: "change",
  revision: 1,
  job,
  ops: [{ op: "put", decision: segment("seg-1", 30, "Audit", slot(media(FILED, 192))) }],
};
const stillFiled = {
  type: "still-filed",
  slot: "seg-1",
  still: "generated/a_1.png",
  file: "/library/GFX/audit.png",
};
const collect = "collect comfy-7";
const fileVideo = "file video generated/video-*/audit.mp4";
const fileStill = "file still generated/a_1.png";

describe("a video that a stopped server left", () => {
  it.each([
    ["taken by Comfy", [submitted], [collect, fileVideo, fileStill]],
    ["downloaded", [submitted, made], [fileVideo, fileStill]],
    ["filed in the library", [submitted, made, filed], [fileStill]],
    ["in its slot", [submitted, made, filed, placed], [fileStill]],
    ["in its slot, its still filed", [submitted, made, filed, placed, stillFiled], []],
  ])("is taken from there to its end: %s", async (_where, steps, expected) => {
    const dir = await left(...steps);
    const { harness, calls } = await started(dir);
    const ended = await jobEnd(harness, job);
    expect(ended).toMatchObject({
      kind: "video",
      state: "done",
      result: { media: { path: FILED } },
    });
    expect(calls).toEqual(expected);
    // One change put it in its slot, whichever run made that change.
    expect(await videoIn(harness)).toEqual({ path: FILED, revision: 1 });
    const written = await eventsOf(dir);
    expect(written.at(-1)).toMatchObject({
      type: "video-ended",
      job,
      outcome: { file: FILED, credits: 560.8 },
    });
    expect(written.filter(({ type }) => type === "change")).toMatchObject([{ revision: 1, job }]);

    // The next start has nothing left to do.
    await harness.close();
    open = [];
    const events = await eventsOf(dir);
    const again = await started(dir);
    expect((await getJson(`${again.harness.url}/api/jobs`)).body).toMatchObject([
      { job, state: "done", slot: "seg-1" },
    ]);
    expect(again.calls).toEqual([]);
    expect(await eventsOf(dir)).toEqual(events);
  });

  it("is fetched again when the file it had downloaded is gone", async () => {
    const dir = await left(submitted, { ...made, file: "generated/video-1/gone.mp4" });
    const { harness, calls } = await started(dir);
    expect((await jobEnd(harness, job)).state).toBe("done");
    expect(calls).toEqual([collect, fileVideo, fileStill]);
  });

  it("is not sent again when it was about to be and nobody knows whether Comfy took it", async () => {
    const dir = await left({ type: "video-submitting", job });
    const { harness, calls } = await started(dir);
    const ended = await vi.waitFor(async () => {
      const last = (await eventsOf(dir)).at(-1);
      expect(last.type).toBe("video-ended");
      return last;
    });
    expect(ended.outcome.failed).toContain("may be running and be billed");
    expect(calls).toEqual([]);
    expect(await videoIn(harness)).toEqual({ path: null, revision: 0 });
    expect(harness.calls.log.join("\n")).toContain(`${job}: the server stopped before Comfy`);
  });

  it("is sent when it never was, and what was reserved for it before is given back first", async () => {
    const dir = await left();
    const order: string[] = [];
    const { harness } = await started(dir, {
      releaseUnsent: async (model, label) => void order.push(`release ${model}/${label}`),
      video: async (request, watch) => {
        order.push(`send ${request.modelId} ${request.motionPrompt} for ${request.label}`);
        await watch?.submitting?.();
        await watch?.submitted?.("comfy-8", 560.8);
        const file = join(request.outDir, "audit.mp4");
        await writeFile(file, "mp4");
        return { kind: "accepted", modelId: request.modelId, file, credits: 560.8 };
      },
    });
    expect((await jobEnd(harness, job)).state).toBe("done");
    expect(order).toEqual([`release seedance/${job}`, `send seedance It rises. for ${job}`]);
    expect(await videoIn(harness)).toEqual({ path: FILED, revision: 1 });
  });

  it("goes to the slot that has its slot's contents now", async () => {
    let finish: () => void = () => {};
    const gate = new Promise<void>((done) => (finish = done));
    const dir = await left(submitted);
    const { harness } = await started(dir, {
      collect: async ({ outDir, name, credits, modelId }) => {
        await gate;
        const file = join(outDir, `${name}.mp4`);
        await writeFile(file, "mp4");
        return { kind: "accepted", modelId, file, credits };
      },
    });
    // A proposal moves the segment while Comfy works: its prompt is what makes it kept.
    const prompted = segment("seg-1", 30, "Audit", { ...slot(), motionPrompt: "It rises." });
    const { revision } = await videoIn(harness);
    await postJson(`${harness.url}/api/decisions`, {
      revision,
      ops: [{ op: "put", decision: prompted }],
    });
    const proposed = await postJson(`${harness.url}/api/starting-point`, {});
    await jobEnd(harness, proposed.body.job);
    const applied = await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
    expect(applied.status).toBe(200);
    finish();
    expect((await jobEnd(harness, job)).state).toBe("done");
    const { decisions } = (await getJson(`${harness.url}/api/state`)).body as any;
    const holder = decisions.find((each: any) => each.slot?.motionPrompt === "It rises.");
    expect(holder.slot.video.path).toBe(FILED);
  });

  it("ends as refused, or as failed, when that is how it ended meanwhile", async () => {
    const refusedDir = await left(submitted);
    const refused = await started(refusedDir, {
      collect: async ({ modelId }) => {
        return { kind: "refused", modelId, stage: "execution", words: "No real people." };
      },
    });
    expect(await jobEnd(refused.harness, job)).toMatchObject({
      state: "done",
      result: { refused: "No real people." },
    });
    expect((await eventsOf(refusedDir)).at(-1).outcome).toEqual({ refused: "No real people." });

    const failedDir = await left(submitted);
    const failed = await started(failedDir, {
      collect: () => Promise.reject(new VideoOverError("the model failed: no frames")),
    });
    expect(await jobEnd(failed.harness, job)).toMatchObject({ state: "failed" });
    const outcome = { failed: "the model failed: no frames" };
    expect((await eventsOf(failedDir)).at(-1).outcome).toEqual(outcome);
  });

  it.each([
    ["its download fails", [submitted], "collect", [collect, fileVideo, fileStill]],
    ["the library is not there", [submitted, made], "fileVideo", [fileVideo, fileStill]],
    ["its still cannot be filed", [submitted, made, filed, placed], "fileStill", [fileStill]],
  ])(
    "is not lost when %s: the next start goes on with it",
    async (_what, steps, broken, expected) => {
      const dir = await left(...steps);
      const first = await started(dir, {
        [broken]: () => Promise.reject(new Error("no route to host")),
      });
      const ended = await jobEnd(first.harness, job);
      expect(ended.state).toBe("failed");
      expect(ended.message).toMatch(/no route to host.*paid for and not lost: the next start/);
      expect((await eventsOf(dir)).at(-1)).toMatchObject({ type: "video-stalled", job });
      await first.harness.close();
      open = [];

      const second = await started(dir);
      expect((await jobEnd(second.harness, job)).state).toBe("done");
      expect(second.calls).toEqual(expected);
      expect(await videoIn(second.harness)).toEqual({ path: FILED, revision: 1 });
    },
  );

  it("leaves a video the owner chose after it was asked for, and is there to pick", async () => {
    const chosen = slot(media("/library/BUMPERS/chosen.mp4", 192));
    const change = (revision: number, filled: ReturnType<typeof slot>) => ({
      type: "change",
      revision,
      ops: [{ op: "put", decision: segment("seg-1", 30, "Audit", filled) }],
    });
    // Chosen before this one was in the slot, and chosen in its place.
    const dir = await left(submitted, change(1, chosen));
    const { harness } = await started(dir);
    expect((await jobEnd(harness, job)).state).toBe("done");
    expect((await eventsOf(dir)).at(-1)).toMatchObject({ outcome: { file: FILED } });
    expect((await getJson(`${harness.url}/api/videos`)).body).toMatchObject({
      videos: [{ job, state: "done", file: FILED }],
    });
    expect(await videoIn(harness)).toEqual({ path: "/library/BUMPERS/chosen.mp4", revision: 1 });
    expect((await eventsOf(dir)).at(-1).type).toBe("video-ended");

    const later = await left(submitted, made, filed, placed, change(2, chosen));
    const again = await started(later);
    expect((await jobEnd(again.harness, job)).state).toBe("done");
    expect(await videoIn(again.harness)).toEqual({
      path: "/library/BUMPERS/chosen.mp4",
      revision: 2,
    });
  });
});
