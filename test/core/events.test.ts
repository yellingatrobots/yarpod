// Goal: the decisions are exactly what the events say, whatever the order of
// the changes, for logs with a start and for the older ones without; and a
// log that cannot be replayed says which line is wrong.
// Method: random changes written as the text of a log and replayed, against
// a Map as the model: a Map keeps a replaced key in place and puts a new one
// last, which is what `put` promises. Examples for each refusal.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  applyOps,
  countEvents,
  decodeLog,
  EventError,
  projectDecisions,
  readEvents,
  type DecisionOp,
  type RawDecision,
} from "../../src/core/events.ts";

const IDS = ["a", "b", "c", "d"] as const;
type Step = { id: string; value: number | null };
const step: fc.Arbitrary<Step> = fc.record({
  id: fc.constantFrom(...IDS),
  value: fc.option(fc.nat(9)),
});
/** Changes of one to three steps; a null value removes the decision, when it is there. */
const steps = fc.array(fc.array(step, { minLength: 1, maxLength: 3 }), { maxLength: 12 });
const starting: RawDecision[] = [{ id: "show" }, { id: "b" }];

const line = (event: object) => `${JSON.stringify(event)}\n`;
const start = (revision: number, decisions: readonly RawDecision[]) =>
  line({ type: "episode-started", from: "defaults", revision, decisions });
const change = (revision: number, ops: readonly DecisionOp[]) =>
  line({ type: "change", revision, ops });
const put = (id: string, value = 0): DecisionOp => ({
  op: "put",
  decision: { id, value } as RawDecision,
});
const project = (text: string, defaults: readonly RawDecision[] = []) =>
  projectDecisions(readEvents(text).events, defaults);

/** The ops of each change that has any, and the decisions after all of them. */
function play(changes: Step[][]) {
  const model = new Map<string, RawDecision>(starting.map((d) => [d.id, d]));
  const all: DecisionOp[][] = [];
  for (const each of changes) {
    const ops: DecisionOp[] = [];
    for (const { id, value } of each) {
      if (value === null) {
        if (!model.delete(id)) continue;
        ops.push({ op: "remove", id });
      } else {
        const op = put(id, value);
        if (op.op === "put") model.set(id, op.decision);
        ops.push(op);
      }
    }
    if (ops.length > 0) all.push(ops);
  }
  return { all, after: [...model.values()] };
}

describe("the decisions as a projection of the log", () => {
  test.prop([steps, fc.nat(50), fc.boolean()])(
    "are what the changes make of the start, with other events between them or not",
    (changes, revision, between) => {
      const { all, after } = play(changes);
      const other = between ? line({ type: "enhanced", target: "still" }) : "";
      const text =
        other +
        start(revision, starting) +
        all.map((ops, index) => change(revision + 1 + index, ops) + other).join("");
      expect(project(text)).toEqual({
        revision: revision + all.length,
        decisions: after,
      });
    },
  );

  test.prop([steps])(
    "of a log without a start are what the changes make of the defaults",
    (changes) => {
      const { all, after } = play(changes);
      const text = all.map((ops, index) => change(1 + index, ops)).join("");
      expect(project(text, starting)).toEqual(
        all.length === 0 ? null : { revision: all.length, decisions: after },
      );
    },
  );

  test.prop([steps, fc.nat()])(
    "of a log cut off after any change are the decisions as they were then",
    (changes, pick) => {
      const { all } = play(changes);
      const kept = all.slice(0, all.length === 0 ? 0 : pick % (all.length + 1));
      const text = start(0, starting) + kept.map((ops, index) => change(1 + index, ops)).join("");
      expect(project(text)?.decisions).toEqual(
        kept.reduce<readonly RawDecision[]>((decisions, ops) => applyOps(decisions, ops), starting),
      );
    },
  );

  test.prop([steps, steps, fc.nat(50)])(
    "begin at the start, whatever an older yarpod wrote before it",
    (older, changes, revision) => {
      const history = play(older).all.map((ops, index) => change(9 - (index % 3), ops));
      const { all, after } = play(changes);
      const text =
        history.join("") +
        start(revision, starting) +
        all.map((ops, index) => change(revision + 1 + index, ops)).join("");
      expect(project(text)).toEqual({
        revision: revision + all.length,
        decisions: after,
      });
    },
  );

  it("are none when no event touches them", () => {
    expect(project("", starting)).toBeNull();
    expect(project(line({ type: "enhanced" }), starting)).toBeNull();
  });

  it("take the later of two changes under one revision in an older log, and refuse them in a new one", () => {
    const twice = change(1, [put("x")]) + change(2, [put("lost")]) + change(2, [put("y")]);
    const after = twice + change(3, [{ op: "remove", id: "x" }]);
    expect(project(after)).toMatchObject({ revision: 3, decisions: [{ id: "y" }] });
    // Three times over is the same: each takes the place of the one before.
    expect(project(twice + change(2, [put("z")]))?.decisions).toMatchObject([
      { id: "x" },
      { id: "z" },
    ]);
    expect(() => project(start(0, []) + twice)).toThrow(
      "line 4 (change): revision 2 does not follow 2",
    );
  });

  it.each([
    [change(2, [put("x")]), "line 1 (change): revision 2 does not follow 0"],
    [start(3, []) + change(3, [put("x")]), "line 2 (change): revision 3 does not follow 3"],
    [start(0, []) + start(0, []), "line 2 (episode-started): the episode has already started"],
    [start(0, []) + change(1, [{ op: "remove", id: "x" }]), 'no decision with id "x"'],
    [line({ type: "change", revision: 1 }), "line 1 (change): its ops are not a list"],
    [line({ type: "change", ops: [] }), "line 1 (change): its revision is not a whole number"],
    [line({ type: "change", revision: 1, ops: [{ op: "move" }] }), 'ops[0].op is neither "put"'],
    [line({ type: "change", revision: 1, ops: [{ op: "put" }] }), "ops[0].decision is not an"],
    [line({ type: "episode-started", revision: 0 }), "its decisions are not a list"],
    [line({ type: "episode-started", revision: 0, decisions: [{}] }), "decisions[0].id is not a"],
  ])("refuse a log that cannot be replayed: %s", (text, message) => {
    expect(() => project(text)).toThrow(EventError);
    expect(() => project(text)).toThrow(message);
  });
});

describe("reading a log", () => {
  test.prop([fc.array(fc.string({ unit: "binary" })), fc.nat()])(
    "splits its bytes at the last line end, wherever a write stopped",
    (texts, cut) => {
      const whole = texts.map((text) => line({ type: "a", text })).join("");
      const next = new TextEncoder().encode(JSON.stringify({ type: "caf\u00e9 \u{1f916}" }));
      const piece = next.subarray(0, cut % (next.length + 1));
      const start = new TextEncoder().encode(whole);
      const bytes = new Uint8Array([...start, ...piece]);
      const read = decodeLog(bytes);
      expect(read).toMatchObject({ text: whole, whole: start.length });
      expect(read.rest === "").toBe(piece.length === 0);
      expect(read.restIsEvent).toBe(piece.length === next.length);
    },
  );

  test.prop([fc.array(fc.record({ type: fc.string(), text: fc.string() })), fc.nat()])(
    "gives every whole line, and what a write left after them",
    (events, cut) => {
      const whole = events.map(line).join("");
      const next = JSON.stringify({ type: "enhanced", before: "a hand" });
      const piece = next.slice(0, cut % (next.length + 1));
      const read = readEvents(whole + piece);
      expect(read.events.map(({ fields }) => fields)).toEqual(events);
      expect(read.events.map((event) => event.line)).toEqual(events.map((_, index) => index + 1));
      expect(read.unfinished).toBe(piece);
    },
  );

  it("takes a tail that is not UTF-8 for no event, though it looks like one", () => {
    const text = new TextEncoder().encode('{"type":"a","text":"?"}');
    text[text.indexOf(0x3f)] = 0xff;
    expect(decodeLog(text)).toMatchObject({ text: "", whole: 0, restIsEvent: false });
    expect(() => decodeLog(new Uint8Array([...text, 0x0a]))).toThrow("not UTF-8");
  });

  it("names a whole line that is no event, and skips empty ones", () => {
    const good = line({ type: "a" });
    expect(() => readEvents(`${good}{ torn\n${good}`)).toThrow("line 2 is not JSON");
    expect(() => readEvents(`${good}[]\n`)).toThrow("line 2 is not an event");
    expect(() => readEvents(line({ time: "now" }))).toThrow("line 1 is not an event");
    expect(readEvents(`\n${good}\n${good}`).events.map((event) => event.line)).toEqual([2, 4]);
  });

  it("counts the events of each type, the most frequent first", () => {
    const { events } = readEvents(["b", "a", "c", "a"].map((type) => line({ type })).join(""));
    expect(countEvents(events)).toEqual([
      ["a", 2],
      ["b", 1],
      ["c", 1],
    ]);
  });
});
