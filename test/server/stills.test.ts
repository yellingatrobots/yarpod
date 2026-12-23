// Goal: the page can always ask what stills there are. `GET /api/stills` has
// the newest set for each slot and each kind of art: a place for every
// alternate from the moment the set is asked for, each filled as its agent
// ends, and the sets of earlier runs of the server, read from the event log.
// Method: real HTTP over a stand-in generator whose alternates a test ends
// one at a time; a restart on the same state folder; the registry by itself
// under a property.
import { fc, test } from "@fast-check/vitest";
import { appendFile, chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { STILLS_COUNT_MAX } from "../../src/core/rules.ts";
import type { StillCandidate, StillsView } from "../../src/server/api.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";
import { createStillSets, stillsInLog } from "../../src/server/stills.ts";
import {
  closing,
  getJson,
  jobEnd,
  openEvents,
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
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

/** A generator whose sets wait to be started and whose alternates a test ends by hand. */
function byHand() {
  const sets: {
    request: Parameters<Stills>[0];
    start(): void;
    end(index: number, alternate: Alternate): void;
    fail(error: Error): void;
  }[] = [];
  const stills: Stills = (request, watch) =>
    new Promise((done, fail) => {
      const count = request.count ?? 3;
      const ended: (Alternate | undefined)[] = Array.from({ length: count });
      sets.push({
        request,
        start: () => watch?.started?.(),
        end(index, alternate) {
          ended[index] = alternate;
          watch?.settled?.(index, alternate);
          if (ended.every((one) => one !== undefined)) done(ended as Alternate[]);
        },
        fail,
      });
    });
  return { sets, stills };
}

/** A generate that makes stills as a test says and does nothing else. */
function generateWith(stills: Stills): GenerateDeps {
  const refusing = (name: string) => () => Promise.reject(new Error(`${name} was not asked for`));
  return {
    models: () => [],
    ledger: () => ({ creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
    sent: (request) => `the ${request.kind} scaffold around: ${request.prompt}`,
    stills,
    video: refusing("video"),
    bakeoff: refusing("bakeoff"),
    fileStill: refusing("fileStill"),
    fileVideo: refusing("fileVideo"),
    scaleStill: refusing("scaleStill"),
  };
}

async function withSlots(stills: Stills, stateDir?: string): Promise<Harness> {
  const harness = await server({
    ...(stateDir === undefined ? {} : { stateDir }),
    overrides: { generate: generateWith(stills) },
  });
  if (stateDir === undefined) {
    const added = await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [
        { op: "put", decision: segment("seg-1", 30, "The Tax Audit!") },
        { op: "put", decision: closing() },
      ],
    });
    expect(added.status).toBe(200);
  }
  return harness;
}

async function listed(harness: Harness): Promise<StillsView[]> {
  const { status, body } = await getJson(`${harness.url}/api/stills`);
  expect(status).toBe(200);
  return body as StillsView[];
}

/** Wait for the stand-in generator to be handed its nth set. */
async function handed(sets: readonly unknown[], n: number): Promise<void> {
  for (let attempt = 0; attempt < 200 && sets.length < n; attempt += 1) {
    await new Promise((done) => setTimeout(done, 5));
  }
  expect(sets.length).toBeGreaterThanOrEqual(n);
}

const image = (file: string): Alternate => ({
  kind: "image",
  file,
  reply: "A hand.",
  threadId: "t",
});

describe("GET /api/stills", () => {
  it("has a place for every alternate at once, fills each as its agent ends, and says so in the job", async () => {
    const { sets, stills } = byHand();
    const harness = await withSlots(stills);
    expect(await listed(harness)).toEqual([]);
    const events = await openEvents(harness);
    await events.next();

    const asked = await postJson(`${harness.url}/api/slots/seg-1/stills`, {
      prompt: "A hand lifts a robot.",
      count: 5,
    });
    expect(asked).toEqual({ status: 200, body: { job: "stills-1" } });
    await handed(sets, 1);
    expect(sets[0]!.request.count).toBe(5);
    const waiting = {
      for: { slot: "seg-1" },
      job: "stills-1",
      state: "waiting",
      prompt: "A hand lifts a robot.",
      time: "2026-12-16T12:00:00.000Z",
      candidates: [null, null, null, null, null],
    };
    expect(await listed(harness)).toEqual([waiting]);

    sets[0]!.start();
    expect(await listed(harness)).toEqual([{ ...waiting, state: "running" }]);

    const file = join(sets[0]!.request.outDir, "the_tax_audit_4.png");
    await writeFile(file, "png");
    sets[0]!.end(3, image(file));
    sets[0]!.end(0, { kind: "refused", words: "No." });
    const part: (StillCandidate | null)[] = [
      { refused: "No." },
      null,
      null,
      { file, reply: "A hand." },
      null,
    ];
    expect(await listed(harness)).toEqual([{ ...waiting, state: "running", candidates: part }]);

    sets[0]!.end(1, { kind: "failed", error: "codex exited with 1" });
    sets[0]!.end(2, { kind: "failed", error: "codex exited with 1" });
    sets[0]!.end(4, { kind: "failed", error: "codex exited with 1" });
    const done = await jobEnd(harness, "stills-1");
    const whole = [
      { refused: "No." },
      { failed: "codex exited with 1" },
      { failed: "codex exited with 1" },
      { file, reply: "A hand." },
      { failed: "codex exited with 1" },
    ];
    expect(done.result.candidates).toEqual(whole);
    expect(await listed(harness)).toEqual([{ ...waiting, state: "done", candidates: whole }]);

    // One event when the job starts, one for each thing it says, one when it ends: no more.
    const told: unknown[] = [];
    for (let read = 0; read < 9; read += 1) {
      const { job, state, progress, message } = await events.next();
      told.push([job, state, progress, message]);
    }
    events.close();
    expect(told).toEqual([
      ["stills-1", "running", 0, undefined],
      ["stills-1", "running", 0, "5 agents waiting for a turn"],
      ["stills-1", "running", 0, "5 agents working"],
      ["stills-1", "running", 0.2, "1 of 5 agents finished"],
      ["stills-1", "running", 0.4, "2 of 5 agents finished"],
      ["stills-1", "running", 0.6, "3 of 5 agents finished"],
      ["stills-1", "running", 0.8, "4 of 5 agents finished"],
      ["stills-1", "running", 1, "5 of 5 agents finished"],
      ["stills-1", "done", 1, undefined],
    ]);
  });

  it("refuses a second set for a slot while its first is being made, and takes one for another target", async () => {
    const { sets, stills } = byHand();
    const harness = await withSlots(stills);
    await postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "One.", count: 1 });
    const again = await postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "Two." });
    expect(again).toEqual({
      status: 409,
      body: { error: "stills for this are still being made" },
    });
    const other = await postJson(`${harness.url}/api/art/cover/stills`, { prompt: "Cover." });
    expect(other.status).toBe(200);
    const cover = await postJson(`${harness.url}/api/art/cover/stills`, { prompt: "Again." });
    expect(cover.status).toBe(409);
    const thumbnail = await postJson(`${harness.url}/api/art/thumbnail/stills`, { prompt: "x" });
    expect(thumbnail.status).toBe(200);
    await handed(sets, 3);
    expect((await listed(harness)).map((set) => [set.for, set.candidates.length])).toEqual([
      [{ slot: "seg-1" }, 1],
      [{ art: "cover" }, 3],
      [{ art: "thumbnail" }, 3],
    ]);
    expect(sets).toHaveLength(3);

    sets[0]!.end(0, { kind: "refused", words: "No." });
    await jobEnd(harness, "stills-1");
    const after = await postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "Two." });
    expect(after.status).toBe(200);
    await handed(sets, 4);
    const [slot] = (await listed(harness)).filter((set) => "slot" in set.for);
    expect(slot).toMatchObject({ job: "stills-4", state: "waiting", prompt: "Two." });
  });

  it("takes 1 to the most stills there can be, and no other count", async () => {
    const { stills } = byHand();
    const harness = await withSlots(stills);
    for (const count of [0, STILLS_COUNT_MAX + 1, 2.5, "3"]) {
      const refused = await postJson(`${harness.url}/api/slots/seg-1/stills`, {
        prompt: "x",
        count,
      });
      expect(refused).toEqual({
        status: 400,
        body: { error: `count is not a whole number from 1 to ${STILLS_COUNT_MAX}` },
      });
    }
    expect(await listed(harness)).toEqual([]);
    const most = await postJson(`${harness.url}/api/slots/seg-1/stills`, {
      prompt: "x",
      count: STILLS_COUNT_MAX,
    });
    expect(most.status).toBe(200);
    expect((await listed(harness))[0]!.candidates).toHaveLength(STILLS_COUNT_MAX);
  });

  it("says why a set failed as a whole, and lets the next one start", async () => {
    const { sets, stills } = byHand();
    const harness = await withSlots(stills);
    await postJson(`${harness.url}/api/slots/closing/stills`, { prompt: "Goodbye.", count: 2 });
    await handed(sets, 1);
    sets[0]!.start();
    sets[0]!.end(0, { kind: "refused", words: "No." });
    sets[0]!.fail(new Error("codex is not here"));
    expect(await jobEnd(harness, "stills-1")).toMatchObject({ state: "failed" });
    expect(await listed(harness)).toMatchObject([
      { state: "failed", error: "codex is not here", candidates: [{ refused: "No." }, null] },
    ]);
    const next = await postJson(`${harness.url}/api/slots/closing/stills`, { prompt: "Bye." });
    expect(next.status).toBe(200);
  });

  it("keeps the pictures of a set whose line could not be written, and says the set failed", async () => {
    const { sets, stills } = byHand();
    const harness = await withSlots(stills);
    // A log that can be read and not added to.
    await chmod(join(harness.stateDir, "events.jsonl"), 0o444);
    await postJson(`${harness.url}/api/art/cover/stills`, { prompt: "Two hosts.", count: 2 });
    await handed(sets, 1);
    sets[0]!.start();
    const file = join(sets[0]!.request.outDir, "podcast_cover_1.png");
    await writeFile(file, "png");
    sets[0]!.end(0, image(file));
    sets[0]!.end(1, { kind: "refused", words: "No." });
    const ended = await jobEnd(harness, "stills-1");
    expect(ended).toMatchObject({ state: "failed" });
    expect(ended.message).toMatch(/the stills were made, but the event log could not be written/);
    expect(await listed(harness)).toEqual([
      {
        for: { art: "cover" },
        job: "stills-1",
        state: "failed",
        prompt: "Two hosts.",
        time: "2026-12-16T12:00:00.000Z",
        candidates: [{ file, reply: "A hand." }, { refused: "No." }],
        error: ended.message,
      },
    ]);
    // The set ended, so the next one is taken.
    const next = await postJson(`${harness.url}/api/art/cover/stills`, { prompt: "Again." });
    expect(next.status).toBe(200);
  });

  it("still has a set after the server is started again, and says which pictures are gone", async () => {
    const { sets, stills } = byHand();
    const harness = await withSlots(stills);
    await postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "A hand.", count: 2 });
    await handed(sets, 1);
    const dir = sets[0]!.request.outDir;
    await writeFile(join(dir, "a_1.png"), "png");
    await writeFile(join(dir, "a_2.png"), "png");
    sets[0]!.end(0, image(join(dir, "a_1.png")));
    sets[0]!.end(1, image(join(dir, "a_2.png")));
    await jobEnd(harness, "stills-1");
    // A set that failed as a whole is not in the log with candidates: after a
    // restart the one before it is the newest that has any.
    await postJson(`${harness.url}/api/slots/seg-1/stills`, { prompt: "Worse.", count: 1 });
    await handed(sets, 2);
    sets[1]!.fail(new Error("codex is not here"));
    await jobEnd(harness, "stills-2");
    await harness.close();
    open = open.filter((one) => one !== harness);
    await rm(join(dir, "a_2.png"));

    const again = await withSlots(byHand().stills, harness.stateDir);
    expect(await listed(again)).toEqual([
      {
        for: { slot: "seg-1" },
        job: "stills-1",
        state: "done",
        prompt: "A hand.",
        time: expect.stringMatching(/^2026-12-16T/),
        candidates: [
          { file: join(dir, "a_1.png"), reply: "A hand." },
          { failed: `its picture is no longer at ${join(dir, "a_2.png")}` },
        ],
      },
    ]);
    // A new set of this run takes its place.
    await postJson(`${again.url}/api/slots/seg-1/stills`, { prompt: "Newer.", count: 1 });
    expect(await listed(again)).toMatchObject([{ state: "waiting", prompt: "Newer." }]);
  });
});

describe("the stills in the event log", () => {
  const line = (fields: object) =>
    `${JSON.stringify({ time: "2026-12-16T00:00:01.000Z", type: "stills", ...fields })}\n`;

  it("is empty when there is no log, passes over a torn line and says so", async () => {
    const dir = await tempDir("stills-log");
    const path = join(dir, "events.jsonl");
    const said: string[] = [];
    expect(await stillsInLog(path, (message) => said.push(message))).toEqual(new Map());
    await mkdir(dir, { recursive: true });
    const set = { job: "stills-1", for: { art: "cover" }, prompt: "p", sent: "s", candidates: [] };
    await writeFile(path, `${line(set)}{"time":"2026-12-16T00:00:02.000Z","type":"sti\n`);
    const sets = await stillsInLog(path, (message) => said.push(message));
    expect([...sets.keys()]).toEqual(["art:cover"]);
    expect(said).toEqual([`${path} line 2 is not JSON: passed over while reading the stills`]);
  });

  it("refuses a stills line that does not say what a stills line says", async () => {
    const dir = await tempDir("stills-log");
    const path = join(dir, "events.jsonl");
    await writeFile(
      path,
      line({ job: "stills-1", for: { art: "poster" }, prompt: "p", candidates: [] }),
    );
    await expect(stillsInLog(path, () => {})).rejects.toThrow(/line 1: a stills line without/);
    await writeFile(
      path,
      line({ job: "stills-1", for: { slot: "a" }, prompt: "p", candidates: [{ made: "x" }] }),
    );
    await expect(stillsInLog(path, () => {})).rejects.toThrow(
      /line 1: a candidate of no known kind/,
    );
    // Read again once the line is mended: a failed read is not kept.
    const sets = createStillSets({ eventsPath: path, now: () => new Date(0), log: () => {} });
    await expect(sets.list()).rejects.toThrow(/no known kind/);
    await writeFile(path, "");
    await appendFile(
      path,
      line({ job: "stills-2", for: { slot: "a" }, prompt: "p", candidates: [] }),
    );
    expect(await sets.list()).toMatchObject([{ job: "stills-2", state: "done" }]);
  });
});

describe("a set of stills", () => {
  test.prop([
    fc
      .integer({ min: 1, max: STILLS_COUNT_MAX })
      .chain((count) =>
        fc.tuple(
          fc.shuffledSubarray(Array.from({ length: count }, (_, index) => index)),
          fc.constant(count),
        ),
      ),
  ])(
    "shows exactly the alternates that ended, in their places, whatever the order",
    async ([order, count]) => {
      const dir = await tempDir("stills-set");
      const sets = createStillSets({
        eventsPath: join(dir, "events.jsonl"),
        now: () => new Date(0),
        log: () => {},
      });
      const target = { slot: "seg-1" };
      const set = sets.begin({ for: target, job: "stills-1", prompt: "p", count });
      set.started();
      for (const [n, index] of order.entries()) {
        set.settled(index, { refused: String(index) });
        const [view] = await sets.list();
        expect(set.ended).toBe(n + 1);
        expect(view!.candidates).toEqual(
          Array.from({ length: count }, (_, place) =>
            order.slice(0, n + 1).includes(place) ? { refused: String(place) } : null,
          ),
        );
        expect(sets.busy(target)).toBe(true);
      }
      expect(() => set.settled(order[0] ?? count, { refused: "again" })).toThrow();
      set.done(Array.from({ length: count }, (_, place) => ({ refused: String(place) })));
      expect(sets.busy(target)).toBe(false);
      expect(() => set.started()).toThrow(/has not ended/);
    },
  );
});
