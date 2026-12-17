// The restored show includes a bumper exactly at Out. Neither the bumper nor
// the frames after it belong to the cut-only pass.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { range } from "../../src/core/time.ts";
import type { CutDecision, Shot } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import { audition } from "../../src/ui/view.ts";

const cut: CutDecision = {
  id: "removed",
  kind: "cut",
  origin: "user",
  reason: "",
  certainty: "certain",
  cover: { before: { host: "josh", frames: 110 }, after: { host: "ian", frames: 96 } },
  range: range(1000, 1150),
};
function hosts(start: number, end: number, source: number): Shot {
  return {
    out: range(start, end),
    decision: null,
    source: { kind: "hosts", start: source, part: "b", layout: { kind: "twoUp" } },
  };
}
const restored: State = {
  revision: 1,
  decisions: [],
  episode: {
    number: 29,
    frames: 1500,
    parts: [{ id: "b", offset: 500, frames: 1000, claps: [], shares: [], bleeps: [] }],
  },
  timeline: {
    frames: 400,
    markers: [],
    sounds: [],
    shots: [
      hosts(0, 100, 400),
      hosts(100, 250, 500),
      { out: range(250, 300), decision: "bump", source: { kind: "black" } },
      hosts(300, 400, 650),
    ],
  },
};
const show: State = {
  ...restored,
  decisions: [cut],
  timeline: {
    frames: 250,
    shots: [],
    sounds: [],
    markers: [{ decision: cut.id, kind: "cut", out: 100 }],
  },
};

test.prop([fc.integer({ min: 1, max: 100 }), fc.integer({ min: 1, max: 150 })])(
  "restoring the cut adds exactly its length between the same handles",
  (before, after) => {
    const roll = { before, after };
    const join = audition(show, cut, "around", roll)!;
    const uncut = audition(restored, cut, "uncut", roll)!;
    expect(uncut.start).toBe(join.start);
    expect(uncut.end - join.end).toBe(150);
    expect(join).toEqual(range(100 - before, 100 + after));
    expect(audition(restored, cut, "only", roll)).toEqual(range(100, 250));
  },
);
it("defaults to two seconds each side, independent of the cover", () => {
  expect(audition(show, cut)).toEqual(range(52, 148));
  expect(audition(restored, cut, "uncut")).toEqual(range(52, 298));
});
it("limits the handles to the timeline, never slipping either cut edge", () => {
  const roll = { before: 240, after: 240 };
  expect(audition(show, cut, "around", roll)).toEqual(range(0, 250));
  expect(audition(restored, cut, "uncut", roll)).toEqual(range(0, 400));
  expect(audition(restored, cut, "only", roll)).toEqual(range(100, 250));
});
