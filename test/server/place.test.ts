// Goal: what the owner does in the editor, and what was made or written for
// him, is there after a reload and after a restart: his place, his
// preferences, what Undo gives, a segment's setup, an enhanced prompt, a
// lesson that waits for him, and the credits.
// Method: real HTTP, and a second server on the same state folder.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyArt } from "../../src/core/defaults.ts";
import type { StoredEvent } from "../../src/core/events.ts";
import { CeilingError } from "../../src/generate/index.ts";
import { openCredits } from "../../src/server/credits.ts";
import {
  cut,
  getJson,
  postJson,
  segment,
  show,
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
/** A second server on the folder of the first. */
async function restarted(harness: Harness, options: HarnessOptions = {}): Promise<Harness> {
  open = open.filter((one) => one !== harness);
  await harness.close();
  return server({ ...options, stateDir: harness.stateDir });
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const put = (harness: Harness, revision: number, ...decisions: object[]) =>
  postJson(`${harness.url}/api/decisions`, {
    revision,
    ops: decisions.map((decision) => ({ op: "put", decision })),
  });
const go = (harness: Harness, to: object) => postJson(`${harness.url}/api/place`, to);
const placeOf = async (harness: Harness) => (await getJson(`${harness.url}/api/place`)).body as any;
const stateOf = async (harness: Harness) => (await getJson(`${harness.url}/api/state`)).body as any;
async function typesIn(harness: Harness): Promise<string[]> {
  const text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line).type);
}

describe("the owner's place", () => {
  it("is where he left it, after a reload and after a restart", async () => {
    const harness = await server();
    await put(harness, 0, cut("a", 10, 20), cut("b", 30, 40));
    expect((await placeOf(harness)).decision).toBe("b");
    await go(harness, { decision: "a" });
    await go(harness, { marks: { start: 50, end: 60 } });
    await go(harness, { view: "review", script: true, panel: "artwork" });
    await go(harness, { preference: "stillsCount", value: 5 });
    const place = await placeOf(harness);
    expect(place).toMatchObject({
      decision: "a",
      marks: { start: 50, end: 60 },
      view: "review",
      script: true,
      panel: "artwork",
      preferences: { stillsCount: 5, cutRoll: { before: 2, after: 2 }, hiddenTracks: [] },
    });
    expect(await placeOf(await restarted(harness))).toEqual(place);
  });

  it("adds an event for each step, and none for a step to where he is", async () => {
    const harness = await server();
    await put(harness, 0, cut("a", 10, 20));
    const steps = [
      { decision: "show" },
      { marks: { start: 5, end: null } },
      { view: "watch", script: true, panel: null },
      { preference: "hiddenTracks", value: ["music"] },
    ];
    for (const step of [...steps, ...steps]) expect((await go(harness, step)).status).toBe(200);
    expect(await typesIn(harness)).toEqual([
      "episode-started",
      "change",
      "decision-selected",
      "marks-set",
      "view-opened",
      "preference-set",
    ]);
  });

  it("takes the steps that one request holds in their order, all or none", async () => {
    const harness = await server();
    await put(harness, 0, cut("a", 10, 20));
    const steps = [{ marks: { start: 1, end: 2 } }, { decision: "show" }, { marks: null }];
    expect((await go(harness, { steps })).body).toMatchObject({ decision: "show", marks: null });
    expect((await typesIn(harness)).slice(2)).toEqual([
      "marks-set",
      "decision-selected",
      "marks-set",
    ]);
    expect((await go(harness, { steps: [{ marks: null }, { decision: "nope" }] })).status).toBe(
      404,
    );
    expect((await go(harness, { steps: [] })).status).toBe(400);
    expect(await typesIn(harness)).toHaveLength(5);
  });

  it("is never the art, whose prompts are written in a panel of their own", async () => {
    const harness = await server();
    await put(harness, 0, cut("a", 10, 20));
    const art = { ...emptyArt(), coverPrompt: "Two hosts." };
    await put(harness, 1, art);
    expect((await placeOf(harness)).decision).toBe("a");
    expect((await go(harness, { decision: art.id })).status).toBe(404);
  });

  it("refuses what is no place, and writes nothing", async () => {
    const harness = await server();
    expect((await go(harness, { decision: "nope" })).status).toBe(404);
    for (const body of [
      {},
      { decision: 1 },
      { decision: "show", marks: null },
      { marks: { start: 9, end: 3 } },
      { view: "review" },
      { preference: "zoom", value: 2 },
      { preference: "stillsCount", value: 99 },
    ]) {
      expect((await go(harness, body)).status, JSON.stringify(body)).toBe(400);
    }
    await expect(typesIn(harness)).rejects.toThrow("ENOENT");
  });
});

describe("a prompt", () => {
  const withPrompt = (stillPrompt: string) =>
    segment("seg-1", 30, "Audit", { ...slot(), stillPrompt });
  const box = { decision: "seg-1", prompt: "stillPrompt" };

  it("goes back with Undo to what it said, also after a restart", async () => {
    const harness = await server();
    await put(harness, 0, withPrompt("one"));
    await put(harness, 1, withPrompt("two"));
    await put(harness, 2, withPrompt("three"));
    expect((await stateOf(harness)).undo).toEqual({ "seg-1": { stillPrompt: "two" } });
    const again = await restarted(harness);
    expect((await stateOf(again)).undo).toEqual({ "seg-1": { stillPrompt: "two" } });
    // Undone, the next step back is the one before.
    const undone = await put(again, 3, withPrompt("two"));
    expect(undone.body.undo).toEqual({ "seg-1": { stillPrompt: "one" } });
  });

  it("that is enhanced is put in its box by the server, and the owner stays where he is", async () => {
    const harness = await server({
      overrides: { enhance: async (text) => ({ text: `${text}, in detail`, log: null }) },
    });
    await put(harness, 0, withPrompt("a hand"), cut("mine", 50, 60));
    const url = `${harness.url}/api/enhance`;
    const enhanced = await postJson(url, { text: "a hand", target: "still", ...box });
    expect(enhanced.body.text).toBe("a hand, in detail");
    expect(enhanced.body.state).toMatchObject({
      revision: 2,
      undo: { "seg-1": { stillPrompt: "a hand" } },
    });
    expect((await stateOf(harness)).decisions[1].slot.stillPrompt).toBe("a hand, in detail");
    expect((await placeOf(harness)).decision).toBe("mine");
  });

  it("keeps what the owner wrote while it was enhanced", async () => {
    let answer: () => void = () => {};
    const harness = await server({
      overrides: {
        enhance: (text) =>
          new Promise((done) => (answer = () => done({ text: `${text}!`, log: null }))),
      },
    });
    await put(harness, 0, withPrompt("a hand"));
    const asked = postJson(`${harness.url}/api/enhance`, {
      text: "a hand",
      target: "still",
      ...box,
    });
    await new Promise((done) => setTimeout(done, 30));
    await put(harness, 1, withPrompt("a foot"));
    answer();
    const refused = await asked;
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("what was written since is kept");
    expect((await stateOf(harness)).decisions[1].slot.stillPrompt).toBe("a foot");
  });

  it("is refused for half a box", async () => {
    const harness = await server();
    for (const half of [
      { decision: "seg-1" },
      { prompt: "stillPrompt" },
      { ...box, prompt: "x" },
    ]) {
      const answer = await postJson(`${harness.url}/api/enhance`, {
        text: "x",
        target: "still",
        ...half,
      });
      expect(answer.status).toBe(400);
    }
  });
});

it("asks a model for a segment's setup once, also over a restart", async () => {
  const harness = await server();
  await put(harness, 0, segment("seg-1", 30, "Audit"));
  const first = await getJson(`${harness.url}/api/setup/seg-1`);
  const again = await restarted(harness);
  expect(await getJson(`${again.url}/api/setup/seg-1`)).toEqual(first);
  expect(again.calls.setups).toEqual([]);
  expect(Object.values((await getJson(`${again.url}/api/setups`)).body as object)).toEqual([
    first.body,
  ]);
});

describe("the credits", () => {
  function log() {
    const events: StoredEvent[] = [];
    let broken = false;
    return {
      events: () => events,
      breakIt: (now = true) => void (broken = now),
      record: async ({ type, ...fields }: { type: string }) => {
        await new Promise((done) => setTimeout(done, 1));
        if (broken) throw new Error("the disk is full");
        events.push({ type, fields, line: events.length + 1 });
      },
    };
  }

  it("are held against the ceiling by what the log says, over restarts, and the older ledger counts", async () => {
    const path = join(await tempDir("credits"), "ledger.jsonl");
    await writeFile(
      path,
      `${JSON.stringify({ op: "reserve", id: "1:old", credits: 100, at: "x" })}\n`,
    );
    const store = log();
    const ledger = await openCredits(store, path, 1);
    expect(ledger.totalCredits).toBe(100);
    const id = await ledger.reserve("kling/a", 60);
    await expect(ledger.reserve("kling/b", 60)).rejects.toThrow(CeilingError);
    // The older file is read once: what it says is in the log now.
    expect((await openCredits(store, path, 1)).totalCredits).toBe(160);
    await writeFile(path, "not a ledger any more");
    const again = await openCredits(store, path, 1);
    expect(again.totalCredits).toBe(160);
    await again.release(id, "refused");
    expect((await openCredits(store, path, 1)).totalCredits).toBe(100);
    expect(store.events().map(({ type }) => type)).toEqual([
      "credits-imported",
      "credits-reserved",
      "credits-released",
    ]);
  });

  it("have an id of their own after one that could not be written, over a restart too", async () => {
    const store = log();
    const ledger = await openCredits(store, "/nowhere/ledger.jsonl", 10);
    store.breakIt();
    await expect(ledger.reserve("kling/a", 10)).rejects.toThrow("the disk is full");
    store.breakIt(false);
    await ledger.reserve("kling/a", 10);
    const again = await openCredits(store, "/nowhere/ledger.jsonl", 10);
    await again.reserve("kling/a", 10);
    expect((await openCredits(store, "/nowhere/ledger.jsonl", 10)).totalCredits).toBe(20);
  });

  it("give back what stands under a label that was never sent, and nothing else", async () => {
    const store = log();
    const ledger = await openCredits(store, "/nowhere/ledger.jsonl", 10);
    await ledger.reserve("kling/video-1", 10);
    await ledger.reserve("kling/video-2", 20);
    await ledger.releaseUnsent("kling/video-1");
    await ledger.releaseUnsent("kling/video-1");
    expect(ledger.totalCredits).toBe(20);
  });

  it("cannot be taken twice by two that ask at once, nor reserved when that cannot be written", async () => {
    const store = log();
    const ledger = await openCredits(store, "/nowhere/ledger.jsonl", 1);
    const both = await Promise.allSettled([ledger.reserve("a", 150), ledger.reserve("b", 150)]);
    expect(both.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    store.breakIt();
    await expect(ledger.reserve("c", 10)).rejects.toThrow("the disk is full");
    expect(ledger.totalCredits).toBe(150);
  });
});

it("asks for stills in the slot as it is called when the request is written", async () => {
  // The proposal's nearest segment is b, and it uses the name a for another one.
  const decisions = [show(0, 60), segment("a", 5, "Other"), segment("b", 40, "The audit")];
  const harness = await server({
    overrides: { propose: async () => ({ decisions, log: { runner: "codex" } }) },
  });
  await put(harness, 0, segment("a", 30, "Audit", { ...slot(), stillPrompt: "A hand." }));
  const { job } = (await postJson(`${harness.url}/api/starting-point`, {})).body as any;
  await vi.waitFor(async () => {
    const jobs = (await getJson(`${harness.url}/api/jobs`)).body as any[];
    expect(jobs.find((each) => each.job === job).state).toBe("done");
  });
  // Both at once: whichever is first, the stills are where the prompt is.
  await Promise.all([
    postJson(`${harness.url}/api/slots/a/stills`, { prompt: "A hand." }),
    postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 }),
  ]);
  const holder = (await stateOf(harness)).decisions.find(
    (each: any) => each.slot?.stillPrompt === "A hand.",
  );
  expect(holder.id).toBe("b");
  const sets = (await getJson(`${harness.url}/api/stills`)).body as any;
  expect(sets).toMatchObject([{ for: { slot: "b" } }]);
});

it("carries an empty slot in which something is just being asked for", async () => {
  const decisions = [show(0, 60), segment("a", 5, "Other"), segment("b", 40, "The audit")];
  const harness = await server({
    overrides: { propose: async () => ({ decisions, log: { runner: "codex" } }) },
  });
  await put(harness, 0, segment("a", 30, "Audit"));
  await postJson(`${harness.url}/api/starting-point`, {});
  await vi.waitFor(async () => {
    expect((await getJson(`${harness.url}/api/proposals/1`)).status).toBe(200);
  });
  const asked = postJson(`${harness.url}/api/slots/a/stills`, { prompt: "A hand." });
  const applied = postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
  expect([(await asked).status, (await applied).status]).toEqual([200, 200]);
  const sets = (await getJson(`${harness.url}/api/stills`)).body as any;
  expect(sets).toMatchObject([{ for: { slot: "b" } }]);
});

it("gives another take of what the owner wrote when a prompt is enhanced again", async () => {
  let take = 0;
  const asked: string[] = [];
  const harness = await server({
    overrides: {
      enhance: async (text) => {
        asked.push(text);
        return { text: `${text}\n\nTake ${(take += 1)}.`, log: {} };
      },
    },
  });
  const box = { decision: "s", prompt: "stillPrompt" };
  const written = (text: string) => segment("s", 30, "Audit", { ...slot(), stillPrompt: text });
  const prompt = async () => (await stateOf(harness)).decisions[1].slot.stillPrompt;
  const enhance = async () =>
    postJson(`${harness.url}/api/enhance`, { text: await prompt(), target: "still", ...box });
  await put(harness, 0, written("A hand."));
  await enhance();
  await enhance();
  expect(await prompt()).toBe("A hand.\n\nTake 2.");
  // What he wrote into it is his: it is kept, and added to.
  await put(harness, 3, written("A hand.\n\nTake 2, but blue."));
  await enhance();
  expect(await prompt()).toBe("A hand.\n\nTake 2, but blue.\n\nTake 3.");
  expect(asked).toEqual(["A hand.", "A hand.", "A hand.\n\nTake 2, but blue."]);
});
