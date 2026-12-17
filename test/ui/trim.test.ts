// Exercise a burst against a fake clock and record writes at the persistence boundary.
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { range, type Range } from "../../src/core/time.ts";
import type { CutDecision, Decision, Turn } from "../../src/core/types.ts";
import { edgeWords, gather } from "../../src/ui/trim.ts";

const cut: CutDecision = {
  id: "trim",
  kind: "cut",
  range: range(1000, 2000),
  certainty: "certain",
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

function recorder() {
  const writes: Range[] = [];
  const moves = gather({
    changed() {},
    notify: (message) => {
      throw Error(message);
    },
    async save(base, range) {
      writes.push(range);
      return { ...base, range };
    },
  });
  return { writes, moves };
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
  const writes: Range[] = [];
  const moves = gather({
    changed() {},
    notify: (message) => {
      throw Error(message);
    },
    async save(_base, span) {
      writes.push(span);
      return undefined;
    },
  });
  moves.move(cut, { edge: "start", to: 2020 });
  await vi.advanceTimersByTimeAsync(500);
  expect(moves.draft).toBeUndefined();
  moves.move(cut, { edge: "start", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([{ start: 2020, end: 2000 }, range(999, 2000)]);
});
it("leaving a pass suppresses replay, not the pending write or the next trim", async () => {
  const { moves, writes } = recorder();
  moves.move(cut, { edge: "start", by: 1 });
  moves.silence();
  expect(moves.replay).toBe(false);
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1001, 2000)]);
  moves.move({ ...cut, range: range(1001, 2000) }, { edge: "start", by: 1 });
  expect(moves.replay).toBe(true);
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([range(1001, 2000), range(1002, 2000)]);
});

it("serializes a second burst that starts during a slow write", async () => {
  const writes: Range[] = [];
  const moves = gather({
    changed() {},
    notify: (message) => {
      throw Error(message);
    },
    async save(base, span) {
      writes.push(span);
      await new Promise<void>((resolve) => setTimeout(resolve, 750));
      return { ...base, range: span };
    },
  });
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(500);
  moves.move(cut, { edge: "end", by: 1 });
  await vi.advanceTimersByTimeAsync(300);
  expect(writes).toEqual([range(1000, 2001)]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(writes).toEqual([range(1000, 2001), range(1000, 2002)]);
  expect(moves.draft).toBeUndefined();
});
