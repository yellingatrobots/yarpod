// Goal: the event log has one line for each thing that was generated or
// filed, with what it was made from and what came of it, whether it ended
// well or badly; and a log that cannot be written fails the job or the
// request instead of passing in silence.
// Method: real HTTP with stand-ins for assist, generate and the renderer;
// the lines are read back from `events.jsonl` in the state folder. The
// voice-over's line is checked in voice-over.test.ts, which has podio's
// stand-in.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LogLine } from "../../src/server/lineage.ts";
import {
  MODELS,
  closing,
  getJson,
  jobEnd,
  media,
  postJson,
  segment,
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

/** The events that are not about the decisions, without their time. */
async function lineage(harness: Harness): Promise<any[]> {
  const text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  const lines = text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  for (const line of lines) expect(line.time).toMatch(/^\d{4}-\d\d-\d\dT/);
  const ofDecisions = ["episode-started", "change"];
  return lines
    .filter((line) => !ofDecisions.includes(line.type))
    .map(({ time: _time, ...rest }) => rest);
}

/** A server with one segment and a closing, and a candidate still among the generated files. */
async function withSlot(options?: HarnessOptions): Promise<{ harness: Harness; still: string }> {
  const harness = await server(options);
  const added = await postJson(`${harness.url}/api/decisions`, {
    revision: 0,
    ops: [
      { op: "put", decision: segment("seg-1", 30, "The Tax Audit!") },
      { op: "put", decision: closing() },
    ],
  });
  expect(added.status).toBe(200);
  const dir = join(harness.stateDir, "generated", "earlier");
  await mkdir(dir, { recursive: true });
  const still = join(dir, "hand_1.png");
  await writeFile(still, "png bytes");
  return { harness, still };
}

/** A generate that does nothing but what a test gives it. */
const refusing = (name: string) => () => Promise.reject(new Error(`${name} was not asked for`));
const noGenerate = {
  models: () => [],
  ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
  sent: (request: { kind: string; prompt: string }) =>
    `the ${request.kind} scaffold around: ${request.prompt}`,
  stills: refusing("stills"),
  video: refusing("video"),
  collect: refusing("collect"),
  bakeoff: refusing("bakeoff"),
  releaseUnsent: async () => undefined,
  fileStill: refusing("fileStill"),
  fileVideo: refusing("fileVideo"),
  scaleStill: refusing("scaleStill"),
};

describe("the event log", () => {
  it("has a video as it goes: asked for, taken by Comfy, made, filed, in its slot, ended", async () => {
    const { harness, still } = await withSlot();
    await postJson(`${harness.url}/api/slots/seg-1/video`, {
      still,
      prompt: "The hand lifts him.",
      model: "seedance",
      seconds: 8,
    });
    const done = await jobEnd(harness, "video-1");
    expect(done.state).toBe("done");
    const filed = join(harness.libraryDir, "ASSETS", "episode99", "GFX", "the_tax_audit.png");
    expect(harness.calls.filed).toContain(filed);
    const request = harness.calls.videos[0]!;
    const job = "video-1";
    // Files in the state folder are named from it, so an episode folder can be moved.
    const made = join(relative(harness.stateDir, request.outDir), "the_tax_audit.mp4");
    expect(made).toMatch(/^generated\/video-/);
    expect(await lineage(harness)).toEqual([
      {
        type: "video-requested",
        job,
        slot: "seg-1",
        model: "seedance",
        seconds: 8,
        still: relative(harness.stateDir, still),
        prompt: "The hand lifts him.",
        name: "the_tax_audit",
      },
      { type: "video-submitting", job },
      { type: "video-submitted", job, comfyJob: "comfy-1", credits: 560.8 },
      { type: "video-made", job, file: made },
      { type: "video-filed", job, file: done.result.media.path },
      // The still the video was made from went to the library, under a name of its own.
      { type: "still-filed", slot: "seg-1", still: relative(harness.stateDir, still), file: filed },
      {
        type: "video-ended",
        job,
        outcome: { file: done.result.media.path, credits: 560.8 },
      },
    ]);
  });

  it("says how a video that was refused and one that failed ended", async () => {
    let calls = 0;
    const { harness, still } = await withSlot({
      overrides: {
        generate: {
          ...noGenerate,
          models: () => MODELS,
          video: async (request) => {
            calls += 1;
            if (calls > 1) throw new Error("lost contact with Comfy");
            return {
              kind: "refused",
              modelId: request.modelId,
              stage: "execution",
              words: "Real people are not allowed.",
            };
          },
        },
      },
    });
    const body = { still, prompt: "x", model: "seedance", seconds: 12 };
    await postJson(`${harness.url}/api/slots/seg-1/video`, body);
    await jobEnd(harness, "video-1");
    await postJson(`${harness.url}/api/slots/seg-1/video`, body);
    expect((await jobEnd(harness, "video-2")).state).toBe("failed");
    const ends = (await lineage(harness)).filter((line) => line.type === "video-ended");
    expect(ends).toEqual([
      {
        type: "video-ended",
        job: "video-1",
        outcome: { refused: "Real people are not allowed." },
      },
      { type: "video-ended", job: "video-2", outcome: { failed: "lost contact with Comfy" } },
    ]);
  });

  it("has a line for a chosen still that could not be filed, and none when it is chosen again after it was", async () => {
    let filings = 0;
    const { harness, still } = await withSlot({
      overrides: {
        generate: {
          ...noGenerate,
          models: () => MODELS,
          video: async (request) => {
            const file = join(request.outDir, `${request.name}.mp4`);
            await writeFile(file, "mp4");
            return { kind: "accepted", modelId: request.modelId, file, credits: 100 };
          },
          fileVideo: async (filing) => filing.source,
          fileStill: async (filing) => {
            filings += 1;
            if (filings === 1) throw new Error("the library is read-only");
            return `${filing.library}/GFX/${filing.name}_2.png`;
          },
        },
      },
    });
    const body = { still, prompt: "x", model: "seedance", seconds: 8 };
    for (const job of ["video-1", "video-2", "video-3"]) {
      await postJson(`${harness.url}/api/slots/seg-1/video`, body);
      await jobEnd(harness, job);
    }
    const filed = (await lineage(harness)).filter((line) => line.type === "still-filed");
    const named = relative(harness.stateDir, still);
    expect(filed).toEqual([
      { type: "still-filed", slot: "seg-1", still: named, error: "the library is read-only" },
      {
        type: "still-filed",
        slot: "seg-1",
        still: named,
        file: `${harness.libraryDir}/GFX/the_tax_audit_2.png`,
      },
    ]);
  });

  it("has a bake-off as it goes: each model by itself, and its end", async () => {
    const { harness, still } = await withSlot();
    const asked = {
      slot: "seg-1",
      still,
      prompt: "The hand lifts him.",
      seconds: 8,
      models: ["seedance", "short-only"],
    };
    await postJson(`${harness.url}/api/bakeoff`, asked);
    const done = await jobEnd(harness, "bakeoff-1");
    expect(done.result).toHaveLength(2);
    const { outDir } = harness.calls.bakeoffs[0]!;
    const job = "bakeoff-1";
    expect(await lineage(harness)).toEqual([
      { type: "bakeoff-requested", job, ...asked, still: relative(harness.stateDir, still) },
      { type: "bakeoff-submitting", job, model: "seedance" },
      {
        type: "bakeoff-submitted",
        job,
        model: "seedance",
        comfyJob: "comfy-seedance",
        credits: 100,
      },
      {
        type: "bakeoff-made",
        job,
        model: "seedance",
        file: join(relative(harness.stateDir, outDir), "bakeoff_seedance.mp4"),
      },
      { type: "bakeoff-result", job, result: done.result[0] },
      { type: "bakeoff-submitting", job, model: "short-only" },
      {
        type: "bakeoff-submitted",
        job,
        model: "short-only",
        comfyJob: "comfy-short-only",
        credits: 100,
      },
      { type: "bakeoff-result", job, result: done.result[1] },
      { type: "bakeoff-ended", job },
    ]);
  });

  it("says why a bake-off failed before any model was sent", async () => {
    const { harness, still } = await withSlot({
      overrides: {
        generate: {
          ...noGenerate,
          models: () => MODELS,
          bakeoff: () => Promise.reject(new Error("over the ceiling")),
        },
      },
    });
    const body = { slot: "seg-1", still, prompt: "x", seconds: 8, models: ["seedance"] };
    await postJson(`${harness.url}/api/bakeoff`, body);
    expect((await jobEnd(harness, "bakeoff-1")).state).toBe("failed");
    expect((await lineage(harness)).slice(1)).toEqual([
      { type: "bakeoff-ended", job: "bakeoff-1", error: "over the ceiling" },
    ]);
  });

  it("keeps a bake-off's other results when one video cannot be measured", async () => {
    const { harness, still } = await withSlot({
      overrides: {
        generate: {
          ...noGenerate,
          models: () => MODELS,
          bakeoff: async ({ modelIds, outDir }, watch) => {
            for (const model of modelIds) {
              await watch.submitting(model);
              await watch.submitted(model, "comfy", 1);
              const file = join(outDir, `${model}.mp4`);
              await watch.ended(model, { kind: "accepted", modelId: model, file, credits: 1 });
            }
          },
        },
        probe: async (path) => {
          if (path.endsWith("seedance.mp4")) throw new Error("ffprobe found no video stream");
          return media(path, 192);
        },
      },
    });
    const models = ["seedance", "short-only"];
    const body = { slot: "seg-1", still, prompt: "x", seconds: 8, models };
    await postJson(`${harness.url}/api/bakeoff`, body);
    const done = await jobEnd(harness, "bakeoff-1");
    expect(done.state).toBe("done");
    const [broken, whole] = done.result;
    // The file is named, so what was paid for can be found.
    expect(broken.failed).toMatch(
      /^the video at .*seedance\.mp4 could not be measured: ffprobe found no video stream$/,
    );
    expect(whole).toMatchObject({ model: "short-only", media: { frames: 192 } });
  });

  it("has a line for Enhance, with the prompt before and after, or the error", async () => {
    let calls = 0;
    const harness = await server({
      overrides: {
        enhance: async (text) => {
          calls += 1;
          if (calls > 1) throw new Error("the model timed out");
          return { text: `${text}, in detail`, log: { secret: true } };
        },
      },
    });
    const url = `${harness.url}/api/enhance`;
    expect((await postJson(url, { text: "a hand", target: "still" })).status).toBe(200);
    expect((await postJson(url, { text: "it lifts", target: "video" })).status).toBe(500);
    // A request that was refused made nothing, and is not in the log.
    expect((await postJson(url, { text: "", target: "still" })).status).toBe(400);
    expect(await lineage(harness)).toEqual([
      { type: "enhanced", target: "still", before: "a hand", after: "a hand, in detail" },
      { type: "enhanced", target: "video", before: "it lifts", error: "the model timed out" },
    ]);
  });

  it("has a line for a cover or a thumbnail that was filed", async () => {
    const { harness, still } = await withSlot();
    const picked = await postJson(`${harness.url}/api/art/cover/pick`, { still });
    expect(picked.status).toBe(200);
    // A pick that was refused filed nothing, and is not in the log.
    const outside = join(harness.root, "outside.png");
    await writeFile(outside, "png");
    const refused = await postJson(`${harness.url}/api/art/cover/pick`, { still: outside });
    expect(refused.status).toBe(403);
    expect(await lineage(harness)).toEqual([
      {
        type: "art-filed",
        kind: "cover",
        still: relative(harness.stateDir, still),
        file: picked.body.file,
      },
    ]);
  });

  it("has a final render as it goes, mastered or not, and one that failed", async () => {
    let masters = 0;
    const harness = await server({
      overrides: {
        master: async (mov) => {
          masters += 1;
          if (masters > 1) throw new Error("podio master failed (1)");
          return `${mov}.mastered.mp4`;
        },
      },
    });
    await postJson(`${harness.url}/api/render`, {});
    await jobEnd(harness, "render-1");
    await postJson(`${harness.url}/api/render`, { master: true });
    await jobEnd(harness, "render-2");
    await postJson(`${harness.url}/api/render`, { master: true });
    const failed = await jobEnd(harness, "render-3");
    expect(failed.state).toBe("failed");
    const mov = harness.calls.finals[0]!.outPath;
    // The harness renders beside the state folder, so the path is whole.
    const inside = mov;
    expect(await lineage(harness)).toEqual([
      { type: "render-requested", job: "render-1", revision: 0, master: false },
      { type: "render-made", job: "render-1", mov: inside },
      { type: "render-ended", job: "render-1", result: { mov, path: mov, revision: 0 } },
      { type: "render-requested", job: "render-2", revision: 0, master: true },
      { type: "render-made", job: "render-2", mov: inside },
      {
        type: "render-ended",
        job: "render-2",
        result: { mov, path: mov, revision: 0, mastered: `${mov}.mastered.mp4` },
      },
      { type: "render-requested", job: "render-3", revision: 0, master: true },
      { type: "render-made", job: "render-3", mov: inside },
      { type: "render-ended", job: "render-3", error: failed.message },
    ]);
  });

  it("refuses the request, and starts nothing, when the log cannot be written", async () => {
    const harness = await server();
    const dir = join(harness.stateDir, "generated", "earlier");
    await mkdir(dir, { recursive: true });
    const still = join(dir, "hand_1.png");
    await writeFile(still, "png bytes");
    // A folder where the log should be: nothing can be appended to it.
    await mkdir(join(harness.stateDir, "events.jsonl"));

    const asked = await postJson(`${harness.url}/api/art/cover/stills`, { prompt: "Two hosts." });
    expect(asked.status).toBe(500);
    expect(asked.body.error).toMatch(/EISDIR.*events\.jsonl/);
    expect(harness.calls.stillSets).toEqual([]);
    expect((await getJson(`${harness.url}/api/jobs`)).body).toEqual([]);

    const picked = await postJson(`${harness.url}/api/art/cover/pick`, { still });
    expect(picked.status).toBe(500);
    expect(picked.body.error).toMatch(/is filed at .*podcast_cover\.png.*EISDIR.*events\.jsonl/);
    const enhanced = await postJson(`${harness.url}/api/enhance`, { text: "x", target: "still" });
    expect(enhanced.status).toBe(500);
    expect(enhanced.body.error).toMatch(/EISDIR.*events\.jsonl/);
  });

  // Checked by the type checker, which reads this file: each line below is
  // wrong in one way, and the comment above it fails when it compiles.
  it("is typed: a line with a field missing or wrong, or of no known type, does not compile", () => {
    const lines: LogLine[] = [
      // @ts-expect-error a request for stills says how many
      {
        type: "stills-requested",
        job: "stills-1",
        for: { slot: "seg-1" },
        prompt: "A hand.",
        sent: "",
        dir: "generated/stills-1",
        name: "hand",
      },
      // @ts-expect-error a bake-off names its models
      {
        type: "bakeoff-requested",
        job: "bakeoff-1",
        slot: "seg-1",
        still: "s.png",
        prompt: "x",
        seconds: 8,
      },
      // @ts-expect-error art is a cover or a thumbnail
      { type: "art-filed", kind: "poster", still: "s.png", file: "f.png" },
      // @ts-expect-error a still that was filed, or the error, is in the line
      { type: "still-filed", slot: "seg-1", still: "s.png" },
      // @ts-expect-error there is no such line
      { type: "stils", job: "stills-1" },
      // @ts-expect-error a change is committed, not recorded
      { type: "change", revision: 1, ops: [] },
    ];
    expect(lines).toHaveLength(6);
  });
});
