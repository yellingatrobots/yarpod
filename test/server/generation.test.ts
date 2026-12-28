// Goal: the setup, Enhance, generation, file and master routes do what
// `docs/design/api.md` says; a finished video becomes the slot's video as a
// new revision and is filed only where it belongs; a job over the ceiling
// sends nothing; `/api/file` serves nothing outside its two folders.
// Method: real HTTP with stand-ins for assist and generate; for the ceiling,
// the real ledger and generation code over a stand-in Comfy client that
// counts its calls; for the master, a stand-in program.
import {
  appendFile,
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComfyClient } from "../../src/generate/index.ts";
import type { StoredEvent } from "../../src/core/events.ts";
import { Ledger } from "../../src/generate/index.ts";
import { openCredits } from "../../src/server/credits.ts";
import { openGeneration } from "../../src/server/generation.ts";
import { master, masterArguments, masteredPathOf } from "../../src/server/master.ts";
import {
  MODELS,
  closing,
  cut,
  getJson,
  jobEnd,
  openEvents,
  media,
  postJson,
  segment,
  slot,
  startServer,
  tempDir,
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

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** A server with one segment and a closing, and a candidate still in the state folder. */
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

const fileUrl = (harness: Harness, path: string) =>
  `${harness.url}/api/file?path=${encodeURIComponent(path)}`;

describe("segment setup and Enhance", () => {
  it("answers a segment's setup without its log, and asks again only after a change", async () => {
    const { harness } = await withSlot();
    const url = `${harness.url}/api/setup/seg-1`;
    const first = await getJson(url);
    expect(first).toEqual({
      status: 200,
      body: { topic: "About seg-1", bullets: ["One.", "Two."] },
    });
    await getJson(url);
    expect(harness.calls.setups).toHaveLength(1);
    expect(harness.calls.setups[0]!.decisions).toHaveLength(3);

    await postJson(`${harness.url}/api/decisions`, {
      revision: 1,
      ops: [{ op: "put", decision: cut("a", 40, 50) }],
    });
    await getJson(url);
    expect(harness.calls.setups).toHaveLength(2);
    expect(harness.calls.setups[1]!.decisions).toHaveLength(4);
    expect((await getJson(`${harness.url}/api/setup/nobody`)).status).toBe(404);
  });

  it("makes a prompt more explicit, passing a still only from the episode's folders", async () => {
    const { harness, still } = await withSlot();
    const url = `${harness.url}/api/enhance`;
    expect(await postJson(url, { text: "a hand", target: "still" })).toEqual({
      status: 200,
      body: { text: "a hand, in detail" },
    });
    expect((await postJson(url, { text: "it lifts", target: "video", still })).status).toBe(200);
    expect(harness.calls.enhances).toEqual([
      { text: "a hand", target: "still" },
      { text: "it lifts", target: "video", still },
    ]);
    expect((await postJson(url, { text: "x", target: "video", still: "/etc/passwd" })).status).toBe(
      403,
    );
    expect((await postJson(url, { text: "", target: "still" })).status).toBe(400);
    expect((await postJson(url, { text: "x", target: "audio" })).status).toBe(400);
    expect(harness.calls.enhances).toHaveLength(2);
  });
});

describe("generation", () => {
  it("says what is left in Comfy, or why that is not known", async () => {
    const { harness } = await withSlot();
    const url = `${harness.url}/api/balance`;
    expect(await getJson(url)).toEqual({ status: 200, body: { credits: 2190 } });
    // Cents at 211 credits to the dollar, asked once for all who ask at the same time.
    let asked = 0;
    const client = {
      balanceCents: async () => {
        asked += 1;
        if (asked === 2) throw new Error("no answer");
        return 1037.956;
      },
    } as unknown as ComfyClient;
    const generate = openGeneration({ ledger: new Ledger(1), client });
    const [one, other] = await Promise.all([generate.balance(), generate.balance()]);
    expect(one.credits).toBeCloseTo(2190.09, 2);
    expect(other).toBe(one);
    expect(asked).toBe(1);
    await expect(generate.balance()).rejects.toThrow("no answer");
    expect((await generate.balance()).credits).toBeCloseTo(2190.09, 2);
  });

  it("lists the models and the ledger as generate gives them", async () => {
    const harness = await server();
    expect((await getJson(`${harness.url}/api/models`)).body).toEqual(MODELS);
    expect((await getJson(`${harness.url}/api/ledger`)).body).toEqual({
      creditsPerUsd: 211,
      ceilingCredits: 6330,
      reservedCredits: 560.8,
    });
  });

  it("makes stills as a job whose candidates are pictures, refusals and failures", async () => {
    const { harness } = await withSlot();
    const events = await openEvents(harness);
    await events.next();
    const started = await postJson(`${harness.url}/api/slots/seg-1/stills`, {
      prompt: "A hand lifts a robot.",
      count: 3,
    });
    expect(started).toEqual({ status: 200, body: { job: "stills-1" } });
    const told: unknown[] = [];
    for (let read = 0; read < 6; read += 1) {
      const { job, kind, state, progress, message } = await events.next();
      expect([job, kind, state]).toEqual(["stills-1", "stills", "running"]);
      told.push([progress, message]);
    }
    expect(told).toEqual([
      [0, undefined],
      [0, "3 agents waiting for a turn"],
      [0, "3 agents working"],
      [0.33, "1 of 3 agents finished"],
      [0.66, "2 of 3 agents finished"],
      [1, "3 of 3 agents finished"],
    ]);
    const done = await events.next();
    events.close();
    const request = harness.calls.stillSets[0]!;
    expect(request).toMatchObject({
      kind: "bumper",
      prompt: "A hand lifts a robot.",
      count: 3,
      name: "the_tax_audit",
    });
    expect(request.outDir.startsWith(join(harness.stateDir, "generated", "stills-"))).toBe(true);
    expect(done).toEqual({
      type: "job",
      job: "stills-1",
      kind: "stills",
      slot: "seg-1",
      state: "done",
      progress: 1,
      result: {
        candidates: [
          { file: join(request.outDir, "the_tax_audit_1.png"), reply: "A hand." },
          { refused: "I can't create that image." },
          { failed: "codex exited with 1" },
        ],
      },
    });
    // A candidate is shown through /api/file.
    const shown = await fetch(fileUrl(harness, done.result.candidates[0].file));
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/png");

    await postJson(`${harness.url}/api/slots/closing/stills`, { prompt: "Goodbye." });
    await jobEnd(harness, "stills-2");
    expect(harness.calls.stillSets[1]).toMatchObject({ kind: "closing", name: "closing" });
    expect(harness.calls.stillSets[1]!.outDir).not.toBe(request.outDir);

    const none = await postJson(`${harness.url}/api/slots/show/stills`, { prompt: "x" });
    expect(none.status).toBe(404);
    expect((await postJson(`${harness.url}/api/slots/seg-1/stills`, {})).status).toBe(400);
  });

  it("sets a finished video as the slot's video in a new revision, filing only in its folders", async () => {
    const { harness, still } = await withSlot();
    const before = await filesUnder(harness.root);
    const started = await postJson(`${harness.url}/api/slots/seg-1/video`, {
      still,
      prompt: "The hand lifts him.",
      model: "seedance",
      seconds: 8,
    });
    expect(started).toEqual({ status: 200, body: { job: "video-1" } });
    const done = await jobEnd(harness, "video-1");
    const assets = harness.assetsDir;
    const filed = join(assets, "BUMPERS", "the_tax_audit.mp4");
    expect(done).toMatchObject({ kind: "video", state: "done" });
    expect(done.result.media).toMatchObject({ path: filed, hasVideo: true });

    expect(harness.calls.videos).toHaveLength(1);
    const request = harness.calls.videos[0]!;
    expect(request).toMatchObject({
      modelId: "seedance",
      still,
      motionPrompt: "The hand lifts him.",
      seconds: 8,
      name: "the_tax_audit",
    });
    expect(request.outDir.startsWith(join(harness.stateDir, "generated", "video-"))).toBe(true);

    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(2);
    const slotted = state.decisions.find((decision: any) => decision.id === "seg-1");
    expect(slotted.slot).toEqual({ ...slot(), video: done.result.media });
    expect(state.decisions.find((decision: any) => decision.id === "closing").slot.video).toBe(
      null,
    );

    // The video and its chosen still are in the episode's folder; everything else new is in the
    // state folder, and the library is as it was.
    expect(await filesUnder(harness.libraryDir)).toEqual([]);
    expect(harness.calls.filed).toEqual([filed, join(assets, "GFX", "the_tax_audit.png")]);
    const made = (await filesUnder(harness.root)).filter((path) => !before.includes(path));
    expect(made).toContain(filed);
    for (const path of made) {
      const where = path.startsWith(`${harness.stateDir}/`) || path.startsWith(`${assets}/`);
      expect(where, path).toBe(true);
    }
    expect((await fetch(fileUrl(harness, filed))).headers.get("content-type")).toBe("video/mp4");

    // The same still is not filed twice.
    await postJson(`${harness.url}/api/slots/seg-1/video`, {
      still,
      prompt: "Again.",
      model: "seedance",
      seconds: 12,
    });
    await jobEnd(harness, "video-2");
    expect(harness.calls.filed.filter((path) => path.includes("/GFX/"))).toHaveLength(1);
  });

  it("files a still once that starts a video in two slots at the same time", async () => {
    const { harness, still } = await withSlot();
    const body = { still, prompt: "He runs.", model: "seedance", seconds: 8 };
    const asked = await Promise.all(
      ["seg-1", "closing"].map((slot) => postJson(`${harness.url}/api/slots/${slot}/video`, body)),
    );
    expect(asked.map(({ status }) => status)).toEqual([200, 200]);
    await Promise.all([jobEnd(harness, "video-1"), jobEnd(harness, "video-2")]);
    expect(harness.calls.filed.filter((path) => path.includes("/GFX/"))).toHaveLength(1);
    expect(harness.calls.filed.filter((path) => path.includes("/BUMPERS/"))).toHaveLength(2);
  });

  it("reports a refusal in the model's words and leaves the slot alone", async () => {
    const { harness, still } = await withSlot({
      overrides: {
        generate: {
          ...(await openStandIn()),
          collect: () => Promise.reject(new Error("not asked for")),
          video: async (request) => ({
            kind: "refused",
            modelId: request.modelId,
            stage: "execution",
            words: "Real people are not allowed.",
          }),
        },
      },
    });
    await postJson(`${harness.url}/api/slots/seg-1/video`, {
      still,
      prompt: "x",
      model: "seedance",
      seconds: 8,
    });
    expect(await jobEnd(harness, "video-1")).toMatchObject({
      state: "done",
      result: { refused: "Real people are not allowed." },
    });
    expect(((await getJson(`${harness.url}/api/state`)).body as any).revision).toBe(1);
    expect(await filesUnder(harness.libraryDir)).toEqual([]);
  });

  it("refuses a video request that cannot run, before any job", async () => {
    const { harness, still } = await withSlot();
    const url = `${harness.url}/api/slots/seg-1/video`;
    const body = { still, prompt: "x", model: "seedance", seconds: 8 };
    expect((await postJson(url, { ...body, model: "nobody" })).status).toBe(400);
    expect((await postJson(url, { ...body, seconds: 9 })).status).toBe(400);
    const short = await postJson(url, { ...body, model: "short-only", seconds: 12 });
    expect(short.body).toEqual({ error: "Short Only does not make 12 s videos" });
    expect((await postJson(url, { ...body, still: "/etc/hostname" })).status).toBe(403);
    expect((await postJson(`${harness.url}/api/slots/show/video`, body)).status).toBe(404);
    expect((await getJson(`${harness.url}/api/jobs`)).body).toEqual([]);
    expect(harness.calls.videos).toEqual([]);
  });

  it("fails a job over the ceiling with the ledger's message and calls nothing", async () => {
    const stateDir = await tempDir("ceiling-state");
    let comfyCalls = 0;
    const count = () => {
      comfyCalls += 1;
      return Promise.reject(new Error("Comfy must not be called"));
    };
    const client: ComfyClient = {
      upload: count,
      submit: count,
      status: count,
      errorOf: count,
      outputsOf: count,
      download: count,
      cancel: count,
      balanceCents: count,
    };
    // One dollar: 211 credits, under what any 8 s video reserves here.
    const events: StoredEvent[] = [];
    const ledger = await openCredits(
      {
        events: () => events,
        record: async ({ type, ...fields }) =>
          void events.push({ type, fields, line: events.length + 1 }),
      },
      join(stateDir, "ledger.jsonl"),
      1,
    );
    const generate = openGeneration({ ledger, client, sleep: async () => {} });
    const { harness, still } = await withSlot({ stateDir, overrides: { generate } });
    const model = generate.models().find((candidate) => (candidate.credits8 ?? 0) > 211);
    expect(model).toBeDefined();

    await postJson(`${harness.url}/api/slots/seg-1/video`, {
      still,
      prompt: "The hand lifts him.",
      model: model!.id,
      seconds: 8,
    });
    const ended = await jobEnd(harness, "video-1");
    expect(ended.state).toBe("failed");
    expect(ended.message).toMatch(
      /of the ceiling of 211\.00 are already reserved\. Nothing was sent\./,
    );

    await postJson(`${harness.url}/api/bakeoff`, {
      slot: "seg-1",
      still,
      prompt: "The hand lifts him.",
      seconds: 8,
      models: [model!.id],
    });
    expect((await jobEnd(harness, "bakeoff-1")).message).toMatch(/Nothing was sent\./);

    expect(comfyCalls).toBe(0);
    expect(await filesUnder(harness.libraryDir)).toEqual([]);
    expect((await getJson(`${harness.url}/api/ledger`)).body).toEqual({
      creditsPerUsd: 211,
      ceilingCredits: 211,
      reservedCredits: 0,
    });
    expect(((await getJson(`${harness.url}/api/state`)).body as any).revision).toBe(1);
  });

  it("runs a bake-off as one job with an entry per model", async () => {
    const { harness, still } = await withSlot();
    const started = await postJson(`${harness.url}/api/bakeoff`, {
      slot: "seg-1",
      still,
      prompt: "The hand lifts him.",
      seconds: 8,
      models: ["seedance", "short-only"],
    });
    expect(started).toEqual({ status: 200, body: { job: "bakeoff-1" } });
    const done = await jobEnd(harness, "bakeoff-1");
    const request = harness.calls.bakeoffs[0]!;
    expect(request).toMatchObject({ modelIds: ["seedance", "short-only"], still, seconds: 8 });
    expect(done.result).toEqual([
      {
        model: "seedance",
        media: expect.objectContaining({ path: join(request.outDir, "bakeoff_seedance.mp4") }),
        seconds: expect.any(Number),
      },
      { model: "short-only", refused: "No real people.", seconds: expect.any(Number) },
    ]);
    // Candidates stay in the state folder: none is filed until one is picked.
    expect(await filesUnder(harness.libraryDir)).toEqual([]);
    expect(((await getJson(`${harness.url}/api/state`)).body as any).revision).toBe(1);
  });
});

/** The harness's own stand-in for generate, to change one function of. */
async function openStandIn() {
  const harness = await startServer();
  await harness.close();
  return {
    models: () => MODELS,
    ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
    balance: async () => ({ credits: 2190 }),
    sent: () => "not asked for",
    stills: () => Promise.reject(new Error("not asked for")),
    video: () => Promise.reject(new Error("not asked for")),
    collect: () => Promise.reject(new Error("not asked for")),
    bakeoff: () => Promise.reject(new Error("not asked for")),
    releaseUnsent: async () => undefined,
    fileStill: () => Promise.reject(new Error("not asked for")),
    fileVideo: () => Promise.reject(new Error("not asked for")),
    scaleStill: () => Promise.reject(new Error("not asked for")),
  };
}

// A codex that keeps what it was handed, says no and makes nothing.
const KEEPING_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.writeFileSync(process.env.YARPOD_TEST_HANDED, args[args.length - 1]);
console.log(JSON.stringify({ type: "thread.started", thread_id: "t-1" }));
fs.writeFileSync(args[args.indexOf("-o") + 1], "I can't create that image.\\n");
`;

/** A Codex that refuses, but not before the test's file is there. */
const WAITING_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
console.log(JSON.stringify({ type: "thread.started", thread_id: "t-" + process.pid }));
function end() {
  if (!fs.existsSync(process.env.YARPOD_TEST_GO)) return setTimeout(end, 20);
  fs.writeFileSync(args[args.indexOf("-o") + 1], "I can't create that image.\\n");
}
end();
`;

describe("a set of stills that waits its turn", () => {
  it("starts its agents, and tells its watcher so, only when one of the two sets before it has ended", async () => {
    const dir = await tempDir("turn");
    const codex = join(dir, "codex");
    await writeFile(codex, WAITING_CODEX);
    await chmod(codex, 0o755);
    const go = join(dir, "go");
    const generate = openGeneration({
      ledger: new Ledger(1),
      stills: {
        codex,
        codexHome: dir,
        deadlineMs: 20_000,
        environment: { ...process.env, YARPOD_TEST_GO: go },
      },
    });
    const started: number[] = [];
    const set = (n: number) =>
      generate.stills(
        { kind: "cover", prompt: "Two hosts.", count: 1, outDir: join(dir, `out-${n}`), name: "c" },
        { started: () => started.push(n) },
      );
    const sets = [set(1), set(2), set(3)];
    // The first two start side by side, in either order.
    await vi.waitFor(() => expect(started.toSorted((a, b) => a - b)).toEqual([1, 2]));
    // Time enough for the third to start, were nothing holding it.
    await new Promise((done) => setTimeout(done, 200));
    expect(started).toHaveLength(2);
    await writeFile(go, "");
    const ended = await Promise.all(sets);
    expect(started).toHaveLength(3);
    expect(started[2]).toBe(3);
    expect(ended.map(([alternate]) => alternate?.kind)).toEqual(["refused", "refused", "refused"]);
  });
});

describe("what a stills request sends", () => {
  it("is the text Codex is handed for the image model, with the owner's prompt in it", async () => {
    const dir = await tempDir("sent");
    const codex = join(dir, "codex");
    await writeFile(codex, KEEPING_CODEX);
    await chmod(codex, 0o755);
    const handed = join(dir, "handed.txt");
    const generate = openGeneration({
      ledger: new Ledger(1),
      stills: {
        codex,
        codexHome: dir,
        environment: { ...process.env, YARPOD_TEST_HANDED: handed },
      },
    });
    const request = {
      kind: "cover",
      prompt: "Two plush hosts on a couch.",
      count: 1,
      outDir: join(dir, "out"),
      name: "podcast_cover",
    } as const;
    const sent = generate.sent(request);
    expect(sent).toContain("Primary request: Two plush hosts on a couch.");
    expect(sent.length).toBeGreaterThan(request.prompt.length + 200);

    // A watcher is told through the queue the set waits its turn in.
    const told: unknown[] = [];
    const watch = {
      started: () => told.push("started"),
      settled: (index: number, alternate: { kind: string }) => told.push([index, alternate.kind]),
    };
    expect(await generate.stills(request, watch)).toEqual([
      { kind: "refused", words: "I can't create that image." },
    ]);
    expect(told).toEqual(["started", [0, "refused"]]);
    expect(await readFile(handed, "utf8")).toContain(sent);
  });
});

describe("/api/file", () => {
  it("serves a picture or a video from the state folder or the episode's library folder only", async () => {
    const { harness, still } = await withSlot();
    const assets = join(harness.libraryDir, "ASSETS", "episode99", "GFX");
    const other = join(harness.libraryDir, "ASSETS", "episode98");
    await mkdir(assets, { recursive: true });
    await mkdir(other, { recursive: true });
    await writeFile(join(assets, "filed.jpg"), "jpeg bytes");
    await writeFile(join(other, "theirs.png"), "another episode");
    const secret = join(harness.root, "secret.png");
    await writeFile(secret, "PRIVATE BYTES");
    const link = join(harness.stateDir, "generated", "link.png");
    await symlink(secret, link);
    const linkedDir = join(harness.stateDir, "generated", "out");
    await symlink(harness.root, linkedDir);

    const inside = await fetch(fileUrl(harness, still));
    expect(inside.status).toBe(200);
    expect(await inside.text()).toBe("png bytes");
    expect((await fetch(fileUrl(harness, join(assets, "filed.jpg")))).status).toBe(200);

    const refused: [string, number][] = [
      [secret, 403],
      [`${harness.stateDir}/generated/../../secret.png`, 403],
      [`${assets}/../../episode98/theirs.png`, 403],
      [join(other, "theirs.png"), 403],
      [link, 403],
      [join(linkedDir, "secret.png"), 403],
      [join(harness.stateDir, "decisions.json"), 403],
      [join(harness.stateDir, "generated", "nothing.png"), 404],
      [join(harness.stateDir, "generated"), 403],
      ["generated/earlier/hand_1.png", 400],
    ];
    for (const [path, status] of refused) {
      const answer = await fetch(fileUrl(harness, path));
      expect(answer.status, path).toBe(status);
      expect(await answer.text(), path).not.toContain("PRIVATE BYTES");
    }
    expect((await fetch(`${harness.url}/api/file`)).status).toBe(400);
  });
});

describe("render and master", () => {
  it("masters the final render when asked, and says where both files are", async () => {
    const harness = await server();
    const events = await openEvents(harness);
    await events.next();
    await postJson(`${harness.url}/api/render`, { master: true });
    const done = await jobEnd(harness, "render-1");
    const mov = harness.calls.finals[0]!.outPath;
    expect(done).toMatchObject({
      kind: "render",
      state: "done",
      progress: 1,
      result: {
        mov,
        mastered: mov.replace(/\.mov$/, "_mastered.mp4"),
        // And in the episode's folder, by the name it is published under.
        final: join(harness.assetsDir, "yelling_at_robots_s01_e99.mp4"),
      },
    });
    expect(harness.calls.masters).toEqual([mov]);
    const seen: any[] = [];
    for (let event = await events.next(); event.state !== "done"; event = await events.next()) {
      seen.push(event);
    }
    events.close();
    expect(seen.at(-1)).toMatchObject({ state: "running", progress: 1, message: "mastering" });

    await postJson(`${harness.url}/api/render`, {});
    const plain = await jobEnd(harness, "render-2");
    expect(plain.result.mov).toBe(mov);
    expect(plain.result).not.toHaveProperty("mastered");
    expect(harness.calls.masters).toHaveLength(1);
    expect((await postJson(`${harness.url}/api/render`, { master: "yes" })).status).toBe(400);
  });

  it("fails the job when mastering fails, naming the render that exists", async () => {
    const harness = await server({
      overrides: { master: () => Promise.reject(new Error("podio master failed (1)")) },
    });
    await postJson(`${harness.url}/api/render`, { master: true });
    const ended = await jobEnd(harness, "render-1");
    expect(ended.state).toBe("failed");
    expect(ended.message).toBe(
      `the render is at ${harness.calls.finals[0]!.outPath}, but it was not mastered: podio master failed (1)`,
    );
  });

  it("runs the master program on the .mov with its output named, within a deadline", async () => {
    expect(masteredPathOf("/final/episode-29-revision-3.mov")).toBe(
      "/final/episode-29-revision-3_mastered.mp4",
    );
    expect(masterArguments("/final/e.mov")).toEqual([
      "master",
      "/final/e.mov",
      "--out",
      "/final/e_mastered.mp4",
    ]);

    const dir = await tempDir("master");
    const mov = join(dir, "show.mov");
    const program = join(dir, "podio.mjs");
    // Stands in for podio: writes its arguments to the file named after --out.
    await writeFile(
      program,
      'import { writeFileSync } from "node:fs";\n' +
        "const args = process.argv.slice(2);\n" +
        'if (args[1].endsWith("bad.mov")) { console.error("no PCM audio"); process.exit(3); }\n' +
        'if (args[1].endsWith("slow.mov")) setTimeout(() => {}, 60_000);\n' +
        'else if (!args[1].endsWith("none.mov")) writeFileSync(args[args.indexOf("--out") + 1], args.join(" "));\n',
    );
    const command = [process.execPath, program];
    const mastered = await master(mov, { command });
    expect(mastered).toBe(join(dir, "show_mastered.mp4"));
    expect(await readFile(mastered, "utf8")).toBe(`master ${mov} --out ${mastered}`);

    await expect(master(join(dir, "bad.mov"), { command })).rejects.toThrow(
      "podio master failed (3): no PCM audio",
    );
    await expect(master(join(dir, "none.mov"), { command })).rejects.toThrow(
      /ended well but wrote no .*none_mastered\.mp4/,
    );
    await expect(master(join(dir, "slow.mov"), { command, deadlineMs: 200 })).rejects.toThrow(
      "podio master passed its deadline of 0.2 s",
    );
  });
});

it("puts the video in the slot that the owner picks, from a job or from a bake-off, and Undo takes it back", async () => {
  const harness = await server();
  const prompted = segment("seg-1", 30, "Audit");
  await postJson(`${harness.url}/api/decisions`, {
    revision: 0,
    ops: [{ op: "put", decision: prompted }],
  });
  const files = ["one", "two"].map((name) => join(harness.stateDir, "generated", `${name}.mp4`));
  await mkdir(join(harness.stateDir, "generated"), { recursive: true });
  for (const file of files) await writeFile(file, "mp4");
  const time = "2026-12-16T12:00:00.000Z";
  const asked = { still: "generated/a.png", prompt: "p", seconds: 8, slot: "seg-1", time };
  const lines = [
    { type: "video-requested", job: "video-x", model: "kling", name: "a", ...asked },
    { type: "video-made", job: "video-x", file: "generated/one.mp4" },
    { type: "video-ended", job: "video-x", outcome: { failed: "its slot was not set" } },
    { type: "bakeoff-requested", job: "bake-x", models: ["kling", "veo"], ...asked },
    ...["kling", "veo"].map((model) => ({
      type: "bakeoff-result",
      job: "bake-x",
      result:
        model === "veo"
          ? { model, seconds: 60, media: media(files[1]!, 192) }
          : { model, seconds: 60, refused: "No." },
    })),
    { type: "bakeoff-ended", job: "bake-x" },
  ];
  open = open.filter((one) => one !== harness);
  await harness.close();
  const log = join(harness.stateDir, "events.jsonl");
  await appendFile(log, lines.map((line) => `${JSON.stringify({ time, ...line })}\n`).join(""));
  const again = await server({ stateDir: harness.stateDir });
  const pick = (body: object, slot = "seg-1") =>
    postJson(`${again.url}/api/slots/${slot}/pick`, body);
  const inSlot = (state: any) =>
    state.decisions.find(({ id }: any) => id === "seg-1").slot.video?.path ?? null;

  // Also one that ended without its slot, under an older yarpod.
  expect(inSlot((await pick({ job: "video-x" })).body)).toBe(files[0]);
  // One of a bake-off is filed in the episode's folder when it is picked, once, by the slot's name.
  const filed = join(again.assetsDir, "BUMPERS", "audit.mp4");
  expect(inSlot((await pick({ job: "bake-x", model: "veo" })).body)).toBe(filed);
  const { bakeoffs } = (await getJson(`${again.url}/api/videos`)).body as any;
  expect(bakeoffs[0].results.at(-1).media.path).toBe(filed);
  const { body } = await postJson(`${again.url}/api/undo`, { revision: 3 });
  expect(inSlot(body.state)).toBe(files[0]);

  expect((await pick({ job: "bake-x", model: "veo" })).status).toBe(200);
  expect(again.calls.filed).toEqual([filed]);

  expect((await pick({ job: "bake-x", model: "kling" })).status).toBe(404);
  expect((await pick({ job: "nobody" })).status).toBe(404);
  expect((await pick({ job: "video-x" }, "nope")).status).toBe(404);
  expect((await pick({})).status).toBe(400);
  await rm(files[0]!);
  expect((await pick({ job: "video-x" })).body.error).toContain("no longer at");
});
