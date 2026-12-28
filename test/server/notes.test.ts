// Goal: the show notes a model writes get into the decisions once, never over what the owner wrote
// meanwhile, and he can undo them; Save files them with the master whose times they have.
// Method: real HTTP over a stand-in for the model.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { AppDeps } from "../../src/server/app.ts";
import {
  cut,
  getJson,
  jobEnd,
  postJson,
  show,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const written = (summary: string) => ({
  summary,
  chapters: [{ title: "Talk", segment: null, at: 0 }],
  heard: "words",
  log: {},
});
const byOwner = (summary: string) => ({
  id: "notes",
  kind: "notes",
  origin: "user",
  reason: "",
  summary,
  chapters: [],
  heard: null,
});

async function episode(overrides: Partial<AppDeps> = {}, stateDir?: string) {
  const harness = await startServer({
    overrides,
    ...(stateDir === undefined ? {} : { stateDir }),
  });
  open.push(harness);
  const { url } = harness;
  const state = async () => (await getJson(`${url}/api/state`)).body as any;
  return {
    harness,
    state,
    notes: async () => (await state()).decisions.find(({ id }: any) => id === "notes"),
    put: async (decision: object) => {
      const { revision } = await state();
      const ops = [{ op: "put", decision }];
      expect((await postJson(`${url}/api/decisions`, { revision, ops })).status).toBe(200);
    },
    step: async (direction: "undo" | "redo") => {
      const { revision } = await state();
      return (await postJson(`${url}/api/${direction}`, { revision })).body;
    },
    ask: () => postJson(`${url}/api/notes/write`, {}),
    end: (job: string) => jobEnd(harness, job),
    run: async (what: "save" | "render") => {
      const asked = await postJson(`${url}/api/${what}`, { master: true });
      return jobEnd(harness, asked.body.job);
    },
    filed: () =>
      readFile(join(harness.libraryDir, "ASSETS/episode99/show_notes.md"), "utf8").catch(
        () => null,
      ),
  };
}

it("writes them as a change that Undo takes back and Redo brings back", async () => {
  const { ask, end, notes, put, step, harness } = await episode();
  await put(byOwner("Mine."));
  const { job } = (await ask()).body;
  expect(await end(job)).toMatchObject({ state: "done", result: { chapters: 1 } });
  expect(await notes()).toMatchObject({ summary: "They talk.", heard: "words" });
  expect((await getJson(`${harness.url}/api/notes`)).body).toEqual({ heard: "words" });
  await step("undo");
  expect(await notes()).toEqual(byOwner("Mine."));
  await step("redo");
  expect(await notes()).toMatchObject({ summary: "They talk." });
});

it("keeps what the owner wrote while they were written, and takes any other edit", async () => {
  const done: ((value: ReturnType<typeof written>) => void)[] = [];
  const { ask, end, notes, put } = await episode({
    writeNotes: () => new Promise((resolve) => done.push(resolve)),
  });
  const first = (await ask()).body.job;
  expect((await ask()).status).toBe(409);
  await put(byOwner("Mine."));
  done[0]!(written("The model's."));
  expect(await end(first)).toMatchObject({
    state: "failed",
    message: expect.stringMatching(/what was there since is kept/),
  });
  expect(await notes()).toEqual(byOwner("Mine."));

  const second = (await ask()).body.job;
  await put(cut("c", 40, 50));
  done[1]!(written("The model's."));
  expect((await end(second)).state).toBe("done");
  expect(await notes()).toMatchObject({ summary: "The model's." });
});

it("is gone on with after a restart, and is not written twice", async () => {
  const stateDir = await tempDir("notes");
  await mkdir(stateDir, { recursive: true });
  const time = "2026-12-28T12:00:00.000Z";
  const decision = byOwner("Written before the stop.");
  const events = [
    { type: "episode-started", from: "defaults", revision: 0, decisions: [show(0, 100)] },
    { type: "notes-requested", job: "notes-r1-1", revision: 0 },
    { type: "change", revision: 1, written: "notes-r1-1", ops: [{ op: "put", decision }] },
  ];
  const lines = events.map((event) => `${JSON.stringify({ time, ...event })}\n`);
  await writeFile(join(stateDir, "events.jsonl"), lines.join(""));
  const placed = await episode({ jobRun: "r2" }, stateDir);
  expect((await placed.end("notes-r1-1")).state).toBe("done");
  expect(await placed.notes()).toEqual(decision);

  const other = await tempDir("notes");
  await writeFile(join(other, "events.jsonl"), lines.slice(0, 2).join(""));
  const asked = await episode({ jobRun: "r2" }, other);
  expect((await asked.end("notes-r1-1")).state).toBe("done");
  expect(await asked.notes()).toMatchObject({ summary: "They talk." });

  // The owner wrote some himself after he asked, and then the server stopped.
  const own = await tempDir("notes");
  const change = { type: "change", revision: 1, ops: [{ op: "put", decision }] };
  const line = `${JSON.stringify({ time, ...change })}\n`;
  await writeFile(join(own, "events.jsonl"), lines.slice(0, 2).join("") + line);
  const kept = await episode({ jobRun: "r2" }, own);
  expect((await kept.end("notes-r1-1")).state).toBe("failed");
  expect(await kept.notes()).toEqual(decision);
});

it("is not saved while it is being written, and leaves a file of the owner's in his folder alone", async () => {
  let done: (value: ReturnType<typeof written>) => void = () => {};
  const { ask, end, run, filed, harness } = await episode({
    writeNotes: () => new Promise((resolve) => (done = resolve)),
  });
  const his = join(harness.assetsDir, "show_notes.md");
  await mkdir(harness.assetsDir, { recursive: true });
  await writeFile(his, "By hand.");
  const { job } = (await ask()).body;
  expect((await postJson(`${harness.url}/api/save`, {})).status).toBe(409);
  done(written("The model's."));
  await end(job);
  await run("render");
  await run("save");
  expect(await filed()).toContain("The model's.");
  expect(await readFile(his, "utf8")).toBe("By hand.");
});

it("has the times of the show that was saved, whatever is edited while Save runs", async () => {
  const { put, state, filed, harness, end } = await episode({
    // The stand-in derive has no shots: the segment's mark is where the chapter is.
    derive: (_episode, decisions) => {
      const cuts = decisions.filter(({ kind }) => kind === "cut").length;
      const marker = { decision: "s", kind: "segment", out: 480 - 240 * cuts } as const;
      return { frames: 960, shots: [], sounds: [], markers: [marker] };
    },
  });
  const chapters = [
    { title: "One", segment: null, at: 0 },
    { title: "Two", segment: "s", at: 480 },
  ];
  await put({ ...byOwner("Mine."), chapters });
  await end((await postJson(`${harness.url}/api/render`, { master: true })).body.job);
  const { revision } = await state();
  const saving = postJson(`${harness.url}/api/save`, {});
  const ops = [{ op: "put", decision: cut("c", 40, 50) }];
  const [{ body }] = await Promise.all([
    saving,
    postJson(`${harness.url}/api/decisions`, { revision, ops }),
  ]);
  const { result } = await end(body.job);
  const text = await filed();
  // Saved with the master, it has that one's times; or the cut was first, and it waited.
  if (text === null) expect(result.note).toMatch(/show notes were not saved/);
  else expect(text).toBe("Mine.\n\n0:00 One\n0:20 Two\n");
});

it("is saved with a master of the show as it is, and stays with the one that is there", async () => {
  const { put, run, filed } = await episode();
  await put(byOwner("Mine."));
  expect((await run("save")).result.note).toMatch(/show notes were not saved/);
  expect(await filed()).toBeNull();
  await run("render");
  expect((await run("save")).result.files).toMatchObject([{ kind: "notes" }, { kind: "final" }]);
  expect(await filed()).toBe("Mine.\n");

  // The master that is there is of before the cut: so are its notes.
  await put(cut("c", 40, 50));
  await put(byOwner("Changed."));
  expect((await run("save")).result.archived).toEqual([]);
  expect(await filed()).toBe("Mine.\n");
  await run("render");
  const { archived } = (await run("save")).result;
  expect(archived).toEqual([]);
  expect(await filed()).toBe("Changed.\n");
});

it("says at Save that what is said changed since they were written", async () => {
  let heard = "words";
  const { ask, end, put, run, filed } = await episode({ heardKey: () => heard });
  await end((await ask()).body.job);
  heard = "other words";
  await put(cut("c", 40, 50));
  await run("render");
  expect((await run("save")).result.note).toMatch(/read them again/);
  expect(await filed()).toContain("They talk.");
});
