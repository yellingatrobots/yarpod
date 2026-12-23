// Goal: the owner can undo what he did last, over a restart too, and do it again.
// Method: real HTTP, and a second server on the same state folder.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  closing as closingOf,
  cut,
  getJson,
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

const stateOf = async (harness: Harness) => (await getJson(`${harness.url}/api/state`)).body as any;
const ids = (state: any) => state.decisions.map(({ id }: any) => id);
const change = (harness: Harness, revision: number, ...ops: object[]) =>
  postJson(`${harness.url}/api/decisions`, { revision, ops });
const step = (harness: Harness, direction: "undo" | "redo", revision: number) =>
  postJson(`${harness.url}/api/${direction}`, { revision });

it("puts back a cut that was removed, after a restart, and takes it away again", async () => {
  const harness = await server();
  const a = cut("a", 10, 20);
  await change(harness, 0, { op: "put", decision: a });
  const removed = await change(harness, 1, { op: "remove", id: "a" });
  expect(removed.body.history).toEqual({ undo: "cut removed", redo: null });
  open = [];
  await harness.close();

  const again = await server({ stateDir: harness.stateDir });
  const undone = await step(again, "undo", 2);
  expect(undone).toMatchObject({ status: 200, body: { label: "cut removed", decision: "a" } });
  expect(undone.body.state).toMatchObject({
    revision: 3,
    history: { undo: "cut added", redo: "cut removed" },
  });
  expect(undone.body.state.decisions).toContainEqual(a);
  // He is at the decision that came back.
  expect((await getJson(`${again.url}/api/place`)).body).toMatchObject({ decision: "a" });

  const redone = await step(again, "redo", 3);
  expect(ids(redone.body.state)).toEqual(["show"]);
  // The log says what happened, and has lost nothing.
  const lines = (await readFile(join(again.stateDir, "events.jsonl"), "utf8")).trim().split("\n");
  const changes = lines.map((line) => JSON.parse(line)).filter(({ type }) => type === "change");
  expect(changes.map(({ undoes, redoes }) => undoes ?? redoes ?? null)).toEqual([null, null, 2, 2]);
});

it("refuses when there is nothing, and when the page shows an older revision", async () => {
  const harness = await server();
  expect((await step(harness, "undo", 0)).status).toBe(409);
  await change(harness, 0, { op: "put", decision: cut("a", 10, 20) });
  expect((await step(harness, "undo", 0)).status).toBe(409);
  expect((await step(harness, "redo", 1)).status).toBe(409);
  expect((await postJson(`${harness.url}/api/undo`, {})).status).toBe(400);
  expect((await stateOf(harness)).revision).toBe(1);
});

it("takes back a proposal, and the stills go back to the slot they were made for", async () => {
  const decisions = [show(0, 60), segment("b", 40, "The audit")];
  const harness = await server({
    overrides: { propose: async () => ({ decisions, log: { runner: "codex" } }) },
  });
  const mine = segment("a", 30, "Audit", { ...slot(), stillPrompt: "A hand." });
  await change(harness, 0, { op: "put", decision: mine });
  await postJson(`${harness.url}/api/slots/a/stills`, { prompt: "A hand." });
  await postJson(`${harness.url}/api/starting-point`, {});
  await vi.waitFor(async () => {
    expect((await getJson(`${harness.url}/api/proposals/1`)).status).toBe(200);
  });
  const slotOfStills = async () =>
    ((await getJson(`${harness.url}/api/stills`)).body as any)[0].for.slot;
  await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
  expect(await slotOfStills()).toBe("b");

  const undone = await step(harness, "undo", 2);
  expect(undone).toMatchObject({
    status: 200,
    body: { label: "proposal 1 applied", decision: null },
  });
  expect(undone.body.state.decisions).toContainEqual(mine);
  expect(await slotOfStills()).toBe("a");
  await step(harness, "redo", 3);
  expect(await slotOfStills()).toBe("b");
});

it("puts an Enhance where its prompt went when a proposal is undone while it works", async () => {
  const decisions = [show(0, 60), segment("b", 32, "The audit"), segment("a", 50, "Other")];
  const asked: ((made: { text: string; log: unknown }) => void)[] = [];
  const harness = await server({
    overrides: {
      propose: async () => ({ decisions, log: { runner: "codex" } }),
      enhance: () => new Promise((done) => asked.push(done)),
    },
  });
  const prompted = (id: string, at: number, still: string) =>
    segment(id, at, id, { ...slot(), motionPrompt: "It rises.", stillPrompt: still });
  const puts = [prompted("a", 30, "one"), prompted("c", 55, "two")];
  await change(harness, 0, ...puts.map((decision) => ({ op: "put", decision })));
  await postJson(`${harness.url}/api/starting-point`, {});
  await vi.waitFor(async () => {
    expect((await getJson(`${harness.url}/api/proposals/1`)).status).toBe(200);
  });
  // The proposal's a holds what c had.
  await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
  const box = { decision: "a", prompt: "motionPrompt" };
  const enhanced = postJson(`${harness.url}/api/enhance`, {
    text: "It rises.",
    target: "video",
    ...box,
  });
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect((await step(harness, "undo", 2)).status).toBe(200);
  asked[0]!({ text: "It rises, slowly.", log: {} });
  expect((await enhanced).status).toBe(200);
  const now = (await stateOf(harness)).decisions;
  const motion = (id: string) => now.find((each: any) => each.id === id).slot.motionPrompt;
  expect([motion("a"), motion("c")]).toEqual(["It rises.", "It rises, slowly."]);
});

it("keeps a segment that a proposal brought and that stills were made for", async () => {
  const decisions = [show(0, 60), segment("b", 40, "New")];
  const harness = await server({
    overrides: { propose: async () => ({ decisions, log: { runner: "codex" } }) },
  });
  await change(harness, 0, { op: "put", decision: cut("a", 10, 20) });
  await postJson(`${harness.url}/api/starting-point`, {});
  await vi.waitFor(async () => {
    expect((await getJson(`${harness.url}/api/proposals/1`)).status).toBe(200);
  });
  await postJson(`${harness.url}/api/proposals/1/apply`, { revision: 1 });
  await postJson(`${harness.url}/api/slots/b/stills`, { prompt: "A hand." });
  const undone = await step(harness, "undo", 2);
  expect(undone).toMatchObject({ status: 200, body: { kept: ["“New”"] } });
  expect(ids(undone.body.state).toSorted()).toEqual(["a", "b", "show"]);
  expect((await step(harness, "undo", 3)).status).toBe(200);
});

it("moves a segment that stayed out of a cut that comes back", async () => {
  const harness = await server();
  await change(harness, 0, { op: "put", decision: cut("a", 20, 40) });
  await change(harness, 1, { op: "remove", id: "a" });
  await change(harness, 2, { op: "put", decision: segment("s", 30, "Audit") });
  await postJson(`${harness.url}/api/slots/s/stills`, { prompt: "A hand." });
  expect((await step(harness, "undo", 3)).body.kept).toEqual(["“Audit”"]);
  const { body } = await step(harness, "undo", 4);
  expect(ids(body.state).toSorted()).toEqual(["a", "s", "show"]);
  expect(body.state.decisions.find(({ id }: any) => id === "s").at).toBe(40);
  expect(body.decision).toBe("a");
});

it("takes a segment away again that was removed, though stills were made for it before", async () => {
  const harness = await server();
  await change(harness, 0, { op: "put", decision: segment("s", 30, "Audit") });
  await postJson(`${harness.url}/api/slots/s/stills`, { prompt: "A hand." });
  await change(harness, 1, { op: "remove", id: "s" });
  expect(ids((await step(harness, "undo", 2)).body.state)).toContain("s");
  expect(ids((await step(harness, "redo", 3)).body.state)).not.toContain("s");
});

it("keeps the closing that something was made for when one removed before it would come back", async () => {
  const harness = await server();
  await change(harness, 0, { op: "put", decision: { ...closingOf(), id: "a" } });
  await change(harness, 1, { op: "remove", id: "a" });
  await change(harness, 2, { op: "put", decision: { ...closingOf(), id: "b" } });
  await postJson(`${harness.url}/api/slots/b/stills`, { prompt: "A hand." });
  const steps = [];
  for (const revision of [3, 4, 5]) steps.push(await step(harness, "undo", revision));
  expect(steps.map(({ status }) => status)).toEqual([200, 200, 200]);
  for (const revision of [6, 7, 8]) {
    expect((await step(harness, "redo", revision)).status).toBe(200);
  }
  expect(ids(await stateOf(harness)).toSorted()).toEqual(["b", "show"]);
});

it("does not take a segment with stills away the second time either", async () => {
  const harness = await server();
  await change(harness, 0, { op: "put", decision: segment("s", 30, "Audit") });
  await postJson(`${harness.url}/api/slots/s/stills`, { prompt: "A hand." });
  await step(harness, "undo", 1);
  await step(harness, "redo", 2);
  expect(ids((await step(harness, "undo", 3)).body.state)).toContain("s");
});

it("puts a segment that made way for a cut back where it was when the cut goes again", async () => {
  const harness = await server();
  await change(harness, 0, { op: "put", decision: cut("a", 20, 40) });
  await change(harness, 1, { op: "remove", id: "a" });
  await change(harness, 2, { op: "put", decision: segment("s", 25, "Audit") });
  await postJson(`${harness.url}/api/slots/s/stills`, { prompt: "A hand." });
  await step(harness, "undo", 3);
  const at = (state: any) => state.decisions.find(({ id }: any) => id === "s").at;
  expect(at((await step(harness, "undo", 4)).body.state)).not.toBe(25);
  expect(at((await step(harness, "redo", 5)).body.state)).toBe(25);
});
