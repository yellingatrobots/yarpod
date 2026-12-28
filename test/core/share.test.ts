// Goal: a share is where the owner put it, never past what it can fill, and what the page
// saves is always something the parser accepts.
// Method: properties of the geometry over shapes, presets, views and moves.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { pictureMakesWay } from "../../src/core/pictures.ts";
import { shareClip } from "../../src/core/clips.ts";
import { derive } from "../../src/core/derive.ts";
import { parseDecisions } from "../../src/core/parse.ts";
import {
  movedView,
  placeShare,
  PLAIN_VIEW,
  plainShare,
  shareArea,
  withView,
  zoomedView,
  zoomsOf,
} from "../../src/core/share.ts";
import { contains } from "../../src/core/time.ts";
import type { SharePreset } from "../../src/core/types.ts";
import { aScenario, aView, cover, cut, episodeOf, picture, show } from "./scenario.ts";

const side = fc.integer({ min: 240, max: 4000 });
const aSize = fc.record({ width: side, height: side });
const aPreset = fc.constantFrom<SharePreset>("overlay", "rail", "shelf", "loupe");
const aMove = fc.record({
  x: fc.double({ min: -3000, max: 3000, noNaN: true }),
  y: fc.double({ min: -3000, max: 3000, noNaN: true }),
});
/** What a rounded position can be off by, in pixels, at the furthest zoom. */
const near = 0.5;

describe("the place of a share", () => {
  test.prop([aSize, aPreset, aView])(
    "it covers its area on an axis or lies inside it: never a gap that it could fill",
    (size, preset, view) => {
      const area = shareArea(preset);
      const at = placeShare(size, preset, view);
      for (const [start, length, from, room] of [
        [at.x, at.width, area.x, area.width],
        [at.y, at.height, area.y, area.height],
      ] as const) {
        const covers = start <= from + 1e-6 && start + length >= from + room - 1e-6;
        const isInside = start >= from - 1e-6 && start + length <= from + room + 1e-6;
        expect(covers || isInside).toBe(true);
      }
      expect(at.width / at.height).toBeCloseTo(size.width / size.height, 6);
      // Never smaller than whole, whatever the view says.
      const isWhole = at.width >= area.width - 1e-6 || at.height >= area.height - 1e-6;
      expect(isWhole).toBe(true);
    },
  );

  test.prop([aSize, aPreset])("whole and filling are what they say", (size, preset) => {
    const area = shareArea(preset);
    const zooms = zoomsOf(size, preset);
    const whole = placeShare(size, preset, { ...PLAIN_VIEW, zoom: zooms.whole });
    expect(whole.width).toBeLessThanOrEqual(area.width + 1e-6);
    expect(whole.height).toBeLessThanOrEqual(area.height + 1e-6);
    const filling = placeShare(size, preset, { ...PLAIN_VIEW, zoom: zooms.fills });
    expect(filling.width).toBeGreaterThanOrEqual(area.width - 1e-6);
    expect(filling.height).toBeGreaterThanOrEqual(area.height - 1e-6);
  });

  test.prop([aSize, aPreset, aView, aMove])(
    "a drag moves it as far as the pointer went, or to where it stops",
    (size, preset, view, by) => {
      const before = placeShare(size, preset, view);
      const moved = movedView(size, preset, view, by);
      const after = placeShare(size, preset, moved);
      expect(moved.zoom).toBe(view.zoom);
      for (const [axis, was, is, wanted] of [
        ["x", before.x, after.x, by.x],
        ["y", before.y, after.y, by.y],
      ] as const) {
        const isStopped = moved[axis] === 0 || moved[axis] === 1;
        const isStuck = moved[axis] === view[axis];
        if (!isStopped && !isStuck) expect(Math.abs(is - was - wanted)).toBeLessThan(near);
        // It never goes further than the pointer, nor the other way.
        expect(Math.abs(is - was)).toBeLessThanOrEqual(Math.abs(wanted) + near);
      }
    },
  );

  test.prop([
    aSize,
    aPreset,
    fc.double({ min: 0.01, max: 20, noNaN: true }),
    fc.double({ min: 1.5, max: 6, noNaN: true }),
  ])(
    "a zoom keeps what is under the pointer there, where nothing stops it",
    (size, preset, asked, from) => {
      const area = shareArea(preset);
      const point = { x: area.x + area.width / 3, y: area.y + area.height / 4 };
      const { fills, whole } = zoomsOf(size, preset);
      const view = { zoom: Math.min(8, fills * from), x: 0.4, y: 0.6 };
      const next = zoomedView(size, preset, view, asked, point);
      expect(next.zoom).toBeGreaterThanOrEqual(Math.max(whole, 0.1) - 1e-4);
      expect(next.zoom).toBeLessThanOrEqual(8);
      const [was, is] = [placeShare(size, preset, view), placeShare(size, preset, next)];
      const isFree = (at: number) => at > 0 && at < 1;
      if (is.width > area.width + 1 && was.width > area.width + 1 && isFree(next.x))
        expect((point.x - is.x) / is.width).toBeCloseTo((point.x - was.x) / was.width, 2);
      if (is.height > area.height + 1 && was.height > area.height + 1 && isFree(next.y))
        expect((point.y - is.y) / is.height).toBeCloseTo((point.y - was.y) / was.height, 2);
    },
  );

  test.prop([aSize, aPreset, aView, aMove, fc.double({ min: 0.001, max: 100, noNaN: true })])(
    "whatever is dragged or zoomed is a decision the parser gives back as it was",
    (size, preset, start, by, zoom) => {
      const episode = episodeOf([{ frames: 600, shares: [[{ start: 0, end: 600 }]] }]);
      const layout = { ...plainShare("screenshare1"), preset };
      const views = [movedView(size, preset, start, by), zoomedView(size, preset, start, zoom, by)];
      for (const view of views) {
        const decisions = [show(0, 600), picture("p", 0, 600, withView(layout, view))];
        const read = parseDecisions(JSON.parse(JSON.stringify(decisions)), episode);
        expect(read).toEqual(decisions);
      }
    },
  );

  it("shows what the owner's recordings lose at the sides, and keeps it with the whole share", () => {
    const size = { width: 1920, height: 970 };
    const plain = placeShare(size, "overlay", PLAIN_VIEW);
    expect(plain.height).toBe(720);
    expect(plain.x).toBeCloseTo(-72.6, 1);
    const { whole } = zoomsOf(size, "overlay");
    const all = placeShare(size, "overlay", { ...PLAIN_VIEW, zoom: whole });
    expect(all.x).toBeCloseTo(0, 6);
    expect(all.width).toBeCloseTo(1280, 6);
  });
});

describe("the clip of a share", () => {
  test.prop([aScenario, fc.nat()])(
    "a decision about it is valid, shows the share there and changes nothing else",
    ({ episode, decisions }, pick) => {
      const at = pick % episode.frames;
      const stretch = shareClip(episode, decisions, at);
      if (stretch === null) return;
      expect(contains(stretch.range, at)).toBe(true);
      const before = derive(episode, decisions);
      const after = derive(episode, [
        ...decisions,
        { ...picture("new", 0, 1, stretch.layout), ...stretch, covers: true },
      ]);
      // With the covers on and the layout as it was, the picture is as it was.
      const seen = ({ shots }: typeof before) =>
        shots.flatMap(({ out, source }) =>
          Array.from({ length: out.end - out.start }, (_, index) =>
            source.kind === "hosts"
              ? JSON.stringify([source.part, source.start + index, source.layout])
              : source.kind,
          ),
        );
      expect(seen(after)).toEqual(seen(before));
      expect(after.sounds).toEqual(before.sounds);
    },
  );

  const episode = episodeOf([{ frames: 3000, shares: [[{ start: 500, end: 2000 }]] }]);
  const share = plainShare("screenshare1");
  it("ends at the show and at the picture decisions beside it", () => {
    const decisions = [show(700, 2500), picture("p", 1500, 1600, { kind: "twoUp" })];
    expect(shareClip(episode, decisions, 800)?.range).toEqual({ start: 700, end: 1500 });
    expect(shareClip(episode, decisions, 1700)?.range).toEqual({ start: 1600, end: 2000 });
    expect(shareClip(episode, decisions, 1550)).toBeNull();
    expect(shareClip(episode, decisions, 2100)).toBeNull();
    expect(shareClip(episode, decisions, 600)).toBeNull();
  });

  it("keeps the covers of its cuts only when it says so", () => {
    const cuts = [show(0, 3000), cut("c", 1000, 1200, cover("josh", "ian", 100))];
    const placed = picture("p", 500, 2000, withView(share, { zoom: 2, x: 0, y: 0 }));
    const singles = (covers: boolean) =>
      derive(episode, [...cuts, covers ? { ...placed, covers: true as const } : placed])
        .shots.filter(({ source }) => source.kind === "hosts" && source.layout.kind === "single")
        .map(({ decision }) => decision);
    expect(singles(true)).toEqual(["c", "c"]);
    expect(singles(false)).toEqual([]);
  });

  it("does not take two views of one share for one shot", () => {
    const decisions = [
      show(0, 3000),
      picture("a", 600, 700, withView(share, { zoom: 2, x: 0, y: 0 })),
      picture("b", 700, 800, withView(share, { zoom: 2, x: 0, y: 1 })),
    ];
    const zoomed = derive(episode, decisions).shots.filter(({ decision }) => decision !== null);
    expect(zoomed.map(({ decision }) => decision)).toEqual(["a", "b"]);
  });
});

test.prop([
  fc.uniqueArray(fc.integer({ min: 0, max: 60 }), { minLength: 2, maxLength: 12 }),
  fc.integer({ min: 0, max: 59 }),
  fc.integer({ min: 1, max: 30 }),
])("a picture decision takes its frames from the others, and no more", (points, start, length) => {
  const sorted = points.toSorted((a, b) => a - b);
  const others = sorted
    .slice(1)
    .flatMap((end, index) =>
      index % 2 === 0 ? [picture(`p${index}`, sorted[index]!, end, { kind: "twoUp" })] : [],
    );
  const placed = picture("new", start, start + length, { kind: "single", host: "ian" });
  let made = 0;
  const { changed, gone } = pictureMakesWay(others, placed, () => `made${made++}`);
  const after = [
    ...others.filter(({ id }) => !gone.includes(id) && !changed.some((c) => c.id === id)),
    ...changed,
    placed,
  ];
  const at = (list: typeof after, frame: number) =>
    list.filter(({ range }) => contains(range, frame)).map(({ layout }) => layout.kind);
  for (let frame = 0; frame < 95; frame += 1) {
    const expected = contains(placed.range, frame) ? ["single"] : at(others, frame);
    expect(at(after, frame)).toEqual(expected);
  }
  expect(new Set(after.map(({ id }) => id)).size).toBe(after.length);
});
