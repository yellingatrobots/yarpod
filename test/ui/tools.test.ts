// Exercise the browser's timing, comparison and job logic without model calls or media writes.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { emptySlot } from "../../src/core/index.ts";
import { range } from "../../src/core/time.ts";
import type { CutDecision, SegmentDecision } from "../../src/core/types.ts";
import type { Job, Model } from "../../src/ui/api.ts";
import { bleepMarker, tones } from "../../src/ui/bleeps.ts";
import { afterCost, credited, dollars, jobBook } from "../../src/ui/jobs.ts";
import { price } from "../../src/ui/models.ts";
import { changes, runningTime } from "../../src/ui/proposals.ts";
import type { State } from "../../src/ui/timeline.ts";

const base = { origin: "proposer", reason: "" } as const;
function segment(at: number, title: string): SegmentDecision {
  const [id, slot, audio] = [`segment-${at}`, emptySlot(), defaultCutAudio()];
  return { ...base, kind: "segment", id, stop: at, at, title, slot, audio };
}
function cut(start: number, end: number): CutDecision {
  return {
    ...base,
    kind: "cut",
    id: `cut-${start}`,
    range: range(start, end),
    cover: null,
    certainty: "certain",
    audio: defaultCutAudio(),
  };
}

test.prop([fc.uniqueArray(fc.integer({ min: 0, max: 9999 }), { minLength: 1, maxLength: 30 })])(
  "reordering is not a move, but moving each unique segment across reruns is",
  (times) => {
    const before = times.map((at) => segment(at, String(at)));
    expect(changes(before, before.toReversed())).toEqual({
      added: [],
      removed: [],
      moved: [],
      updated: [],
    });
    const after = times.map((at) => segment(at + 10000, String(at)));
    expect(changes(before, after.toReversed())).toEqual({
      added: [],
      removed: [],
      updated: [],
      moved: before.map((d, i) => ({ before: d, after: after[i] })),
    });
  },
);
it("prefers ids, pairs a retimed cut once, and does not invent moves when a cut splits", () => {
  const old = segment(101, "Heading");
  const moved = { ...old, at: 109, title: "Retitled" };
  expect(
    changes([old, cut(1, 9), cut(20, 50)], [moved, cut(3, 10), cut(21, 25), cut(31, 40)]),
  ).toEqual({
    added: [cut(21, 25), cut(31, 40)],
    removed: [cut(20, 50)],
    updated: [],
    moved: [
      { before: old, after: moved },
      { before: cut(1, 9), after: cut(3, 10) },
    ],
  });
});

const running: Job = { type: "job", job: "stills-1", kind: "stills", state: "running" };
const done: Job = {
  type: "job",
  job: "stills-1",
  kind: "stills",
  state: "done",
  result: { candidates: [{ refused: "no" }] },
};
test.prop([fc.shuffledSubarray(["subscribe", "done", "replay", "snapshot"], { minLength: 4 })])(
  "any ordering of POST, completion, reconnect and a stale snapshot delivers the result once",
  (events) => {
    const book = jobBook();
    const delivered: Job[] = [];
    for (const event of events) {
      if (event === "subscribe") book.subscribe(running.job, (value) => delivered.push(value));
      else if (event === "snapshot") book.receive(running, true);
      else book.receive(done);
    }
    expect(delivered).toEqual([done]);
    expect(book.latest.get(running.job)).toEqual(done);
  },
);
it("preserves live progress over snapshots, and lets a job that failed be gone on with", () => {
  const book = jobBook();
  const event: Job = { ...running, job: "render-1", kind: "render", progress: 0.7 };
  expect(book.receive(event)).toBe(true);
  expect(book.receive({ ...event, progress: 0.2 }, true)).toBe(false);
  expect(book.latest.get(event.job)).toEqual(event);
  const failed: Job = { ...event, state: "failed", message: "No route" };
  expect(book.receive(failed)).toBe(true);
  expect(book.receive(failed)).toBe(false);
  // A list can be older than that. The stream says how it is: the next start goes on with it.
  expect(book.receive(event, true)).toBe(false);
  expect(book.receive(event)).toBe(true);
  const ended: Job = {
    ...running,
    job: "render-1",
    kind: "render",
    state: "done",
    result: { revision: 1, mov: "a" },
  };
  expect(book.receive(ended)).toBe(true);
  // What is done stays done.
  expect([book.receive(event), book.receive(failed)]).toEqual([false, false]);
});
it("says what a video costs in credits, and what it leaves", () => {
  expect(credited(592.02)).toBe("593 credits");
  expect(afterCost(592.02, 2190.09)).toEqual({
    words: "2,190 credits left in Comfy · about 1,598 after this",
    isShort: false,
  });
  // $1.60 is exactly what a video of 337.60 takes, whatever either is rounded to on the screen.
  expect(afterCost(337.6, 160 * 2.11)).toEqual({
    words: "337 credits left in Comfy · about 0 after this",
    isShort: false,
  });
  expect(afterCost(592.02, 592)).toEqual({
    words: "Not enough credits: this takes about 593, and 592 are left in Comfy.",
    isShort: true,
  });
  expect(afterCost(null, 2190)?.words).toBe("2,190 credits left in Comfy");
  // Not known is not nothing.
  expect(afterCost(592.02, undefined)).toBeNull();
});
it("uses the ledger exchange rate and never prices an unsupported duration", () => {
  const model: Model = {
    id: "v",
    name: "Video",
    provider: "P",
    gate: "unknown",
    gateNote: "Unclear",
    output: "720p",
    credits8: 560.8,
    credits12: null,
  };
  expect(
    dollars(price(model, 8)!, { creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 }),
  ).toBe("$2.66");
  expect(price(model, 12)).toBeNull();
});

const state: State = {
  revision: 1,
  undo: {},
  episode: {
    number: 29,
    frames: 480,
    parts: ["a", "b"].map((id, i) => ({
      id,
      offset: i * 240,
      frames: 240,
      shares: [],
      claps: [],
      bleeps: [],
    })),
  },
  decisions: [
    { ...base, kind: "show", id: "show", range: range(0, 480) },
    segment(80, "A"),
    segment(220, "B"),
  ],
  timeline: {
    frames: 168,
    sounds: [],
    markers: [],
    shots: [
      { out: range(0, 48), source: { kind: "black" }, decision: null },
      {
        out: range(48, 168),
        source: { kind: "hosts", start: 72, part: "b", layout: { kind: "twoUp" } },
        decision: null,
      },
    ],
  },
};
it("counts a carried bumper once and leaves the fixed closing length alone", () => {
  const video = {
    path: "slot.mp4",
    frames: 192,
    width: 1280,
    height: 720,
    hasAudio: false,
    hasVideo: true,
  };
  const slot = { ...emptySlot(), video };
  const current = [
    { ...segment(80, "A"), slot },
    { ...base, kind: "closing", id: "end", slot } as const,
  ];
  const proposal = { n: 2, note: "", timeline: state.timeline, decisions: state.decisions };
  expect(changes(current, [segment(80, "A")])).toEqual({
    added: [],
    removed: [],
    moved: [],
    updated: [],
  });
  expect(changes(current, [segment(80, "Renamed")]).updated).toHaveLength(1);
  expect(runningTime(current, proposal).frames).toBe(168 + 192);
  expect(runningTime(current, { ...proposal, decisions: current }).frames).toBe(168);
});
it("bleeps come from the state, clip to audible material, and remain in the script across cuts", () => {
  const bleeps = [
    { host: "ian", range: range(264, 312), term: "removed" },
    { host: "ian", range: range(336, 360), term: "kept" },
    { host: "josh", range: range(300, 318), term: "<tone>" },
  ] as const;
  const marks = tones({
    ...state,
    episode: {
      ...state.episode,
      parts: state.episode.parts.map((part) => ({
        ...part,
        bleeps: part.id === "b" ? [...bleeps] : [],
      })),
    },
  });
  expect(marks.map((t) => t.term)).toEqual(["removed", "<tone>", "kept"]);
  expect(marks.map((t) => t.out)).toEqual([null, range(48, 54), range(72, 96)]);
  expect(marks[1]!.source).toEqual(range(300, 318));
  expect(bleepMarker(marks[0]!, 0)).toContain("disabled");
  expect(bleepMarker(marks[0]!, 0, 168)).toBe("");
  expect(bleepMarker(marks[1]!, 1, 168)).toContain("&lt;tone&gt;");
});
