// Goal: every job there ever was is listed once, as its events say it stands,
// also those of an older yarpod; bake-offs, credits and the slots that things
// were carried to are what the events say.
// Method: examples of each kind's life; a property on slots that are carried
// from proposal to proposal, against a plain simulation.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { projectDecisionsAt, readEvents } from "../../src/core/events.ts";
import {
  projectBakeoffs,
  projectCredits,
  recordingChanged,
  slotCarried,
  slotNames,
  slotNow,
} from "../../src/core/generation.ts";
import { projectSetups, setupContext } from "../../src/core/setups.ts";
import { projectWork, STALLED_NEXT } from "../../src/core/work.ts";
import { cut, segment, show } from "./scenario.ts";

let clock = 0;
const eventsOf = (...lines: object[]) =>
  readEvents(
    lines
      .map((line) => {
        const time = new Date(Date.UTC(2026, 11, 24) + (clock += 1000)).toISOString();
        return `${JSON.stringify({ time, ...line })}\n`;
      })
      .join(""),
  ).events;
const seen = (...lines: object[]) =>
  projectWork(eventsOf(...lines)).map(({ job, kind, state, message, result, slot }) => ({
    job,
    kind,
    state,
    ...(slot === undefined ? {} : { slot }),
    ...(message === undefined ? {} : { message }),
    ...(result === undefined ? {} : { result }),
  }));

describe("the jobs", () => {
  it.each(["starting-point", "render", "voice-over", "finalize", "learn"])(
    "of the kind %s run until they end, fail or are interrupted",
    (kind) => {
      const requested = { type: `${kind}-requested`, job: "j", slot: "s" };
      const base = { job: "j", kind, slot: "s" };
      expect(seen(requested)).toEqual([{ ...base, state: "running" }]);
      expect(seen(requested, { type: `${kind}-ended`, job: "j", result: 7 })).toEqual([
        { ...base, state: "done", result: 7 },
      ]);
      expect(seen(requested, { type: `${kind}-ended`, job: "j", error: "no" })).toEqual([
        { ...base, state: "failed", message: "no" },
      ]);
      expect(seen(requested, { type: `${kind}-interrupted`, job: "j", reason: "cut" })).toEqual([
        { ...base, state: "failed", message: "cut" },
      ]);
      const ended = { type: `${kind}-ended`, job: "j", result: 7 };
      expect(() => seen(requested, ended, ended)).toThrow("line 3");
      expect(() => seen(ended)).toThrow("j was not asked for");
      expect(() => seen(requested, requested)).toThrow("already asked for");
    },
  );

  it("keep the request and the steps, for a start to go on from", () => {
    const events = eventsOf(
      { type: "voice-over-requested", job: "j", slot: "s", raw: "a.wav" },
      { type: "voice-over-stopped", job: "j" },
    );
    const [work] = projectWork(events);
    expect(work!.request.raw).toBe("a.wav");
    expect(work!.steps.map(({ type }) => type)).toEqual(["voice-over-stopped"]);
  });

  it("have stills and videos among them, in the order they were asked for", () => {
    const stills = {
      type: "stills-requested",
      job: "st",
      for: { slot: "s" },
      prompt: "",
      sent: "",
    };
    const video = {
      type: "video-requested",
      job: "v",
      slot: "s",
      model: "m",
      seconds: 8,
      still: "a",
      prompt: "",
      name: "n",
    };
    expect(
      seen(
        { type: "render-requested", job: "r" },
        { ...stills, count: 2, dir: "d", name: "n" },
        { type: "still-refused", job: "st", index: 1, words: "No." },
        video,
        { type: "video-submitted", job: "v", comfyJob: "c", credits: 1 },
        { type: "video-stalled", job: "v", error: "no route" },
      ),
    ).toEqual([
      { job: "r", kind: "render", state: "running" },
      { job: "st", kind: "stills", state: "running", slot: "s" },
      {
        job: "v",
        kind: "video",
        state: "failed",
        slot: "s",
        message: `no route. ${STALLED_NEXT}`,
      },
    ]);
  });

  it("have a bake-off with what each model gave, and why one that is not over failed for now", () => {
    const requested = {
      type: "bakeoff-requested",
      job: "b",
      slot: "s",
      still: "a",
      prompt: "",
      seconds: 8,
      models: ["one", "two"],
    };
    const result = { model: "one", seconds: 3, refused: "No." };
    const one = { type: "bakeoff-result", job: "b", result };
    const base = { job: "b", kind: "bakeoff", slot: "s" };
    expect(seen(requested, one)).toEqual([{ ...base, state: "running" }]);
    expect(
      seen(requested, one, { type: "bakeoff-stalled", job: "b", model: "two", error: "no route" }),
    ).toEqual([{ ...base, state: "failed", message: `two: no route. ${STALLED_NEXT}` }]);
    expect(seen(requested, one, { type: "bakeoff-ended", job: "b" })).toEqual([
      { ...base, state: "done", result: [result] },
    ]);
    expect(seen(requested, { type: "bakeoff-ended", job: "b", error: "over" })).toEqual([
      { ...base, state: "failed", message: "over" },
    ]);
  });

  it("have those of an older yarpod, which wrote one event at the end and named few of them", () => {
    expect(
      seen(
        { type: "proposer", note: "", runner: "codex", proposal: 1 },
        { type: "rendered", revision: 3, mov: "a.mov", error: "podio failed" },
        { type: "rendered", revision: 4, mov: "b.mov", mastered: "b.mp4" },
        { type: "voice-over", slot: "s", file: "a.wav" },
        { type: "voice-over-finalized", slot: "s", recorded: "a.wav", file: "b.wav", bleeps: 1 },
      ),
    ).toEqual([
      { job: "starting-point@1", kind: "starting-point", state: "done", result: { proposal: 1 } },
      { job: "render@2", kind: "render", state: "failed", message: "podio failed" },
      {
        job: "render@3",
        kind: "render",
        state: "done",
        result: { revision: 4, mov: "b.mov", mastered: "b.mp4" },
      },
      {
        job: "voice-over@4",
        kind: "voice-over",
        state: "done",
        slot: "s",
        result: { media: { path: "a.wav" } },
      },
      {
        job: "finalize@5",
        kind: "finalize",
        state: "done",
        slot: "s",
        result: { media: { path: "b.wav" }, bleeps: 1 },
      },
    ]);
  });
});

describe("the bake-offs", () => {
  const requested = {
    type: "bakeoff-requested",
    job: "b",
    slot: "s",
    still: "a.png",
    prompt: "p",
    seconds: 8,
    models: ["one", "two"],
  };
  const of = (...lines: object[]) => projectBakeoffs(eventsOf(...lines))[0]!;

  it("forget that a model stalled when it has ended", () => {
    const stalled = { type: "bakeoff-stalled", job: "b", model: "one", error: "no route" };
    const result = { model: "one", seconds: 9, failed: "no frames" };
    const { entries } = of(requested, stalled, { type: "bakeoff-result", job: "b", result });
    expect(entries[0]).toMatchObject({ stalled: null, result });
  });

  it("say how far each model has come", () => {
    const work = of(
      requested,
      { type: "bakeoff-submitting", job: "b", model: "one" },
      { type: "bakeoff-submitted", job: "b", model: "one", comfyJob: "c", credits: 5 },
      { type: "bakeoff-stalled", job: "b", model: "one", error: "no route" },
      { type: "bakeoff-made", job: "b", model: "one", file: "one.mp4" },
      { type: "bakeoff-result", job: "b", result: { model: "two", seconds: 9, refused: "No." } },
    );
    expect(work).toMatchObject({ job: "b", slot: "s", state: "running" });
    expect(work.entries).toEqual([
      {
        model: "one",
        sending: true,
        submitted: { comfyJob: "c", credits: 5 },
        made: "one.mp4",
        stalled: null,
        result: null,
      },
      {
        model: "two",
        sending: false,
        submitted: null,
        made: null,
        stalled: null,
        result: { model: "two", seconds: 9, refused: "No." },
      },
    ]);
  });

  it("have those of an older yarpod, without a slot", () => {
    const { slot: _slot, type: _type, ...rest } = requested;
    const results = [
      { model: "one", seconds: 3, failed: "x" },
      { model: "two", seconds: 4, media: { path: "two.mp4" } },
    ];
    const work = of({ ...rest, type: "bakeoff", results });
    expect(work).toMatchObject({ slot: null, state: "done" });
    expect(work.entries.map(({ result }) => result)).toEqual(results);
    expect(of({ ...rest, type: "bakeoff", error: "over" })).toMatchObject({
      state: "failed",
      error: "over",
    });
  });

  it("refuse a model that was not asked for, and one that ends twice", () => {
    const result = {
      type: "bakeoff-result",
      job: "b",
      result: { model: "one", seconds: 1, failed: "x" },
    };
    expect(() => of(requested, result, result)).toThrow("one has already ended");
    expect(() =>
      of(requested, { type: "bakeoff-made", job: "b", model: "three", file: "x" }),
    ).toThrow("b has no model three");
  });
});

it("has the credits in order, those of the older ledger first", () => {
  const entries = [
    { op: "reserve", id: "1:a", credits: 5, at: "then" },
    { op: "release", id: "1:a", reason: "refused" },
  ];
  expect(
    projectCredits(
      eventsOf(
        { type: "credits-imported", entries },
        { type: "credits-reserved", id: "2:b", credits: 7 },
        { type: "credits-released", id: "2:b", reason: "no" },
      ),
    ),
  ).toEqual([
    { op: "reserve", id: "1:a", credits: 5 },
    { op: "release", id: "1:a", reason: "refused" },
    { op: "reserve", id: "2:b", credits: 7 },
    { op: "release", id: "2:b", reason: "no" },
  ]);
  expect(() => projectCredits(eventsOf({ type: "credits-reserved", id: "x" }))).toThrow("line 1");
});

test.prop([
  fc.array(fc.shuffledSubarray([0, 1, 2, 3], { minLength: 4 }), { minLength: 1, maxLength: 6 }),
  fc.nat(),
])(
  "finds the slot that holds what a slot held at any time, though each proposal uses the same names again",
  (proposals, pick) => {
    // Four things in four slots. Each proposal puts them in the same four, in some order.
    let slots = [0, 1, 2, 3];
    const then = pick % (proposals.length + 1);
    let at = slots;
    const lines = proposals.map((order, n) => {
      if (n === then) at = slots;
      const carried = Object.fromEntries(
        slots.map((slot, thing) => [`s${slot}`, `s${order[thing]}`]),
      );
      slots = order;
      return { type: "change", revision: 1, proposal: 1, carried, ops: [] };
    });
    if (then === proposals.length) at = slots;
    const now = slotNow(eventsOf(...lines));
    // Something made for a thing's slot after `then` proposals is with the thing.
    expect(at.map((slot) => now(`s${slot}`, then))).toEqual(slots.map((slot) => `s${slot}`));
    expect(now("never", 0)).toBe("never");
  },
);

it("knows every name a slot has had since a line, and whether its recording changed", () => {
  const change = (fields: object) => ({ type: "change", revision: 1, ...fields });
  const holding = (id: string, path: string | null) => ({
    op: "put",
    decision: { id, slot: { voiceOver: path === null ? null : { recorded: { path } } } },
  });
  const events = eventsOf(
    change({ ops: [holding("a", "one.wav")] }),
    change({ carried: { a: "b" }, ops: [holding("b", "one.wav"), holding("a", null)] }),
    change({ carried: { b: "c" }, ops: [holding("c", "two.wav")] }),
  );
  expect(slotNames(events, "a", 1)).toEqual(["a", "b", "c"]);
  expect(slotNames(events, "b", 2)).toEqual(["b", "c"]);
  expect(slotNames(events, "c", 3)).toEqual(["c"]);
  // The last proposal did not carry a, which can be another slot's name by then.
  expect(slotCarried(events, "a", 1)).toBe("c");
  expect(slotCarried(events, "a", 2)).toBeNull();
  expect(slotCarried(events, "a", 3)).toBe("a");
  // Carried from a to b as it was, and replaced in c.
  expect(recordingChanged(events.slice(0, 2), "a", 2)).toBe(false);
  expect(recordingChanged(events, "a", 2)).toBe(true);
  expect(recordingChanged(events, "a", 3)).toBe(false);
});

it("has the decisions as they were at any revision, and none for one that never was", () => {
  const put = (id: string) => ({ op: "put", decision: { id } });
  const events = eventsOf(
    { type: "episode-started", revision: 4, decisions: [{ id: "a" }] },
    { type: "change", revision: 5, ops: [put("b")] },
    { type: "enhanced" },
    { type: "change", revision: 6, ops: [put("c")] },
  );
  const idsAt = (revision: number) =>
    projectDecisionsAt(events, [], revision)?.decisions.map(({ id }) => id) ?? null;
  expect([4, 5, 6, 7, 3].map(idsAt)).toEqual([["a"], ["a", "b"], ["a", "b", "c"], null, null]);
  expect(projectDecisionsAt([], [{ id: "d" }], 0)?.decisions).toEqual([{ id: "d" }]);
});

describe("a segment's setup", () => {
  const first = segment("one", 100);
  const second = segment("two", 200);
  const key = (...others: Parameters<typeof setupContext>[0][number][]) =>
    setupContext([show(0, 400), first, second, ...others], first)!.key;

  it("holds while what is heard in the segment is the same", () => {
    const inside = cut("c", 120, 130);
    const muted = { ...inside, audio: { josh: { in: 0, out: 2 }, ian: { in: 0, out: 0 } } };
    // A cut elsewhere, and the words beside the slot, change nothing that is heard here.
    expect(key(cut("c", 300, 310))).toBe(key());
    expect(new Set([key(), key(inside), key(muted)]).size).toBe(3);
  });

  it("of a closing is the last segment's, and there is none without a segment", () => {
    const closing = { ...segment("end", 0), kind: "closing" } as unknown as Parameters<
      typeof setupContext
    >[1];
    expect(setupContext([show(0, 400), second, first], closing)?.segment).toBe("two");
    expect(setupContext([show(0, 400)], closing)).toBeNull();
  });

  it("is the last one that was made for the same words", () => {
    const made = (topic: string) => ({
      type: "setup-made",
      segment: "one",
      key: "k",
      topic,
      bullets: ["b"],
    });
    expect(projectSetups(eventsOf(made("first"), made("again")))).toEqual({
      k: { topic: "again", bullets: ["b"] },
    });
  });
});
