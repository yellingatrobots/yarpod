// Goal: retain the recording moment, and refresh only the media an edit changes.
// Method: round-trip generated frames and compare chunk keys around hand-built joins.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { CHUNK_FRAMES } from "../../src/core/rules.ts";
import { contains, range } from "../../src/core/time.ts";
import type { Shot, Timeline, Turn } from "../../src/core/types.ts";
import {
  chunkKey,
  coverFor,
  outAtOrAfter,
  reposition,
  sourceAt,
  type State,
} from "../../src/ui/timeline.ts";

const episode = {
  number: 29,
  frames: 500,
  parts: ["a", "b"].map((id, i) => ({
    id,
    offset: i * 250,
    frames: 250,
    claps: [],
    shares: [],
    bleeps: [],
  })),
};
function hosts(start: number, end: number, local: number, part = "b"): Shot {
  return {
    out: range(start, end),
    source: { kind: "hosts", part, start: local, layout: { kind: "twoUp" } },
    decision: null,
  };
}
function state(...shots: Shot[]): State {
  return {
    revision: 0,
    undo: {},
    decisions: [],
    episode,
    timeline: { frames: shots.at(-1)!.out.end, shots, sounds: [], markers: [] },
  };
}
const original = state(hosts(0, 20, 230, "a"), hosts(20, 170, 0));
const edited = state(hosts(0, 20, 230, "a"), hosts(20, 50, 0), hosts(50, 150, 50));
test.prop([fc.integer({ min: 0, max: 149 })])(
  "every played frame survives a trip through the part clock",
  (out) => {
    const source = sourceAt(edited, out)!;
    expect(outAtOrAfter(edited, source)).toBe(out);
    expect(source).toBe(out + 230 + (out >= 50 ? 20 : 0));
  },
);
test.prop([fc.integer({ min: 0, max: 169 })])(
  "cut frames collapse to the join, others retain their source",
  (out) => {
    const next = reposition(original, edited, out);
    expect(sourceAt(edited, next)).toBe(out >= 50 && out < 70 ? 300 : sourceAt(original, out));
  },
);
test.prop([fc.integer({ min: 1, max: 198 })])(
  "a single-frame picture change affects only the video chunk containing that frame",
  (out) => {
    const single: Shot = {
      out: range(out, out + 1),
      source: { kind: "hosts", part: "b", start: out, layout: { kind: "single", host: "ian" } },
      decision: "override",
    };
    const before = state(hosts(0, 200, 0)).timeline;
    const after = state(hosts(0, out, 0), single, hosts(out + 1, 200, out + 1)).timeline;
    for (let n = 0; n * CHUNK_FRAMES < before.frames; n++) {
      const affected = contains(range(n * CHUNK_FRAMES, (n + 1) * CHUNK_FRAMES), out);
      expect(chunkKey(before, "video", n) !== chunkKey(after, "video", n)).toBe(affected);
      expect(chunkKey(before, "audio", n)).toBe(chunkKey(after, "audio", n));
    }
  },
);
it("locates the closest later moment even if the cold open was recorded after the show", () => {
  const cold = state(hosts(0, 10, 150), hosts(10, 110, 20, "a"));
  expect(outAtOrAfter(cold, 10)).toBe(10);
  expect(outAtOrAfter(cold, 130)).toBe(0);
  expect(outAtOrAfter(cold, 401)).toBe(1);
});
it("tracks inserts by decision rather than interpreting their frames as source", () => {
  const black: Shot = { out: range(20, 40), source: { kind: "black" }, decision: "bump" };
  const before = state(hosts(0, 20, 0), black, hosts(40, 100, 20));
  const after = state(hosts(0, 15, 0), { ...black, out: range(15, 35) }, hosts(35, 95, 20));
  expect(sourceAt(before, 23)).toBeNull();
  expect(reposition(before, after, 23)).toBe(18);
  expect(reposition(before, state(hosts(0, 80, 0)), 23)).toBe(20);
});
it("ignores shot bounds outside the chunk, marker changes and decision ids", () => {
  const first = original.timeline;
  expect(chunkKey(first, "video", 0)).toEqual(chunkKey(edited.timeline, "video", 0));
  expect(chunkKey(first, "video", 1)).not.toEqual(chunkKey(edited.timeline, "video", 1));
  const labels = {
    ...first,
    shots: first.shots.map((s) => ({ ...s, decision: "p" })),
    markers: [{ kind: "cut" as const, decision: "x", out: 15 }],
  };
  expect(chunkKey(first, "video", 1)).toEqual(chunkKey(labels, "video", 1));
});
it("changes audio independently for a gain change, including the short last chunk", () => {
  const mix = (gainDb: number): Timeline => ({
    ...original.timeline,
    sounds: [
      {
        out: range(144, 170),
        source: { kind: "host", host: "ian", part: "b", start: 124 },
        gainDb,
        role: "host",
        decision: null,
      },
    ],
  });
  expect(chunkKey(mix(0), "audio", 2)).toEqual(chunkKey(mix(-10), "audio", 2));
  expect(chunkKey(mix(0), "audio", 3)).not.toEqual(chunkKey(mix(-10), "audio", 3));
  expect(chunkKey(mix(0), "video", 3)).toEqual(chunkKey(mix(-10), "video", 3));
  expect(chunkKey(original.timeline, "audio", 3)).not.toEqual(
    chunkKey(edited.timeline, "audio", 3),
  );
});
it("counts only word starts in the preceding 100 frames and uses Josh on silence", () => {
  const turn = (host: Turn["host"], ...starts: number[]): Turn => ({
    host,
    range: range(0, 300),
    words: starts.map((n) => ({ text: "a", range: range(n, n + 2) })),
  });
  const turns = [turn("josh", 10, 99, 199, 200), turn("ian", 100, 150)];
  expect(coverFor(turns, 200)).toEqual({
    before: { host: "ian", frames: 100 },
    after: { host: "josh", frames: 100 },
  });
  expect(coverFor(turns, 0).before.host).toBe("josh");
});
