// Exercise a burst against a fake clock and record writes at the persistence boundary.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { range, type Range } from "../../src/core/time.ts";
import type { CutDecision, Decision, Turn } from "../../src/core/types.ts";
import { edgeWords, gather } from "../../src/ui/trim.ts";
import { show as screen } from "./stage.ts";

const cut: CutDecision = {
  id: "trim",
  kind: "cut",
  range: range(1000, 2000),
  certainty: "certain",
  audio: defaultCutAudio(),
  cover: null,
  reason: "",
  origin: "user",
};
function turn(host: Turn["host"], ...starts: number[]): Turn {
  return {
    host,
    range: range(900, 2200),
    words: starts.map((start) => ({ text: `${start}`, range: range(start, start + 2) })),
  };
}
const show: Decision = {
  id: "show",
  kind: "show",
  reason: "",
  origin: "user",
  range: range(950, 2100),
};
const words = edgeWords([
  turn("josh", 905, 990, 998, 1002, 1010, 1996, 1999, 2002, 2006, 2110),
  turn("ian", 986, 994, 1000, 1004, 1992, 1994, 2000, 2004),
]);

it("merges turns by source time and reports the three closest words on each side", () => {
  expect(words([show, cut], cut, cut.range)).toEqual({
    before: "990 994 998",
    first: "1000 1002 1004",
    last: "1994 1996 1999",
    after: "2000 2002 2004",
  });
  expect(words([show, cut], cut, range(999, 2001))).toEqual({
    before: "986 990 994",
    first: "998 1000 1002",
    last: "1996 1999 2000",
    after: "2002 2004 2006",
  });
});
it("never describes words outside the show or in other cuts as kept", () => {
  const previous = { ...cut, id: "previous", range: range(986, 998) };
  const next = { ...cut, id: "next", range: range(2000, 2008) };
  const context = words([show, cut, previous, next], cut, cut.range);
  expect(context.before).toBe("998");
  expect(context.after).toBe("");
  expect(edgeWords([])([show, cut], cut, cut.range)).toEqual({
    before: "",
    first: "",
    last: "",
    after: "",
  });
});

type Saved = Awaited<ReturnType<Parameters<typeof gather>[0]["save"]>>;
/** The decisions as the editor holds them: one cut, replaced by each accepted save. */
function recorder(answer?: (base: CutDecision, span: Range) => Promise<Saved>) {
  const writes: Range[] = [];
  const bases: CutDecision[] = [];
  const notes: string[] = [];
  const desk: { now: CutDecision | undefined } = { now: cut };
  const moves = gather({
    changed() {},
    async saveSegment() {
      throw Error("No segment is trimmed here");
    },
    notify: (message) => notes.push(message),
    state: () => ({ ...screen, decisions: desk.now ? [show, desk.now] : [show] }),
    async save(base, span) {
      writes.push(span);
      bases.push(base);
      const accepted = answer ? await answer(base, span) : { ...base, range: span };
      if (typeof accepted === "object") desk.now = accepted;
      return accepted;
    },
  });
  return { writes, bases, notes, desk, moves };
}
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test.prop([fc.integer({ min: 1, max: 120 }), fc.constantFrom(-5, -1, 1, 5)])(
  "does not save even across the OS's initial repeat delay; saves the full change once on release",
  async (count, by) => {
    const { moves, writes } = recorder();
    for (let i = 0; i < count; i++) {
      moves.move(cut, { edge: "start", by, held: "arrowleft" });
      await vi.advanceTimersByTimeAsync(i === 0 ? 1200 : 35);
    }
    expect(writes).toEqual([]);
    expect(moves.draft?.range).toEqual(range(1000 + count * by, 2000));
    moves.release("arrowleft");
    await vi.advanceTimersByTimeAsync(500);
    expect(writes).toEqual([range(1000 + count * by, 2000)]);
    expect(moves.draft).toBeUndefined();
  },
);
it("accumulates quick taps, steppers and a playhead placement on either edge", async () => {
  const { moves, writes } = recorder();
  for (let i = 0; i < 2; i++) {
    moves.move(cut, { edge: "start", by: 1, held: "arrowright" });
    moves.release("arrowright");
    await vi.advanceTimersByTimeAsync(70);
  }
  moves.move(cut, { edge: "end", to: 1950 });
  moves.move(cut, { edge: "end", by: -24 });
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1002, 1926)]);
});
it("rolls a refused draft back and starts the next edit from accepted state", async () => {
  const { moves, writes, notes } = recorder(async () => undefined);
  moves.move(cut, { edge: "start", to: 2020 });
  await vi.advanceTimersByTimeAsync(500);
  expect(moves.draft).toBeUndefined();
  moves.move(cut, { edge: "start", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([{ start: 2020, end: 2000 }, range(999, 2000)]);
  expect(notes).toEqual([]);
});
it("serializes a second burst that starts during a slow write", async () => {
  const { moves, writes, notes } = recorder(async (base, span) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 750));
    return { ...base, range: span };
  });
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(500);
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(300);
  expect(writes).toEqual([range(1000, 2001)]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(writes).toEqual([range(1000, 2001), range(1000, 2002)]);
  expect(moves.draft).toBeUndefined();
  expect(notes).toEqual([]);
});

it("applies a gathered move to the cut as it now is, found by its id", async () => {
  const { moves, writes, bases, notes, desk } = recorder();
  for (let i = 0; i < 3; i++) moves.move(cut, { edge: "start", by: 1, held: "arrowright" });
  moves.move(cut, { edge: "end", by: -5, held: "arrowleft" });
  // Another change is accepted while the keys are held: every decision is a new object.
  const newer: CutDecision = { ...cut, certainty: "judgment", range: range(1010, 2040) };
  desk.now = newer;
  moves.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(bases).toEqual([newer]);
  expect(writes).toEqual([range(1013, 2035)]);
  expect(notes).toEqual([]);
  expect(moves.draft).toBeUndefined();
});
it("keeps an edge put at a frame at that frame, whatever the cut became meanwhile", async () => {
  const { moves, writes, notes, desk } = recorder();
  // The in is put ten frames before where it was, as E does at the playhead,
  // then nudged one frame on; the out is moved by two frames.
  const put = cut.range.start - 10;
  moves.move(cut, { edge: "start", to: put });
  moves.move(cut, { edge: "start", by: 1 });
  moves.move(cut, { edge: "end", by: 2 });
  // Another change moves both edges of the cut before the save goes out.
  desk.now = { ...cut, range: range(cut.range.start + 10, cut.range.end + 40) };
  await vi.advanceTimersByTimeAsync(500);
  // The placed edge is where it was put; the moved one moved from where it now is.
  expect(writes).toEqual([range(put + 1, cut.range.end + 42)]);
  expect(notes).toEqual([]);
});

it("keeps the move while another save is in flight, then saves it", async () => {
  let busy = 2;
  const { moves, writes, bases, notes, desk } = recorder(async (base, span) =>
    busy-- > 0 ? "busy" : { ...base, range: span },
  );
  moves.move(cut, { edge: "start", by: 4 });
  await vi.advanceTimersByTimeAsync(200);
  expect(moves.draft?.range).toEqual(range(1004, 2000));
  const newer: CutDecision = { ...cut, reason: "enhanced" };
  desk.now = newer;
  await vi.advanceTimersByTimeAsync(1000);
  expect(writes).toEqual([range(1004, 2000), range(1004, 2000), range(1004, 2000)]);
  expect(bases.at(-1)).toBe(newer);
  expect(desk.now).toEqual({ ...newer, range: range(1004, 2000) });
  expect(notes).toEqual([]);
  expect(moves.draft).toBeUndefined();
});
it("stops waiting for a save that never ends, and says so", async () => {
  const { moves, writes, notes } = recorder(async () => "busy");
  moves.move(cut, { edge: "start", by: 1 });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(notes).toEqual(["Another change is still saving. The move was given up."]);
  expect(writes.length).toBeGreaterThan(400);
  expect(moves.draft).toBeUndefined();
  const count = writes.length;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(writes.length).toBe(count);
});
it("gives the move up, saying why, when the cut is gone", async () => {
  const { moves, writes, notes, desk } = recorder();
  moves.move(cut, { edge: "end", by: 1, held: "arrowright" });
  desk.now = undefined;
  moves.release("arrowright");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([]);
  expect(notes).toEqual(["The cut was removed while trimming. The move was given up."]);
  expect(moves.draft).toBeUndefined();
});
it("saves the move when Alt is let go before the arrow", async () => {
  const { moves, writes, notes } = recorder();
  for (let i = 0; i < 3; i++) moves.move(cut, { edge: "end", by: 1, held: "arrowright" });
  moves.release("alt");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1000, 2003)]);
  moves.release("arrowright");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1000, 2003)]);
  expect(notes).toEqual([]);
});
it("trims on after a save that fails, and says what failed", async () => {
  let failures = 1;
  const { moves, writes, notes, desk } = recorder(async (base, span) => {
    if (failures-- > 0) throw Error("The disk is full");
    return { ...base, range: span };
  });
  moves.move(cut, { edge: "start", by: 2 });
  await vi.advanceTimersByTimeAsync(500);
  expect(notes).toEqual(["The disk is full"]);
  expect(moves.draft).toBeUndefined();
  moves.move(cut, { edge: "start", by: 3 });
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1002, 2000), range(1003, 2000)]);
  expect(desk.now?.range).toEqual(range(1003, 2000));
  expect(moves.draft).toBeUndefined();
});

it("saves a move that waits at once when it is asked to, as Undo does", async () => {
  const { moves, writes } = recorder();
  moves.move(cut, { edge: "start", by: 1, held: "arrowright" });
  await moves.drain();
  expect(writes).toEqual([range(1001, 2000)]);
  expect(moves.draft).toBeUndefined();
  await moves.drain();
  expect(writes).toHaveLength(1);
});

it("moves on from where a cut is after it was combined with another while a key went down", async () => {
  // The save makes one cut of it and one that ends at 2100.
  let first = true;
  const { moves, writes } = recorder(async (base, span) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 750));
    const accepted = { ...base, range: first ? range(span.start, 2100) : span };
    first = false;
    return accepted;
  });
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(500);
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(writes).toEqual([range(1000, 2001), range(1000, 2101)]);
});
