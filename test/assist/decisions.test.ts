// Goal: arbitrary proposals cannot put overlapping or out-of-episode edits into the editor.
// Method: check the resulting set independently, including bad seconds and repeated citations.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { conversation, seconds } from "../../src/assist/conversation.ts";
import { repair } from "../../src/assist/decisions.ts";
import { contains, overlaps, range } from "../../src/core/time.ts";
import { episode } from "./episode.ts";

function recording(frames: number) {
  const source = episode(frames);
  const part = source.parts[0]!;
  const ian = { ...part.takes.ian, words: [{ text: "Hi", start: 17, end: 18, confidence: 1 }] };
  return { ...source, parts: [{ ...part, takes: { ...part.takes, ian } }] };
}
const source = recording(2400);
const talk = conversation(source);
const evidence = { turns: [1], reason: "A hand-off" };
const second = fc.integer({ min: -5, max: 105 });
const span = fc.record({ start: second, end: second }).map((times) => ({ ...times, ...evidence }));
const cut = fc
  .tuple(span, fc.constantFrom("certain", "judgment"))
  .map(([s, certainty]) => ({ ...s, certainty }));
const segment = second.map((at) => ({ ...evidence, at, title: "A topic" }));

test.prop([span, fc.array(span), fc.array(cut), fc.array(segment)])(
  "repair preserves the decision invariants",
  (show, coldOpen, cuts, segments) => {
    const { decisions } = repair(source, talk, { show, coldOpen, cuts, segments });
    const shows = decisions.filter((d) => d.kind === "show");
    const opens = decisions.filter((d) => d.kind === "coldOpen");
    const kept = decisions.filter((d) => d.kind === "cut");
    const markers = decisions.filter((d) => d.kind === "segment");
    expect(shows).toHaveLength(1);
    expect(opens.length).toBeLessThanOrEqual(1);
    expect(opens.some((d) => overlaps(d.range, shows[0]!.range))).toBe(false);
    expect(new Set(decisions.map((d) => d.id)).size).toBe(decisions.length);
    for (const decision of decisions) {
      expect(decision.origin).toBe("proposer");
      expect(decision.reason).toMatch(/^[^\n]+$/);
      if ("range" in decision) {
        const { start, end } = decision.range;
        expect(range(start, end)).toEqual(decision.range);
        expect(start).toBeLessThan(end);
        expect(end).toBeLessThanOrEqual(source.frames);
      }
    }
    for (const item of kept) {
      expect(
        [...opens, ...shows].some(
          (d) => contains(d.range, item.range.start) && contains(d.range, item.range.end - 1),
        ),
      ).toBe(true);
      expect(kept.some((d) => d !== item && overlaps(d.range, item.range))).toBe(false);
      expect(item.cover).not.toBeNull();
    }
    expect(new Set(markers.map((d) => d.at)).size).toBe(markers.length);
    for (const marker of markers) {
      expect(contains(shows[0]!.range, marker.at)).toBe(true);
      expect(kept.some((d) => contains(d.range, marker.at))).toBe(false);
      expect(marker.slot.video).toBeNull();
    }
  },
);

test.prop([fc.integer({ min: 0, max: source.frames - 1 }), fc.integer({ min: 1, max: 100 })])(
  "a show with a playable frame survives snapping and overshoot",
  (start, length) => {
    const result = repair(source, talk, {
      show: { ...evidence, start: start / 24, end: (start + length) / 24 },
      coldOpen: [],
      cuts: [],
      segments: [],
    });
    expect(result.decisions).toMatchObject([{ kind: "show", reason: evidence.reason }]);
    expect(result.dropped).toEqual([]);
  },
);

it("does not snap the cold open past a one-frame show start inside the same word", () => {
  const result = repair(source, talk, {
    show: { ...evidence, start: 429 / 24, end: 430 / 24 },
    coldOpen: [{ ...evidence, start: 1, end: 428 / 24 }],
    cuts: [],
    segments: [],
  });
  expect(result.decisions).toMatchObject([
    { kind: "coldOpen", range: range(24, 429) },
    { kind: "show", range: range(429, 430) },
  ]);
});

it("does not restore a cut snapped shut inside a word", () => {
  const result = repair(source, talk, {
    show: { ...evidence, start: 1, end: 98 },
    coldOpen: [],
    segments: [],
    cuts: [{ ...evidence, start: 429 / 24, end: 430 / 24, certainty: "certain" }],
  });
  expect(result.dropped).toEqual([expect.stringContaining("cuts[0]")]);
  expect(result.decisions).toHaveLength(1);
});

it("clamps overshoots to the recording without losing the show start or cold open", () => {
  const result = repair(source, talk, {
    show: { ...evidence, start: 10, end: 100.05 },
    coldOpen: [{ ...evidence, start: -0.1, end: 5 }],
    cuts: [{ ...evidence, start: 97, end: 101, certainty: "certain" }],
    segments: [],
  });
  expect(result.decisions).toMatchObject([
    { kind: "coldOpen", range: range(0, 120) },
    { kind: "show", range: range(240, 2400), reason: evidence.reason },
    { kind: "cut", range: range(2328, 2400) },
  ]);
  expect(result.dropped).toEqual([]);
  expect(result.clamped).toEqual([
    expect.stringMatching(/show\.end.*100\.05.*100/),
    expect.stringMatching(/coldOpen\[0\]\.start.*-0\.1.*0/),
    expect.stringMatching(/cuts\[0\]\.end.*101.*100/),
  ]);
});

it("keeps the part of the cold open before the show, but not one outside the recording", () => {
  const result = repair(source, talk, {
    show: { ...evidence, start: 10, end: 90 },
    coldOpen: [
      { ...evidence, start: -1, end: -0.01 },
      { ...evidence, start: 1, end: 11 },
    ],
    cuts: [],
    segments: [],
  });
  expect(result.decisions[0]).toMatchObject({ kind: "coldOpen", range: range(24, 240) });
  expect(result.dropped).toEqual([expect.stringContaining("coldOpen[0]")]);
  expect(result.clamped).toContainEqual(expect.stringMatching(/coldOpen\[1\]\.end.*11.*10/));
});

it("drops a time far outside the recording instead of clamping it", () => {
  // Frames or milliseconds given as seconds are a wrong answer, not a rounding slip.
  const result = repair(source, talk, {
    show: { ...evidence, start: 10, end: 90 },
    coldOpen: [{ ...evidence, start: 0, end: 6000 }],
    cuts: [{ ...evidence, start: 50, end: 150, certainty: "certain" }],
    segments: [1200, 90000, -30].map((at) => ({ ...evidence, at, title: "Far" })),
  });
  expect(result.decisions).toMatchObject([{ kind: "show", range: range(240, 2160) }]);
  expect(result.decisions).toHaveLength(1);
  expect(result.clamped).toEqual([]);
  expect(result.dropped).toHaveLength(5);

  // A show that is far off is not guessed at: the whole recording is kept for review.
  const lost = repair(source, talk, {
    show: { ...evidence, start: 240, end: 2400 },
    coldOpen: [],
    cuts: [],
    segments: [],
  });
  expect(lost.decisions).toMatchObject([{ kind: "show", range: range(0, 2400) }]);
  expect(lost.dropped).toEqual([expect.stringContaining("show")]);
});

it("clamps a negative show start and point times to playable frames", () => {
  const result = repair(source, talk, {
    show: { ...evidence, start: -0.2, end: 100 },
    coldOpen: [],
    cuts: [],
    segments: [-0.1, 100.05].map((at) => ({ ...evidence, at, title: "Start" })),
  });
  expect(result.decisions).toMatchObject([
    { kind: "show", reason: evidence.reason },
    { at: 0 },
    { at: 2399 },
  ]);
  expect(result.clamped).toHaveLength(3);
  expect(result.dropped).toEqual([]);
});

it("keeps valid evidence but strips terminal commands and bounds each title and reason", () => {
  const text = "\u001b[1A\u001b[2K\u0007\u009b\u202e" + "x".repeat(2000);
  const result = repair(source, talk, {
    show: { ...evidence, start: 1, end: 95, reason: text },
    coldOpen: [],
    cuts: [],
    segments: [{ ...evidence, title: text, reason: text, at: 15 }],
  });
  const segment = result.decisions.find((d) => d.kind === "segment")!;
  for (const field of [segment.title, segment.reason, result.decisions[0]!.reason]) {
    expect(field).toMatch(/^x+…$/u);
    expect(field.length).toBeLessThanOrEqual(512);
  }
});

it("accepts the compact duration at the exclusive end of the last frame", () => {
  const short = recording(2403);
  const show = { ...evidence, start: 5, end: seconds(short.frames) };
  const result = repair(short, conversation(short), { show, coldOpen: [], cuts: [], segments: [] });
  expect(result.dropped).toEqual([]);
  expect(result.decisions).toMatchObject([{ range: range(120, 2403) }]);
});

it("does not accept touching cuts that together remove the entire show", () => {
  const show = { ...evidence, start: 10, end: 100 };
  const cut = { ...show, certainty: "certain" } as const;
  const result = repair(source, talk, {
    show,
    coldOpen: [],
    cuts: [
      { ...cut, end: 40 },
      { ...cut, start: 40 },
    ],
    segments: [],
  });
  expect(result.dropped).toHaveLength(1);
  expect(result.decisions.filter((d) => d.kind === "cut")).toHaveLength(1);
});

it("prioritises certain cuts, keeps touching joins, and logs each rejected item", () => {
  const first = { ...evidence, start: 20, end: 25, certainty: "certain" } as const;
  const result = repair(source, talk, {
    show: { ...evidence, start: 10, end: 100 },
    coldOpen: [{ ...evidence, start: 10, end: 11 }],
    cuts: [{ ...first, start: 19, certainty: "judgment" }, first, { ...first, start: 25, end: 26 }],
    segments: [20, 26, 26].map((at) => ({ ...evidence, at, title: "New\ntopic" })),
  });
  expect(result.dropped).toHaveLength(4);
  expect(result.decisions.filter((d) => d.kind === "cut")).toMatchObject([
    {
      range: range(480, 600),
      cover: { before: { host: "ian", frames: 100 }, after: { host: "josh", frames: 100 } },
    },
    { range: range(600, 624) },
  ]);
  expect(result.decisions.filter((d) => d.kind === "segment")).toMatchObject([
    { at: 624, title: "New topic", slot: { musicHeadFrames: 149, video: null, voiceOver: null } },
  ]);
});

it("repairs an empty show explicitly and rejects missing evidence, empty reasons and empty titles", () => {
  const show = { ...evidence, start: 4, end: 4 };
  const item = { ...evidence, at: 10, title: "New" };
  const result = repair(source, talk, {
    show,
    coldOpen: [],
    cuts: [],
    segments: [
      { ...item, turns: [] },
      { ...item, turns: [2] },
      { ...item, reason: " " },
      { ...item, title: "" },
    ],
  });
  expect(result.decisions).toMatchObject([{ kind: "show", range: range(0, source.frames) }]);
  expect(result.dropped).toHaveLength(5);
});
