// Goal: Undo takes back each edit of the owner, the last first, Redo does them
// again, and neither touches what a job did meanwhile, whatever the edits are.
// Method: properties over logs made by the module's own ops, against the
// states the log had on the way; examples for what is in the way of an Undo.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import {
  applyOps,
  readEvents,
  type DecisionOp,
  type RawDecision,
  type StoredEvent,
} from "../../src/core/events.ts";
import { HistoryError, projectHistory, swapOf } from "../../src/core/history.ts";

const NONE: ReadonlySet<string> = new Set();
const segment = (id: string, title: string, slot: object = {}) =>
  ({ id, kind: "segment", title, slot }) as RawDecision;
const put = (decision: RawDecision): DecisionOp => ({ op: "put", decision });

/** A log as it grows, with the decisions it gives. */
function logOf(start: readonly RawDecision[]) {
  const lines: object[] = [{ type: "episode-started", revision: 0, decisions: start }];
  let decisions: readonly RawDecision[] = start;
  let revision = 0;
  const events = (): readonly StoredEvent[] =>
    readEvents(lines.map((line) => `${JSON.stringify(line)}\n`).join("")).events;
  const change = (ops: readonly DecisionOp[], by: object = {}) => {
    decisions = applyOps(decisions, ops);
    lines.push({ type: "change", revision: (revision += 1), ...by, ops });
  };
  function step(direction: "undo" | "redo", used = NONE) {
    const entry = projectHistory(events())[direction].at(-1);
    if (entry === undefined) return null;
    const { ops, carried } = swapOf(entry, direction, decisions, used);
    const by = direction === "undo" ? { undoes: entry.revision } : { redoes: entry.revision };
    change(ops, { ...by, ...(carried && { carried }) });
    return entry.label;
  }
  return { change, step, history: () => projectHistory(events()), now: () => decisions };
}
const byId = (decisions: readonly RawDecision[]) =>
  decisions.toSorted((a, b) => (a.id < b.id ? -1 : 1));

const edits = fc.array(
  fc.record({
    id: fc.constantFrom("a", "b", "c"),
    title: fc.constantFrom("one", "two", "three"),
    remove: fc.boolean(),
  }),
  { maxLength: 12 },
);

test.prop([edits])("goes back through every edit to the start, and forward to the end", (list) => {
  const log = logOf([segment("a", "one")]);
  const states = [log.now()];
  for (const { id, title, remove } of list) {
    const there = log.now().some((decision) => decision.id === id);
    if (remove && !there) continue;
    log.change([remove ? { op: "remove", id } : put(segment(id, title))]);
    if (log.history().undo.length === states.length) states.push(log.now());
  }
  for (const state of states.slice(0, -1).toReversed()) {
    expect(log.step("undo")).not.toBeNull();
    expect(byId(log.now())).toEqual(byId(state));
  }
  expect(log.step("undo")).toBeNull();
  for (const state of states.slice(1)) {
    log.step("redo");
    expect(byId(log.now())).toEqual(byId(state));
  }
  expect(log.step("redo")).toBeNull();
});

it("keeps what a job put in the slot meanwhile, and does not undo the job", () => {
  const log = logOf([segment("a", "one", { stillPrompt: "", video: null })]);
  log.change([put(segment("a", "one", { stillPrompt: "A hand.", video: null }))]);
  log.change([put(segment("a", "one", { stillPrompt: "A hand.", video: "v" }))], {
    job: "video-1",
  });
  expect(log.step("undo")).toBe("still prompt of “one” changed");
  expect(log.now()).toEqual([segment("a", "one", { stillPrompt: "", video: "v" })]);
  expect(log.step("undo")).toBeNull();
  log.step("redo");
  expect(log.now()).toEqual([segment("a", "one", { stillPrompt: "A hand.", video: "v" })]);
});

it("does not take away a segment that a job filled since it was added", () => {
  const log = logOf([]);
  log.change([put(segment("a", "one", { video: null }))]);
  log.change([put(segment("a", "one", { video: "v" }))], { job: "video-1" });
  expect(() => log.step("undo")).toThrow(HistoryError);
  expect(log.now()).toHaveLength(1);
});

it("has nothing to do again once something else was edited", () => {
  const log = logOf([segment("a", "one")]);
  log.change([put(segment("a", "two"))]);
  log.step("undo");
  log.change([put(segment("a", "three"))]);
  expect(log.step("redo")).toBeNull();
  // An edit that changed nothing is none.
  log.change([put(segment("a", "three"))]);
  expect(log.history().undo).toHaveLength(1);
});

it("takes back a whole proposal, with what is in its slots now", () => {
  const art = { id: "art", kind: "art", coverPrompt: "" } as RawDecision;
  const log = logOf([segment("a", "one", { video: "v" }), art]);
  const ops: DecisionOp[] = [
    { op: "remove", id: "a" },
    { op: "remove", id: "art" },
    put(segment("b", "new", { video: "v" })),
    put(segment("c", "other", { video: null })),
    put(art),
  ];
  log.change(ops, { proposal: 2, carried: { a: "b" } });
  log.change([put(segment("b", "new", { video: "newer" }))], { job: "video-1" });
  // Stills were made for one that the proposal brought: they would be listed nowhere.
  expect(() => log.step("undo", new Set(["b", "c"]))).toThrow("“other”");
  expect(log.step("undo", new Set(["b"]))).toBe("proposal 2 applied");
  expect(log.now()).toEqual([segment("a", "one", { video: "newer" }), art]);
  log.step("redo", new Set(["a"]));
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["art", "b", "c"]);
  expect(log.now()).toContainEqual(segment("b", "new", { video: "newer" }));
});
