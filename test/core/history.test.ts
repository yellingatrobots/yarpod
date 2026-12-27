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
import { projectHistory, swapOf, type Keep } from "../../src/core/history.ts";

const NONE: ReadonlySet<string> = new Set();
const segment = (id: string, title: string, slot: object = {}) =>
  ({ id, kind: "segment", title, slot }) as RawDecision;
const append: Keep = (decisions, decision) => {
  const id = decisions.some((each) => each.id === decision.id)
    ? `${decision.id}-kept`
    : decision.id;
  return { decisions: [...decisions, { ...decision, id }], id };
};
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
    const { ops, carried } = swapOf(entry, direction, decisions, used, append);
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

it.each([
  [
    "filled",
    (log: ReturnType<typeof logOf>) =>
      log.change([put(segment("a", "one", { video: "v" }))], { job: "video-1" }),
    NONE,
  ],
  ["is recorded for", () => {}, new Set(["a"])],
])(
  "keeps a segment that a job %s since it was added, and goes on past it",
  (_what, meanwhile, used) => {
    const log = logOf([segment("z", "first")]);
    log.change([put(segment("z", "second"))]);
    log.change([put(segment("a", "one", { video: null }))]);
    meanwhile(log);
    const there = log.now().find(({ id }) => id === "a");
    log.step("undo", used);
    expect(log.now()).toContainEqual(there);
    log.step("undo", used);
    expect(log.now()).toContainEqual(segment("z", "first"));
    // Nor does doing it again put the empty one over it.
    log.step("redo", used);
    log.step("redo", used);
    expect(log.now()).toContainEqual(there);
    expect(log.now()).toHaveLength(2);
  },
);

it("takes back a trim though the recording was finalized since", () => {
  const voiceOver = (start: number, finalized: string | null, recorded = "r.wav") => ({
    voiceOver: { recorded: { path: recorded }, range: { start, end: 90 }, finalized },
  });
  const log = logOf([segment("a", "one", voiceOver(0, null))]);
  log.change([put(segment("a", "one", voiceOver(10, null)))]);
  log.change([put(segment("a", "one", voiceOver(10, "f.wav")))], { job: "finalize-1" });
  log.step("undo");
  expect(log.now()).toEqual([segment("a", "one", voiceOver(0, "f.wav"))]);
  log.step("redo");
  // Another recording has a trim of its own.
  log.change([put(segment("a", "one", voiceOver(3, null, "new.wav")))], { job: "voice-over-2" });
  log.step("undo");
  expect(log.now()).toEqual([segment("a", "one", voiceOver(3, null, "new.wav"))]);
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
  const after = log.now();
  expect(log.step("undo", new Set(["b"]))).toBe("proposal 2 applied");
  expect(log.now()).toEqual([segment("a", "one", { video: "newer" }), art]);
  log.step("redo", new Set(["a"]));
  expect(byId(log.now())).toEqual(byId(after));
  // Stills were made for one that the proposal brought: it stays, to list them.
  log.step("undo", new Set(["b", "c"]));
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["a", "art", "c"]);
  // And it is that one again when the proposal is, not a second one beside it.
  log.step("redo", new Set(["a", "c"]));
  expect(byId(log.now())).toEqual(byId(after));
});

it("leaves the opening as it is when a proposal is undone", () => {
  const opening = (title: string) => ({ id: "opening", kind: "opening", title }) as RawDecision;
  const log = logOf([segment("a", "one"), opening("Before")]);
  log.change([{ op: "remove", id: "a" }, put(segment("b", "new"))], { proposal: 1, carried: {} });
  log.change([put(opening("After"))], { job: "x" });
  log.step("undo");
  expect(log.now().find(({ id }) => id === "opening")).toEqual(opening("After"));
});

it("leaves the mutes as they are when a proposal is undone and done again", () => {
  const mute = (id: string) => ({ id, kind: "mute", host: "ian" }) as RawDecision;
  const log = logOf([segment("a", "one"), mute("m")]);
  const ops: DecisionOp[] = [
    { op: "remove", id: "a" },
    { op: "remove", id: "m" },
    put(segment("b", "new")),
    put(mute("m")),
  ];
  log.change(ops, { proposal: 1, carried: {} });
  // One was removed and one made since.
  log.change([{ op: "remove", id: "m" }, put(mute("later"))], { job: "x" });
  log.step("undo");
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["a", "later"]);
  log.step("redo");
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["b", "later"]);
});

it("keeps a segment that stayed when a proposal was undone, when the proposal is done again", () => {
  const log = logOf([segment("a", "one", { video: "v" })]);
  const ops: DecisionOp[] = [{ op: "remove", id: "a" }, put(segment("b", "new", { video: "v" }))];
  log.change(ops, { proposal: 1, carried: { a: "b" } });
  log.change([put(segment("s", "mine", { video: null }))]);
  const used = new Set(["a", "b", "s"]);
  log.step("undo", used);
  log.step("undo", used);
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["a", "s"]);
  log.step("redo", new Set());
  expect(byId(log.now()).map(({ id }) => id)).toEqual(["b", "s"]);
});
