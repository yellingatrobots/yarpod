// Goal: no set of stills is ever lost. Any number can be asked for, also at
// once and for one slot; each is in the log before it is answered, each
// alternate as its agent ends; and a server that was stopped shows the same
// afterwards and goes on with the agents that had not ended.
// Method: real HTTP over a stand-in generator whose alternates a test ends
// one at a time; a restart is a second server on the same state folder,
// also after the folder was moved.
import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { isFirstSet } from "../../src/core/generation.ts";
import { VARIETY_OFF } from "../../src/core/variety.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STILLS_COUNT_MAX } from "../../src/core/rules.ts";
import type { StillsView } from "../../src/server/api.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";
import {
  MODELS,
  closing,
  getJson,
  jobEnd,
  postJson,
  segment,
  startServer,
  tempDir,
  type Harness,
  type HarnessOptions,
} from "./helpers.ts";

type Stills = GenerateDeps["stills"];
type Alternate = Awaited<ReturnType<Stills>>[number];

let open: Harness[] = [];
async function server(options?: HarnessOptions): Promise<Harness> {
  const harness = await startServer(options);
  open.push(harness);
  return harness;
}
async function close(harness: Harness): Promise<void> {
  open = open.filter((one) => one !== harness);
  await harness.close();
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const refusing = (name: string) => () => Promise.reject(new Error(`${name} was not asked for`));
const idle: GenerateDeps = {
  models: () => MODELS,
  ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
  balance: async () => ({ credits: 2190 }),
  sent: (request) => `the ${request.kind} scaffold around: ${request.prompt}`,
  stills: refusing("stills"),
  video: refusing("video"),
  collect: refusing("collect"),
  bakeoff: refusing("bakeoff"),
  releaseUnsent: async () => undefined,
  fileStill: refusing("fileStill"),
  fileVideo: refusing("fileVideo"),
  scaleStill: refusing("scaleStill"),
};

/** A generator whose sets a test starts, and whose alternates it ends, by hand. */
function byHand() {
  const sets: {
    request: Parameters<Stills>[0];
    start(): void;
    end(index: number, alternate: Alternate): void;
    fail(error: Error): void;
    /** Every alternate that was asked for has ended. */
    finish(): void;
  }[] = [];
  const stills: Stills = (request, watch) =>
    new Promise((done, fail) => {
      const ended: (Alternate | undefined)[] = Array.from({ length: request.count ?? 3 });
      sets.push({
        request,
        start: () => watch?.started?.(),
        end(index, alternate) {
          ended[index] = alternate;
          watch?.settled?.(index, alternate);
          if (ended.every((one) => one !== undefined)) done(ended as Alternate[]);
        },
        fail,
        finish: () => done(ended.filter((one) => one !== undefined)),
      });
    });
  const handed = (n: number) => vi.waitFor(() => expect(sets.length).toBe(n));
  return { sets, handed, generate: { ...idle, stills } };
}

/** A server with a slot and a closing; each run has a name, as real ones do. */
async function withSlots(generate: GenerateDeps): Promise<Harness> {
  const harness = await server({ overrides: { generate, jobRun: "r1" } });
  const added = await postJson(`${harness.url}/api/decisions`, {
    revision: 0,
    ops: [
      { op: "put", decision: segment("seg-1", 30, "The Tax Audit!") },
      { op: "put", decision: closing() },
    ],
  });
  expect(added.status).toBe(200);
  return harness;
}

async function listed(harness: Harness): Promise<StillsView[]> {
  const { status, body } = await getJson(`${harness.url}/api/stills`);
  expect(status).toBe(200);
  return body as StillsView[];
}
async function logged(harness: Harness): Promise<any[]> {
  const text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
const ask = (harness: Harness, prompt: string, count?: number, target = "slots/seg-1") =>
  postJson(`${harness.url}/api/${target}/stills`, {
    prompt,
    ...(count === undefined ? {} : { count }),
  });
const image = (file: string): Alternate => ({
  kind: "image",
  file,
  reply: "A hand.",
  threadId: "t",
});
const refused: Alternate = { kind: "refused", words: "No." };

describe("sets of stills", () => {
  it("of the art have the show's title when that is asked for, and no other has", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots({
      ...generate,
      sent: ({ prompt, title }) => `${prompt} titled ${title ?? "nothing"}`,
    });
    const body = { prompt: "Two hosts.", count: 1 };
    const titled = async (target: string, more: object) => {
      const before = sets.length;
      const { status } = await postJson(`${harness.url}/api/${target}/stills`, {
        ...body,
        ...more,
      });
      expect(status).toBe(200);
      await handed(before + 1);
      return sets[before]!.request.title;
    };
    expect(await titled("art/thumbnail", { title: false })).toBeUndefined();
    expect(await titled("art/thumbnail", {})).toBeUndefined();
    // A seed for a video has none, and a still that is altered gets none it was not asked for.
    expect(await titled("slots/seg-1", { title: true })).toBeUndefined();
    const still = join(harness.stateDir, "generated", "a_1.png");
    await writeFile(still, "png");
    expect(await titled("art/cover", { title: true, from: still })).toBeUndefined();
    expect(await titled("art/cover", { title: true })).toBe("Yelling at Robots");
    const [set] = await listed(harness);
    expect(set).toMatchObject({ title: "Yelling at Robots", prompt: "Two hosts." });
    const asked = (await logged(harness)).findLast(({ type }) => type === "stills-requested");
    expect(asked).toMatchObject({
      title: "Yelling at Robots",
      sent: "Two hosts. titled Yelling at Robots",
    });
    const refused = await postJson(`${harness.url}/api/art/cover/stills`, { ...body, title: "x" });
    expect(refused).toEqual({ status: 400, body: { error: "title is not true or false" } });
    for (const each of sets) each.finish();
  });

  it("alter a still: a set like any other, from that still, which stays as it is", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots({
      ...generate,
      sent: ({ prompt, alters }) => `${prompt} in ${alters === undefined ? "nothing" : alters}`,
    });
    await ask(harness, "A hand lifts a robot.", 1);
    await handed(1);
    const still = join(sets[0]!.request.outDir, "the_tax_audit_1.png");
    await writeFile(still, "the first");
    sets[0]!.end(0, image(still));
    await jobEnd(harness, "stills-r1-1");

    const change = (body: object, target = "slots/seg-1") =>
      postJson(`${harness.url}/api/${target}/stills`, { prompt: "Make it night.", ...body });
    // Variety is on unless it is said: not for this, where all but the change is to stay.
    expect((await change({ from: still, count: 2 })).status).toBe(200);
    await handed(2);
    const { request } = sets[1]!;
    expect(request).toMatchObject({ prompt: "Make it night.", alters: still, count: 2 });
    expect(request.directions).toEqual([]);
    expect(request.outDir).not.toBe(sets[0]!.request.outDir);
    const [altered, first] = await listed(harness);
    expect(altered).toMatchObject({ from: still, for: { slot: "seg-1" }, styles: [] });
    expect(first).not.toHaveProperty("from");
    expect(await readFile(still, "utf8")).toBe("the first");
    const asked = (await logged(harness)).findLast(({ type }) => type === "stills-requested");
    expect(asked).toMatchObject({
      from: relative(harness.stateDir, still),
      sent: `Make it night. in ${still}`,
      directions: [],
    });

    // The art is altered the same way. A file that is no picture of the episode's is not.
    expect((await change({ from: still, count: 1 }, "art/thumbnail")).status).toBe(200);
    await handed(3);
    expect(sets[2]!.request).toMatchObject({ kind: "thumbnail", alters: still });
    expect((await change({ from: "/etc/hostname" })).status).toBe(403);
    expect((await change({ from: join(harness.stateDir, "generated", "no.png") })).status).toBe(
      404,
    );
    expect((await change({ from: 7 })).status).toBe(400);
    expect(sets).toHaveLength(3);
    for (const set of sets.slice(1)) set.finish();
  });

  it("are in the log before they are answered, and each alternate when its agent ends", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    expect(await listed(harness)).toEqual([]);

    const asked = await ask(harness, "A hand lifts a robot.", 3);
    expect(asked).toEqual({ status: 200, body: { job: "stills-r1-1" } });
    const waiting = {
      for: { slot: "seg-1" },
      job: "stills-r1-1",
      state: "waiting",
      prompt: "A hand lifts a robot.",
      time: expect.stringMatching(/^2026-12-16T/),
      candidates: [null, null, null],
      characters: [],
      styles: expect.any(Array),
    };
    expect(await listed(harness)).toEqual([waiting]);
    await handed(1);

    sets[0]!.start();
    await vi.waitFor(async () => {
      expect(await listed(harness)).toEqual([{ ...waiting, state: "running" }]);
    });
    const file = join(sets[0]!.request.outDir, "the_tax_audit_2.png");
    await writeFile(file, "png");
    sets[0]!.end(1, image(file));
    const picture = { file, reply: "A hand." };
    await vi.waitFor(async () => {
      expect((await listed(harness))[0]!.candidates).toEqual([null, picture, null]);
    });
    sets[0]!.end(2, refused);
    sets[0]!.end(0, { kind: "failed", error: "codex exited with 1" });
    const done = await jobEnd(harness, "stills-r1-1");
    const candidates = [{ failed: "codex exited with 1" }, picture, { refused: "No." }];
    expect(done.result.candidates).toEqual(candidates);
    expect(await listed(harness)).toEqual([{ ...waiting, state: "done", candidates }]);
  });

  it("can be asked for at any time: none takes the place of another, the newest is first", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    // Three at once for one slot, and one for the cover.
    for (const prompt of ["One.", "Two.", "Three."]) {
      expect((await ask(harness, prompt, 1)).status).toBe(200);
    }
    expect((await ask(harness, "Cover.", undefined, "art/cover")).status).toBe(200);
    await handed(4);
    for (const set of sets.slice(0, 3)) set.end(0, refused);
    for (const n of [1, 2, 3]) await jobEnd(harness, `stills-r1-${n}`);
    expect(
      (await listed(harness)).map(({ for: target, prompt, state, candidates }) => [
        target,
        prompt,
        state,
        candidates.length,
      ]),
    ).toEqual([
      [{ art: "cover" }, "Cover.", "waiting", 3],
      [{ slot: "seg-1" }, "Three.", "done", 1],
      [{ slot: "seg-1" }, "Two.", "done", 1],
      [{ slot: "seg-1" }, "One.", "done", 1],
    ]);
  });

  it("are 1 to the most there can be, and no other count is written down", async () => {
    const { generate } = byHand();
    const harness = await withSlots(generate);
    for (const count of [0, STILLS_COUNT_MAX + 1, 2.5]) {
      expect(await ask(harness, "x", count)).toEqual({
        status: 400,
        body: { error: `count is not a whole number from 1 to ${STILLS_COUNT_MAX}` },
      });
    }
    expect(await listed(harness)).toEqual([]);
    expect((await ask(harness, "x", STILLS_COUNT_MAX)).status).toBe(200);
    expect((await listed(harness))[0]!.candidates).toHaveLength(STILLS_COUNT_MAX);
  });

  it("say why one failed as a whole, with what was made before that", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    await ask(harness, "Goodbye.", 2, "slots/closing");
    await handed(1);
    sets[0]!.end(0, refused);
    sets[0]!.fail(new Error("codex is not here"));
    expect(await jobEnd(harness, "stills-r1-1")).toMatchObject({
      state: "failed",
      message: "codex is not here",
    });
    expect(await listed(harness)).toMatchObject([
      { state: "failed", error: "codex is not here", candidates: [{ refused: "No." }, null] },
    ]);
  });
});

describe("events of a set that come at the wrong time", () => {
  it("are left out when an agent ends after the set failed, and the log stays readable", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    await ask(harness, "x", 2);
    await handed(1);
    // All in one turn: the first write is still on its way when the set fails.
    sets[0]!.start();
    sets[0]!.end(0, refused);
    sets[0]!.fail(new Error("codex is not here"));
    await jobEnd(harness, "stills-r1-1");
    sets[0]!.end(1, refused);
    expect(await listed(harness)).toMatchObject([
      { state: "failed", candidates: [{ refused: "No." }, null] },
    ]);
  });

  it("are not written once the server has closed: the episode may have another", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    await ask(harness, "x", 1);
    await handed(1);
    await close(harness);
    const next = await server({
      stateDir: harness.stateDir,
      overrides: { generate, jobRun: "r2" },
    });
    const file = join(harness.stateDir, "events.jsonl");
    const log = await readFile(file, "utf8");
    sets[0]!.start();
    sets[0]!.end(0, refused);
    await new Promise((done) => setTimeout(done, 50));
    expect(await readFile(file, "utf8")).toBe(log);
    // The next server has asked for the agent again: what it does is what counts.
    await handed(2);
    expect(await listed(next)).toMatchObject([{ state: "waiting", candidates: [null] }]);
  });

  it("do not lose a picture when one could not be written: it is found in the folder", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    await ask(harness, "x", 2);
    await handed(1);
    const { outDir, name } = sets[0]!.request;
    const first = join(outDir, `${name}_1.png`);
    const second = join(outDir, `${name}_2.png`);
    await writeFile(first, "png");
    await writeFile(second, "png");
    const log = join(harness.stateDir, "events.jsonl");
    await chmod(log, 0o444);
    sets[0]!.end(0, image(first));
    await new Promise((done) => setTimeout(done, 50));
    await chmod(log, 0o644);
    sets[0]!.end(1, image(second));
    expect(await jobEnd(harness, "stills-r1-1")).toMatchObject({
      state: "failed",
      message: expect.stringContaining("not every still could be written to the event log: EACCES"),
    });
    expect(await listed(harness)).toMatchObject([
      {
        state: "interrupted",
        candidates: [{ file: first, reply: "Found in the set's folder." }, { file: second }],
      },
    ]);
  });

  it("have a job of their own also when two runs of the server have no name", async () => {
    const { handed, generate } = byHand();
    const first = await withSlots(generate);
    await ask(first, "x", 1);
    await close(first);
    const unnamed = { stateDir: first.stateDir, overrides: { generate } };
    const second = await server(unnamed);
    await handed(2);
    await ask(second, "y", 1);
    await close(second);
    const third = await server(unnamed);
    expect((await ask(third, "z", 1)).body).toEqual({ job: "stills-2" });
    expect((await listed(third)).map(({ job }) => job)).toEqual([
      "stills-2",
      "stills-1",
      "stills-r1-1",
    ]);
  });
});

describe("a server that was stopped", () => {
  it("shows every set as it was, also when the episode folder was moved, and says what is gone", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    for (const prompt of ["Older.", "Newer."]) await ask(harness, prompt, 1);
    await handed(2);
    for (const [n, set] of sets.entries()) {
      const { request } = set;
      const file = join(request.outDir, "a_1.png");
      await writeFile(file, "png");
      set.end(0, image(file));
      await jobEnd(harness, `stills-r1-${n + 1}`);
    }
    const before = await listed(harness);
    await close(harness);

    const moved = join(await tempDir("moved"), "state");
    await cp(harness.stateDir, moved, { recursive: true });
    await rm(harness.stateDir, { recursive: true });
    const again = await server({ stateDir: moved, overrides: { generate, jobRun: "r2" } });
    const there = JSON.parse(
      JSON.stringify(before).replaceAll(harness.stateDir, moved),
    ) as StillsView[];
    expect(await listed(again)).toEqual(there);
    // More can be asked for, beside those.
    await ask(again, "Newest.", 1);
    expect((await listed(again)).map((set) => set.prompt)).toEqual(["Newest.", "Newer.", "Older."]);

    const [candidate] = there[1]!.candidates;
    const file = candidate && "file" in candidate ? candidate.file : "";
    await rm(file);
    expect((await listed(again))[2]!.candidates).toEqual([
      { failed: `its picture is no longer at ${file}`, lost: true },
    ]);
    // The page has what it takes to say, as the server does, that this place had its first.
    expect(isFirstSet((await listed(again)).slice(2))).toBe(false);
  });

  it("goes on with the sets it broke off: only the agents that had not ended run again", async () => {
    const { sets, handed, generate } = byHand();
    const harness = await withSlots(generate);
    await ask(harness, "Broken off.", 4);
    await handed(1);
    const { outDir, name } = sets[0]!.request;
    sets[0]!.start();
    sets[0]!.end(0, refused);
    await vi.waitFor(async () => {
      expect((await listed(harness))[0]!.candidates[0]).toEqual({ refused: "No." });
    });
    // The third agent's picture is whole and in place; the fourth's is not.
    await writeFile(join(outDir, `${name}_3.png`), "png");
    await writeFile(join(outDir, `${name}_4.png.0a1b2c.part`), "pn");
    await writeFile(join(outDir, "notes.txt"), "");
    await close(harness);

    const again = await server({
      stateDir: harness.stateDir,
      overrides: { generate, jobRun: "r2" },
    });
    await handed(2);
    // The same set, in the same folder, under the same job.
    expect(sets[1]!.request).toMatchObject({
      prompt: "Broken off.",
      count: 4,
      only: [1, 3],
      outDir,
      name,
    });
    const found = { file: join(outDir, `${name}_3.png`), reply: "Found in the set's folder." };
    expect((await listed(again))[0]!.candidates).toEqual([{ refused: "No." }, null, found, null]);
    expect(again.calls.log).toEqual(["yarpod: stills-r1-1 is picked up where the server left it"]);

    const file = join(outDir, `${name}_2.png`);
    await writeFile(file, "png");
    sets[1]!.end(1, image(file));
    sets[1]!.end(3, refused);
    sets[1]!.finish();
    const done = await jobEnd(again, "stills-r1-1");
    const candidates = [{ refused: "No." }, { file, reply: "A hand." }, found, { refused: "No." }];
    expect(done).toMatchObject({ state: "done", slot: "seg-1", result: { candidates } });
    expect(await listed(again)).toMatchObject([{ state: "done", candidates }]);

    // The next start has nothing left to do.
    const log = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
    await close(again);
    const third = await server({
      stateDir: harness.stateDir,
      overrides: { generate, jobRun: "r3" },
    });
    expect(await listed(third)).toMatchObject([{ state: "done", candidates }]);
    expect(await readFile(join(harness.stateDir, "events.jsonl"), "utf8")).toBe(log);
    expect(sets).toHaveLength(2);
  });
});

it("gives each alternate another direction, the next set too, and a restart the same ones", async () => {
  const { sets, handed, generate } = byHand();
  const harness = await withSlots(generate);
  const vary = (variety: object) =>
    postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "A hand.", count: 3, variety });
  await ask(harness, "A hand.", 4);
  await handed(1);
  await vary({ ...VARIETY_OFF, film: "Pirate film", camera: "random" });
  await handed(2);
  await vary(VARIETY_OFF);
  await handed(3);
  expect((await vary({ film: "random" })).status).toBe(400);
  const [first, second, other] = sets.map(({ request }) => request.directions!);
  // His prompt as written, and then very different unless he says otherwise.
  expect(first![0]).toBe("");
  expect(new Set(first).size).toBe(4);
  expect(other).toEqual(["", "", ""]);
  // The page is told what each was made with.
  const styles = (await listed(harness)).toReversed().map((set) => set.styles);
  expect(styles[0]!.map((style) => Object.keys(style).length)).toEqual([0, 6, 6, 6]);
  expect(styles[1]!.map(({ film }) => film)).toEqual(Array(3).fill("Pirate film"));
  expect(new Set(styles[1]!.map(({ camera }) => camera)).size).toBe(3);
  expect(styles[2]).toEqual([{}, {}, {}]);

  await close(harness);
  const again = byHand();
  await server({
    stateDir: harness.stateDir,
    overrides: { generate: again.generate, jobRun: "r2" },
  });
  await again.handed(3);
  expect(again.sets.map(({ request }) => request.directions)).toEqual([first, second, other]);
});

it("makes one first of two sets that are asked for at once", async () => {
  const { generate } = byHand();
  const harness = await withSlots(generate);
  for (const target of ["slots/seg-1", "art/cover"]) {
    await Promise.all([1, 2].map(() => ask(harness, "A hand.", 1, target)));
    const asked = (await logged(harness)).filter(({ type }) => type === "stills-requested");
    const told = asked.slice(-2).map((event) => (event.directions as string[])[0] === "");
    expect(told).toEqual([true, false]);
  }
});

it("starts each place with the prompt as written, and again only while it has no picture", async () => {
  const { sets, handed, generate } = byHand();
  const harness = await withSlots(generate);
  await ask(harness, "A hand.", 1);
  await handed(1);
  // Another place has a first of its own, and one that is under way counts.
  await ask(harness, "A hand.", 2, "art/cover");
  await handed(2);
  await ask(harness, "A hand.", 1);
  await handed(3);
  const written = () =>
    sets.map(({ request }) => request.directions!.map((direction) => direction === ""));
  expect(written()).toEqual([[true], [true, false], [false]]);
  // Every one of the slot was refused: the next is a first again.
  sets[0]!.end(0, { kind: "refused", words: "No." });
  sets[2]!.end(0, { kind: "refused", words: "No." });
  await jobEnd(harness, "stills-r1-1");
  await jobEnd(harness, "stills-r1-3");
  await ask(harness, "A hand.", 2);
  await handed(4);
  expect(written()[3]).toEqual([true, false]);
});

it("gives the model the picture of each character that the prompt names: plush ones for the cover", async () => {
  const { sets, handed, generate } = byHand();
  const harness = await withSlots(generate);
  const folder = (cast: string) => join(harness.libraryDir, "CHARACTER_REF", cast);
  const files = {
    plushies: ["carl.png", "angel.png", "title.png", ".carl.png"],
    normal: ["carl.jpeg", "josh.jpeg", "josh_full.jpeg", "notes.txt"],
  };
  for (const [cast, names] of Object.entries(files)) {
    await mkdir(folder(cast), { recursive: true });
    for (const name of names) await writeFile(join(folder(cast), name), "x");
  }
  expect((await getJson(`${harness.url}/api/characters`)).body).toEqual({
    plushies: [{ name: "angel" }, { name: "carl" }],
    normal: [{ name: "carl" }, { name: "josh" }, { name: "josh_full" }],
  });
  const prompt = "Josh reads the title to Carl.";
  await ask(harness, prompt, 1, "art/cover");
  await handed(1);
  await ask(harness, prompt, 1);
  await handed(2);
  await ask(harness, "Nobody.", 1, "art/thumbnail");
  await handed(3);
  const given = sets.map(({ request }) => request.references);
  expect(given).toEqual([
    [join(folder("plushies"), "carl.png")],
    [join(folder("normal"), "josh_full.jpeg"), join(folder("normal"), "carl.jpeg")],
    [],
  ]);
  expect((await listed(harness)).map(({ characters }) => characters)).toEqual([
    [],
    ["Josh", "Carl"],
    ["Carl"],
  ]);

  // What a set was asked with is what a restart goes on with, whoever joined the cast since.
  await close(harness);
  const again = byHand();
  await server({
    stateDir: harness.stateDir,
    overrides: { generate: again.generate, jobRun: "r2" },
  });
  await again.handed(3);
  expect(again.sets.map(({ request }) => request.references)).toEqual(given);
});

it("refuses more characters than the model takes, and writes nothing", async () => {
  const harness = await withSlots(idle);
  const folder = join(harness.libraryDir, "CHARACTER_REF", "plushies");
  await mkdir(folder, { recursive: true });
  const names = ["ant", "bee", "cat", "dog", "eel", "fox"];
  for (const name of names) await writeFile(join(folder, `${name}.png`), "x");
  const refused = await ask(harness, names.join(" "), 1, "art/cover");
  expect(refused.status).toBe(422);
  expect(refused.body.error).toContain("names 6 characters");
  expect(await listed(harness)).toEqual([]);
});
