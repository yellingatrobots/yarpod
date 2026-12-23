// Goal: a cut can be made around a segment, and moved, without a segment left inside it.
// Method: a property over random cuts and segments against the rules in `parse`; examples.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { joinedCut, outOfCuts, segmentsAround } from "../../src/core/around.ts";
import { derive } from "../../src/core/derive.ts";
import { parseDecisions } from "../../src/core/parse.ts";
import { contains, range } from "../../src/core/time.ts";
import type { CutDecision, Decision } from "../../src/core/types.ts";
import { cover, cut, episodeOf, media, segment, show, slot } from "./scenario.ts";

const after = (decisions: readonly Decision[], moved: readonly Decision[]) =>
  decisions.map((each) => moved.find(({ id }) => id === each.id) ?? each);

test.prop([
  fc.uniqueArray(fc.integer({ min: 10, max: 89 }), { maxLength: 8 }),
  fc.uniqueArray(fc.integer({ min: 10, max: 90 }), { minLength: 4, maxLength: 4 }),
])("leaves no segment in a cut, none outside the show, and no two together", (ats, edges) => {
  const [a, b, c, d] = edges.toSorted((x, y) => x - y) as [number, number, number, number];
  const other = cut("other", c, d);
  const made = cut("made", a, b);
  const free = ats.filter((at) => !contains(other.range, at));
  const segments = free.map((at) => segment(`s${at}`, at));
  const decisions = [show(10, 90), other, ...segments];
  const now = after(decisions, segmentsAround(decisions, made, null));
  const placed = now.flatMap((each) => (each.kind === "segment" ? [each.at] : []));
  const room = 80 - (b - a) - (d - c);
  fc.pre(room >= 2 * segments.length);
  expect(new Set(placed).size).toBe(segments.length);
  for (const at of placed) {
    expect(contains(range(10, 90), at)).toBe(true);
    expect(contains(made.range, at) || contains(other.range, at)).toBe(false);
  }
});

it("puts a segment it covers at its Start, and keeps it there when the Start moves", () => {
  const decisions = [show(0, 100), segment("s", 30), segment("far", 80)];
  const made = cut("c", 20, 40);
  const moved = segmentsAround(decisions, made, null);
  expect(moved).toEqual([segment("s", 40)]);
  const now = [...after(decisions, moved), made];
  expect(segmentsAround(now, cut("c", 20, 45), made.range)).toEqual([segment("s", 45)]);
  expect(segmentsAround(now, cut("c", 20, 35), made.range)).toEqual([segment("s", 35)]);
  // Its Stop is no matter of theirs.
  expect(segmentsAround(now, cut("c", 10, 40), made.range)).toEqual([]);
});

it.each([39, 41, 28, 52])("takes a segment along from %i, beside an edge of the cut", (at) => {
  const made = cut("c", 40, 40 + 12);
  const [moved] = segmentsAround([show(0, 100), segment("s", at)], made, null);
  expect(moved?.at ?? at).toBe(52);
});

it("leaves one that is further away, or that is at the Start of another cut", () => {
  const made = cut("c", 40, 50);
  expect(segmentsAround([show(0, 100), segment("s", 63), segment("t", 27)], made, null)).toEqual(
    [],
  );
  const another = [show(0, 100), cut("other", 20, 35), segment("s", 35)];
  expect(segmentsAround(another, made, null)).toEqual([]);
});

it("plays nothing between a cut and the video of a segment that it took along", () => {
  const episode = episodeOf([{ frames: 1000 }]);
  const filled = slot({ video: media("/v.mp4", 48) });
  // One frame after the cut, as the owner found it.
  const decisions = [show(0, 1000), { ...segment("s", 601), slot: filled }, cut("c", 400, 600)];
  const made = decisions[2] as CutDecision;
  const between = (list: readonly Decision[]) => {
    const { shots } = derive(episode, list);
    const clip = shots.findIndex(({ decision }) => decision === "s");
    return shots[clip - 1]!.source;
  };
  expect(between(decisions)).toMatchObject({ start: 600 });
  const now = after(decisions, segmentsAround(decisions, made, made.range));
  expect(between(now)).not.toMatchObject({ start: 600 });
  const { markers } = derive(episode, now);
  const outOf = (id: string) => markers.find(({ decision }) => decision === id)?.out;
  expect(outOf("s")).toBe(outOf("c"));
});

it("puts a segment that is moved into a cut at its Start, past cuts that touch", () => {
  const decisions = [show(0, 100), cut("a", 20, 30), cut("b", 30, 40)];
  expect([19, 20, 35, 40].map((at) => outOfCuts(decisions, at))).toEqual([19, 40, 40, 40]);
});

it("puts it before a cut that runs to the end of the show", () => {
  const decisions = [show(0, 100), segment("s", 90)];
  expect(segmentsAround(decisions, cut("c", 80, 100), null)).toEqual([segment("s", 79)]);
});

test.prop([
  fc.uniqueArray(fc.integer({ min: 10, max: 90 }), { minLength: 6, maxLength: 6 }),
  fc.record({ in: fc.integer({ min: -9, max: 9 }), more: fc.nat({ max: 9 }) }),
])(
  "makes one cut of those that overlap, which removes what they removed and no more",
  (edges, sound) => {
    const [a, b, c, d, e, f] = edges.toSorted((x, y) => x - y) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const audio = { in: Math.min(sound.in, 1), out: Math.max(sound.in + sound.more, -1) };
    const cuts = [cut("one", a, c, null, { josh: audio, ian: audio }), cut("two", d, f)];
    const { cut: joined, gone } = joinedCut([show(0, 100), ...cuts], cut("new", b, e));
    expect(joined).toMatchObject({ id: "new", range: range(a, f) });
    expect(gone).toEqual(["one", "two"]);
    // What it holds is what the rules take.
    const episode = episodeOf([{ frames: 1000 }]);
    expect(parseDecisions([show(0, 100), joined], episode)).toHaveLength(2);
  },
);

it("keeps what was set at each edge, and leaves cuts that only touch", () => {
  const josh = { in: -4, out: 6 };
  const first = cut("first", 100, 200, cover("josh", "ian"), { josh, ian: { in: 0, out: 0 } });
  const { cut: joined } = joinedCut([first], cut("new", 150, 300, cover("ian", "josh")));
  expect(joined.cover).toEqual({
    before: cover("josh", "ian").before,
    after: cover("ian", "josh").after,
  });
  expect(joined.audio.josh).toEqual({ in: -4, out: 0 });
  const beside = cut("new", 200, 300);
  expect(joinedCut([first], beside)).toEqual({ cut: beside, gone: [] });
});
