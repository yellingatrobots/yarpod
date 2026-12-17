// Goal: what the server calls holds together: a picker row per model with its
// gate, stills as a job, a video reserved before its job is queued.
// Method: a Generator on a scratch episode folder with a stand-in Comfy client
// and a stand-in codex.
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ComfyClient } from "../../src/generate/comfy.ts";
import { CeilingError, GATE_KINDS, openGenerator } from "../../src/generate/index.ts";

const client: ComfyClient = {
  upload: async () => "uploaded.png",
  submit: async () => "job-1",
  status: async () => ({ state: "succeeded", message: "success" }),
  errorOf: async () => null,
  outputsOf: async () => [{ filename: "out.mp4", subfolder: "video", type: "output" }],
  download: async (_file, target) => writeFile(target, "video", { flag: "wx" }),
  cancel: async () => {},
};

// A codex that says no and makes nothing.
const REFUSING_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
console.log(JSON.stringify({ type: "thread.started", thread_id: "t-" + process.pid }));
fs.writeFileSync(args[args.indexOf("-o") + 1], "I can't create that image.\\n");
`;

describe("openGenerator", () => {
  it("lists every model for a picker with its gate and what each length costs", async () => {
    const generator = openGenerator({ episodeDir: await mkdtemp(join(tmpdir(), "yarpod-ep-")) });
    const models = generator.models();
    expect(models).toHaveLength(19);
    for (const model of models) {
      expect(GATE_KINDS).toContain(model.gate.kind);
      expect(model.costs.length).toBeGreaterThan(0);
      expect(model.costs.every((cost) => cost.credits > 0)).toBe(true);
    }
    expect(generator.ledger.ceilingCredits).toBe(6330);
  });

  it("reserves a video in the episode's ledger before its job is queued", async () => {
    const episodeDir = await mkdtemp(join(tmpdir(), "yarpod-ep-"));
    const generator = openGenerator({
      episodeDir,
      client,
      ceilingUsd: 3,
      sleep: async () => {},
    });
    const request = {
      modelId: "seedance-2-5",
      still: "/stills/hand.png",
      motionPrompt: "The hand lifts him.",
      seconds: 8 as const,
      outDir: episodeDir,
      name: "hand",
    };
    const job = await generator.startVideo(request);
    expect(generator.ledger.totalCredits).toBe(560.8);
    expect(await generator.jobs.settled(job.id)).toMatchObject({
      state: "done",
      label: "Seedance 2.5",
      result: { kind: "accepted", file: join(episodeDir, "hand.mp4") },
    });
    // 3 dollars is 633 credits: a second one does not fit, and no job is made.
    await expect(generator.startVideo({ ...request, name: "hand_b" })).rejects.toThrow(
      CeilingError,
    );
    expect(generator.jobs.list()).toHaveLength(1);
    const ledger = await readFile(join(episodeDir, "yarpod", "credits.jsonl"), "utf8");
    expect(ledger.trim().split("\n")).toHaveLength(1);
  });

  it("ends a set of stills as refused, in Codex's words, when no alternate was made", async () => {
    const episodeDir = await mkdtemp(join(tmpdir(), "yarpod-ep-"));
    const codex = join(episodeDir, "codex");
    await writeFile(codex, REFUSING_CODEX);
    await chmod(codex, 0o755);
    const generator = openGenerator({ episodeDir, stills: { codex, codexHome: episodeDir } });
    const request = {
      kind: "bumper" as const,
      prompt: "A giant hand.",
      count: 2,
      outDir: join(episodeDir, "candidates"),
      name: "hand",
    };
    const job = generator.startStills(request);
    expect(await generator.jobs.settled(job.id)).toMatchObject({
      state: "refused",
      words: "I can't create that image.",
      result: [{ kind: "refused" }, { kind: "refused" }],
    });
    expect(() => generator.startStills(request, "comfy-krea-2")).toThrow(/not built yet/);
  });
});
