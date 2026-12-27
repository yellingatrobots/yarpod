// Goal: a proposer run is kept as a numbered proposal and logged, changes
// nothing until it is applied, and applying it loses nothing that was made.
// Method: `carrySlots` by property; the routes through real HTTP with a
// stand-in proposer and the real proposal files in a temporary state folder.
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { emptyArt } from "../../src/core/index.ts";
import type { Decision } from "../../src/core/types.ts";
import { carriedSlots, carrySlots, isFilled, sameButOwners } from "../../src/server/proposals.ts";
import {
  EPISODE_FRAMES,
  PROPOSED,
  closing,
  cut,
  getJson,
  jobEnd,
  media,
  postJson,
  segment,
  show,
  slot,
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

async function logLines(harness: Harness): Promise<any[]> {
  const text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

const filledSlot = (name: string) => slot(media(`/library/${name}.mp4`, 192));

describe("carrySlots", () => {
  const segments = (prefix: string) =>
    fc
      .uniqueArray(fc.integer({ min: 0, max: 400 }), { maxLength: 6 })
      .chain((ats) => fc.tuple(...ats.map((at) => fc.boolean().map((filled) => ({ at, filled })))))
      .map((entries) =>
        entries.map(({ at, filled }, index) =>
          segment(`segment-${at}`, at, "", filled ? filledSlot(`${prefix}-${index}`) : slot()),
        ),
      );

  propertyTest.prop([segments("current"), segments("proposed"), fc.boolean(), fc.boolean()])(
    "keeps every filled slot exactly once, under unique ids, and drops no proposed decision",
    (current, proposedSegments, closingFilled, proposesClosing) => {
      const before: Decision[] = [
        show(0, 500),
        ...current,
        closing(closingFilled ? filledSlot("closing") : slot()),
      ];
      const proposed: Decision[] = [
        show(0, 400),
        // A proposal's slots are empty: the proposer makes nothing.
        ...proposedSegments.map((decision) => ({ ...decision, slot: slot() })),
        ...(proposesClosing ? [closing()] : []),
      ];
      const result = carrySlots(before, proposed);

      const slotsOf = (decisions: readonly Decision[]) =>
        decisions.flatMap((decision) =>
          (decision.kind === "segment" || decision.kind === "closing") && isFilled(decision.slot)
            ? [decision.slot.video?.path ?? ""]
            : [],
        );
      const byName = (a: string, b: string) => a.localeCompare(b);
      expect(slotsOf(result).sort(byName)).toEqual(slotsOf(before).sort(byName));
      expect(new Set(result.map((decision) => decision.id)).size).toBe(result.length);
      expect(result.slice(0, proposed.length).map((decision) => decision.id)).toEqual(
        proposed.map((decision) => decision.id),
      );
      // The closing's slot goes nowhere but a closing.
      for (const decision of result) {
        if (decision.kind !== "segment") continue;
        expect(decision.slot.video?.path ?? "").not.toContain("closing");
      }
    },
  );

  it("keeps the mutes, which no proposal has, and takes one that differs in them as the same", () => {
    const breath = {
      id: "m",
      kind: "mute",
      origin: "user",
      reason: "",
      host: "ian",
      range: { start: 10, end: 20 },
    } as const;
    const before = [show(0, 500), breath];
    expect(carrySlots(before, [show(0, 400)])).toEqual([show(0, 400), breath]);
    expect(sameButOwners(before, [show(0, 500)])).toBe(true);
    expect(sameButOwners(before, [show(0, 400), breath])).toBe(false);
  });

  it("keeps the opening that the owner chose, with its name", () => {
    const base = { id: "opening", kind: "opening", origin: "user", reason: "" } as const;
    const before = [show(0, 500), { ...base, credits: "coding", title: "Big Pickling" } as const];
    expect(carrySlots(before, [show(0, 400)])).toEqual([show(0, 400), before[1]]);
  });

  it("gives a filled slot to the nearest segment, and the nearer of two slots wins it", () => {
    const before = [
      show(0, 500),
      segment("a", 100, "A", filledSlot("a")),
      segment("b", 130, "B", filledSlot("b")),
    ];
    const proposed = [show(0, 500), segment("x", 120, "X"), segment("y", 300, "Y")];
    const result = carrySlots(before, proposed);
    expect(result).toEqual([
      show(0, 500),
      segment("x", 120, "X", filledSlot("b")),
      segment("y", 300, "Y", filledSlot("a")),
    ]);
  });

  it.each([
    ["a still that was picked", { still: "/a.png" }],
    ["a model", { model: "kling" }],
    ["a length", { seconds: 12 as const }],
    ["a prompt", { stillPrompt: "A hand." }],
    ["a sting that was moved", { musicHeadFrames: 120 }],
  ])("keeps a slot that holds only %s, and says where it went", (_what, parts) => {
    const filled = { ...slot(), ...parts };
    const before = [show(0, 500), segment("a", 100, "A", filled)];
    const after = carrySlots(before, [show(0, 500), segment("x", 120, "X")]);
    expect(after[1]).toEqual(segment("x", 120, "X", filled));
    expect(carriedSlots(before, after)).toEqual({ a: "x" });
  });

  it("keeps an empty slot that something was made for, and says where it went", () => {
    const before = [show(0, 500), segment("a", 100, "A"), segment("b", 300, "B")];
    const proposed = [show(0, 500), segment("x", 120, "X")];
    const used = new Set(["a"]);
    const after = carrySlots(before, proposed, used);
    expect(after).toEqual(proposed);
    expect(carriedSlots(before, after, used)).toEqual({ a: "x" });
    // With no segment to go to it stays: its stills are listed under it.
    expect(carrySlots(before, [show(0, 500)], used)).toEqual([show(0, 500), before[1]]);
  });

  const spans = fc
    .uniqueArray(fc.integer({ min: 0, max: 60 }), { maxLength: 8 })
    .map((edges) => edges.toSorted((a, b) => a - b))
    .map((edges) =>
      edges.flatMap((start, at) =>
        at % 2 === 0 && edges[at + 1] !== undefined
          ? [{ id: `c${at}`, start, end: edges[at + 1]! }]
          : [],
      ),
    );
  propertyTest.prop([
    fc.uniqueArray(fc.integer({ min: 0, max: 80 }), { minLength: 1, maxLength: 5 }),
    spans,
  ])("puts a slot the proposal has no place for where the decisions stay valid", (ats, cuts) => {
    const before = [
      show(0, 100),
      ...ats.map((at) => segment(`s${at}`, at, "", filledSlot(`v${at}`))),
    ];
    // The show is shorter, and the cuts can lie anywhere in it.
    const inShow = cuts.filter(({ end }) => end <= 60);
    const proposed = [show(0, 60), ...inShow.map(({ id, start, end }) => cut(id, start, end))];
    const kept = inShow.reduce((left, { start, end }) => left - (end - start), 60);
    fc.pre(kept >= ats.length);
    const after = carrySlots(before, proposed);
    const segments = after.filter((decision) => decision.kind === "segment");
    expect(segments).toHaveLength(ats.length);
    expect(new Set(segments.map(({ at }) => at)).size).toBe(ats.length);
    for (const { at } of segments) {
      expect(at).toBeLessThan(60);
      expect(inShow.some(({ start, end }) => start <= at && at < end)).toBe(false);
    }
  });

  propertyTest.prop([fc.string(), fc.string(), fc.boolean(), fc.boolean()])(
    "keeps the art decision as it is, once, whatever the proposal holds",
    (coverPrompt, thumbnailPrompt, proposesSegment, proposesArt) => {
      const art: Decision = { ...emptyArt(), coverPrompt, thumbnailPrompt };
      const before = [show(0, 500), art, segment("a", 100, "A", filledSlot("a"))];
      const proposed = [
        show(0, 400),
        ...(proposesSegment ? [segment("x", 120, "X")] : []),
        // No proposer makes one; a stored proposal that held one would not win.
        ...(proposesArt ? [{ ...emptyArt(), coverPrompt: "the proposal's" }] : []),
      ];
      const result = carrySlots(before, proposed);
      expect(result.filter((decision) => decision.kind === "art")).toEqual([art]);
      expect(carrySlots([show(0, 500)], [show(0, 400)])).toEqual([show(0, 400)]);
    },
  );
});

describe("the starting point", () => {
  it("runs the proposer as a job, keeps and logs the proposal, and changes no decision", async () => {
    const harness = await server();
    const started = await postJson(`${harness.url}/api/starting-point`, {
      note: "keep the bit about tax",
      runner: "codex",
    });
    expect(started).toEqual({ status: 200, body: { job: "starting-point-1" } });
    expect(await jobEnd(harness, "starting-point-1")).toEqual({
      type: "job",
      job: "starting-point-1",
      kind: "starting-point",
      time: expect.stringMatching(/^2026-12-16T/),
      state: "done",
      result: { proposal: 1 },
    });
    expect(harness.calls.proposes).toEqual([{ note: "keep the bit about tax", runner: "codex" }]);
    expect(((await getJson(`${harness.url}/api/state`)).body as any).revision).toBe(0);

    expect((await getJson(`${harness.url}/api/proposals`)).body).toEqual([
      {
        n: 1,
        note: "keep the bit about tax",
        runner: "codex",
        createdAt: "2026-12-16T12:00:00.000Z",
        frames: 60,
        cuts: 1,
        segments: 0,
      },
    ]);
    const one = (await getJson(`${harness.url}/api/proposals/1`)).body as any;
    expect(one.n).toBe(1);
    expect(one.note).toBe("keep the bit about tax");
    expect(one.decisions).toEqual(PROPOSED);
    expect(one.timeline.frames).toBe(60);
    expect((await getJson(`${harness.url}/api/proposals/2`)).status).toBe(404);

    expect(await logLines(harness)).toMatchObject([
      {
        type: "starting-point-requested",
        job: "starting-point-1",
        note: "keep the bit about tax",
        runner: "codex",
        applyOver: null,
      },
      {
        type: "proposal-made",
        job: "starting-point-1",
        n: 1,
        note: "keep the bit about tax",
        runner: "codex",
        decisions: PROPOSED,
      },
      { type: "starting-point-ended", job: "starting-point-1", result: { proposal: 1 } },
    ]);
    // What was proposed is in the log: the file is there for the conversation.
    await rm(join(harness.stateDir, "proposals"), { recursive: true });
    expect((await getJson(`${harness.url}/api/proposals`)).body).toHaveLength(1);
    expect((await getJson(`${harness.url}/api/proposals/1`)).body).toEqual(one);
  });

  it("logs a run that failed, with its note, and fails the job with the proposer's words", async () => {
    const harness = await server({
      overrides: { propose: () => Promise.reject(new Error("the model said nothing")) },
    });
    await postJson(`${harness.url}/api/starting-point`, { note: "shorter" });
    expect(await jobEnd(harness, "starting-point-1")).toMatchObject({
      state: "failed",
      message: "the model said nothing",
    });
    expect(await logLines(harness)).toMatchObject([
      { type: "starting-point-requested", note: "shorter" },
      { type: "starting-point-ended", error: "the model said nothing" },
    ]);
    expect((await getJson(`${harness.url}/api/proposals`)).body).toEqual([]);
  });

  it("refuses a body it does not understand", async () => {
    const harness = await server();
    const answer = await postJson(`${harness.url}/api/starting-point`, { runner: "gemini" });
    expect(answer).toEqual({ status: 400, body: { error: "runner is not one of claude, codex" } });
    expect(harness.calls.proposes).toEqual([]);
  });

  it("applies a proposal at the current revision only, carrying filled slots and the art prompts over", async () => {
    const harness = await server({ showFrames: 500 });
    // Media that comes through the browser must be in the library or the state folder.
    const video = media(join(harness.libraryDir, "tax.mp4"), 192);
    const bye = media(join(harness.libraryDir, "bye.mp4"), 240);
    for (const { path } of [video, bye]) await writeFile(path, "mp4");
    const art: Decision = { ...emptyArt(), coverPrompt: "Two plush hosts." };
    const before = await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [
        { op: "put", decision: segment("mine", 100, "Tax", slot(video)) },
        { op: "put", decision: segment("empty", 300, "Nothing yet") },
        { op: "put", decision: closing(slot(bye)) },
        { op: "put", decision: art },
      ],
    });
    expect(before.status).toBe(200);

    // A proposal as `src/assist/main.ts` saves one: decisions and a log, no note.
    await mkdir(join(harness.stateDir, "proposals"));
    const proposed = [
      show(0, 400),
      segment("far", 350, "Far"),
      segment("near", 120, "Near"),
      closing(),
    ];
    await writeFile(
      join(harness.stateDir, "proposals", "1.json"),
      JSON.stringify({ decisions: proposed, log: { runner: "codex" } }),
    );
    const listed = (await getJson(`${harness.url}/api/proposals`)).body as any[];
    expect(listed).toMatchObject([{ n: 1, note: "", runner: "codex", frames: 400, segments: 2 }]);

    const stale = await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 0 });
    expect(stale.status).toBe(409);
    const applied = await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
    expect(applied.status).toBe(200);
    expect(applied.body.revision).toBe(2);
    expect(applied.body.decisions).toEqual([
      show(0, 400),
      segment("far", 350, "Far"),
      segment("near", 120, "Near", slot(video)),
      closing(slot(bye)),
      art,
    ]);
    expect(applied.body.timeline.frames).toBe(400);

    // What was applied is what a restart finds.
    const saved = JSON.parse(await readFile(join(harness.stateDir, "decisions.json"), "utf8"));
    expect(saved).toEqual({ revision: 2, decisions: applied.body.decisions });
    expect((await logLines(harness)).at(-1)).toMatchObject({
      type: "proposal-applied",
      proposal: 1,
      revision: 2,
    });
  });

  it("reads a proposal made for a longer episode trimmed to this one", async () => {
    // As after a take is measured again and found a few frames shorter.
    const harness = await server({ showFrames: 500 });
    await mkdir(join(harness.stateDir, "proposals"));
    const proposed = [show(0, EPISODE_FRAMES + 3), cut("late", 900, EPISODE_FRAMES + 3)];
    await writeFile(
      join(harness.stateDir, "proposals", "1.json"),
      JSON.stringify({ decisions: proposed, log: { runner: "codex" } }),
    );
    const listed = await getJson(`${harness.url}/api/proposals`);
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject([{ n: 1, cuts: 1 }]);
    const one = (await getJson(`${harness.url}/api/proposals/1`)).body as any;
    expect(one.decisions).toEqual([show(0, EPISODE_FRAMES), cut("late", 900, EPISODE_FRAMES)]);

    // What cannot be trimmed to fit is still refused, by name.
    await writeFile(
      join(harness.stateDir, "proposals", "2.json"),
      JSON.stringify({ decisions: [show(0, 400), show(0, 400)], log: { runner: "codex" } }),
    );
    const refused = await getJson(`${harness.url}/api/proposals/2`);
    expect(refused.status).toBe(422);
    expect((refused.body as any).error).toContain("proposal 2 does not fit the episode");
  });

  it("starts exactly one starting-point job on first open and applies it", async () => {
    const harness = await server({ overrides: { proposeOnFirstOpen: true } });
    // Until the proposer is done, the default decisions stand.
    expect(await jobEnd(harness, "starting-point-1")).toMatchObject({
      state: "done",
      result: { proposal: 1, applied: true },
    });
    const jobs = (await getJson(`${harness.url}/api/jobs`)).body as any[];
    expect(jobs.map((job) => job.job)).toEqual(["starting-point-1"]);
    expect(harness.calls.proposes).toEqual([{}]);
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(1);
    expect(state.decisions).toEqual(PROPOSED);

    // The second open finds decisions and proposes nothing.
    const again = await server({
      stateDir: harness.stateDir,
      overrides: { proposeOnFirstOpen: true },
    });
    const known = (await getJson(`${again.url}/api/jobs`)).body as any[];
    expect(known.map(({ job, state }) => [job, state])).toEqual([["starting-point-1", "done"]]);
    expect(again.calls.proposes).toEqual([]);
    expect(((await getJson(`${again.url}/api/state`)).body as any).decisions).toEqual(PROPOSED);
  });

  it("holds the default decisions while the first proposal is made, and lets an edit stand", async () => {
    let finish: () => void = () => {};
    const harness = await server({
      overrides: {
        proposeOnFirstOpen: true,
        propose: () =>
          new Promise((done) => {
            finish = () => done({ decisions: PROPOSED, log: { runner: "claude" } });
          }),
      },
    });
    const waiting = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(waiting).toMatchObject({ revision: 0, decisions: [show(0, 100)] });
    const second = await postJson(`${harness.url}/api/starting-point`, {});
    expect(second).toEqual({
      status: 409,
      body: { error: "starting-point-1 is still running" },
    });

    const mine = segment("mine", 10, "Mine");
    await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [{ op: "put", decision: mine }],
    });
    finish();
    expect(await jobEnd(harness, "starting-point-1")).toMatchObject({
      state: "done",
      result: { proposal: 1, applied: false },
    });
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.decisions).toEqual([show(0, 100), mine]);
  });

  /** A server on its first open, whose proposer ends when `finish` is called. */
  async function proposing(): Promise<{ harness: Harness; finish: () => void }> {
    let finish: () => void = () => {};
    const harness = await server({
      overrides: {
        proposeOnFirstOpen: true,
        propose: () =>
          new Promise((done) => {
            finish = () => done({ decisions: PROPOSED, log: { runner: "claude" } });
          }),
      },
    });
    return { harness, finish: () => finish() };
  }

  const artWith = (coverPrompt: string, thumbnailPrompt = ""): Decision => ({
    id: "art",
    kind: "art",
    origin: "user",
    reason: "",
    coverPrompt,
    thumbnailPrompt,
  });

  it("applies the first proposal over art prompts written while it was made, and keeps them", async () => {
    const { harness, finish } = await proposing();
    const url = `${harness.url}/api/decisions`;
    const first = { revision: 0, ops: [{ op: "put", decision: artWith("Two hosts.") }] };
    expect((await postJson(url, first)).status).toBe(200);
    const art = artWith("Two plush hosts.", "Wide.");
    expect((await postJson(url, { revision: 1, ops: [{ op: "put", decision: art }] })).status).toBe(
      200,
    );
    finish();
    expect(await jobEnd(harness, "starting-point-1")).toMatchObject({
      state: "done",
      result: { proposal: 1, applied: true },
    });
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(3);
    expect(state.decisions).toEqual([...PROPOSED, art]);
  });

  it("lets an edit stand when art prompts were written as well", async () => {
    const { harness, finish } = await proposing();
    const url = `${harness.url}/api/decisions`;
    const art = artWith("Two hosts.");
    const mine = segment("mine", 10, "Mine");
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: art }] });
    await postJson(url, { revision: 1, ops: [{ op: "put", decision: mine }] });
    finish();
    expect(await jobEnd(harness, "starting-point-1")).toMatchObject({
      state: "done",
      result: { proposal: 1, applied: false },
    });
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.decisions).toEqual([show(0, 100), art, mine]);
  });

  it("tells decisions that differ in the art decision only from any other difference", () => {
    const base = [show(0, 100), cut("a", 10, 20)];
    expect(sameButOwners(base, [show(0, 100), artWith("x"), cut("a", 10, 20)])).toBe(true);
    expect(sameButOwners([artWith("x"), ...base], [...base, artWith("y", "z")])).toBe(true);
    expect(sameButOwners(base, [show(0, 100), cut("a", 10, 21)])).toBe(false);
    expect(sameButOwners(base, [cut("a", 10, 20), show(0, 100)])).toBe(false);
    expect(sameButOwners(base, [show(0, 100)])).toBe(false);
    expect(sameButOwners(base, [...base, segment("mine", 10, "Mine")])).toBe(false);
  });
});
