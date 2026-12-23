// Goal: what a click in a slot's inspector asks for is what was on the screen
// when it was made. Generate sends the number that was in the box at the
// click and leaves the owner's chosen number alone; a click on a candidate
// whose set was replaced picks nothing.
// Method: the slot panel itself over a stand-in page whose every element
// takes what is written to it, a stand-in list of sets, and jobs that keep
// what they were asked to start.
import { afterEach, expect, it, vi } from "vitest";
import { emptySlot } from "../../src/core/index.ts";
import type { Decision, SegmentDecision } from "../../src/core/types.ts";
import type { Model, StillsSet } from "../../src/ui/api.ts";
import type { Jobs } from "../../src/ui/jobs.ts";
import { slots } from "../../src/ui/slots.ts";
import { COUNT_HELP, type StillSets } from "../../src/ui/stills.ts";
import type { State } from "../../src/ui/timeline.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const segment: SegmentDecision = {
  id: "segment-10",
  kind: "segment",
  origin: "user",
  reason: "",
  at: 10,
  title: "The Tax Audit",
  slot: { ...emptySlot(), stillPrompt: "A hand lifts a robot.", motionPrompt: "It rises." },
};
const show: Decision = {
  id: "show",
  kind: "show",
  origin: "user",
  reason: "",
  range: { start: 0, end: 100 },
};
const model: Model = {
  id: "kling",
  name: "Kling",
  provider: "Kuaishou",
  gate: "none",
  gateNote: "",
  credits8: 100,
  credits12: null,
  output: "720p, silent",
};
const picture = (name: string) => ({ file: `/state/generated/${name}.png`, reply: "" });
const setOf = (job: string, file: string): StillsSet => ({
  for: { slot: segment.id },
  job,
  state: "done",
  prompt: segment.slot.stillPrompt,
  time: "2026-12-16T12:00:00.000Z",
  candidates: [picture(file)],
});

async function panel(chosen: number) {
  const element = (): Record<string, unknown> => ({
    innerHTML: "",
    textContent: "",
    children: [],
    dataset: {},
    querySelector: () => null,
    querySelectorAll: () => [],
    setAttribute() {},
    removeAttribute() {},
  });
  const elements = new Map<string, Record<string, unknown>>();
  vi.stubGlobal("document", {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector(selector: string) {
      if (!elements.has(selector)) elements.set(selector, element());
      return elements.get(selector);
    },
  });
  vi.stubGlobal("fetch", async (url: string) => {
    expect(url).toBe("/api/models");
    return { ok: true, json: async () => [model] };
  });
  const starts: { kind: string; url: string; body: unknown }[] = [];
  const expected: unknown[][] = [];
  const notes: string[] = [];
  const shown: { set: StillsSet | undefined } = { set: undefined };
  const jobs = {
    ledger: { creditsPerUsd: 211, ceilingCredits: 6330, reservedCredits: 0 },
    async start(kind: string, url: string, body: unknown) {
      starts.push({ kind, url, body });
      return `${kind}-9`;
    },
  } as unknown as Jobs;
  // Only what the panel may use. It has no way here to change the chosen number.
  const stills = {
    count: chosen,
    stale: undefined,
    of: () => shown.set,
    making: () => false,
    take: () => true,
    refresh: async () => {},
    expect: (...taken: unknown[]) => expected.push(taken),
  } as unknown as StillSets;
  const state = { revision: 1, decisions: [show, segment] } as unknown as State;
  const slot = slots(jobs, {
    state: () => state,
    selected: () => segment,
    put: async (d) => d,
    history: new Map(),
    notify: (note) => notes.push(note),
    stills,
  });
  // The models are in: a video can be asked for once a still is picked.
  await vi.waitFor(() =>
    expect(String(elements.get('[data-slot="models"]')?.innerHTML)).toContain("Kling"),
  );
  const click = async (dataset: Record<string, string>, count?: number) => {
    slot.action({ dataset } as unknown as HTMLButtonElement, segment, count);
    await new Promise((done) => setTimeout(done, 0));
  };
  return { click, starts, expected, notes, shown, stills };
}

it("asks for the number of stills that was in the box at the click, and leaves the chosen number as it is", async () => {
  const { click, starts, expected, notes, stills } = await panel(1);
  await click({ slot: "stills" }, 6);
  expect(starts).toEqual([
    {
      kind: "stills",
      url: "/api/slots/segment-10/stills",
      body: { prompt: "A hand lifts a robot.", count: 6 },
    },
  ]);
  // The set is shown at once with six places, under the job the server named.
  expect(expected).toEqual([[{ slot: "segment-10" }, "stills-9", "A hand lifts a robot.", 6]]);
  expect(stills.count).toBe(1);
  expect(notes).toEqual([]);
});

it.each([undefined, 0, 7, 2.5, Number.NaN])(
  "asks for no stills when the box held %s, and says what it can hold",
  async (count) => {
    const { click, starts, expected, notes } = await panel(3);
    await click({ slot: "stills" }, count);
    expect([starts, expected, notes]).toEqual([[], [], [COUNT_HELP]]);
  },
);

it("picks nothing with a click on a candidate of a set that was replaced, and the picture of the one shown otherwise", async () => {
  const { click, starts, notes, shown } = await panel(3);
  shown.set = setOf("stills-2", "newer_1");
  // The button was drawn for stills-1, which had another picture in this place.
  await click({ candidate: "0", job: "stills-1" });
  expect(notes).toEqual(["These stills changed. Pick again."]);
  await click({ slot: "video" });
  expect(notes.at(-1)).toBe("A still, model and current price are required.");
  expect(starts).toEqual([]);

  await click({ candidate: "0", job: "stills-2" });
  await click({ slot: "video" });
  expect(starts).toEqual([
    {
      kind: "video",
      url: "/api/slots/segment-10/video",
      body: {
        prompt: "It rises.",
        still: "/state/generated/newer_1.png",
        seconds: 8,
        model: "kling",
      },
    },
  ]);

  // A newer set takes the place of the one picked from: the pick does not carry over.
  shown.set = setOf("stills-3", "newest_1");
  await click({ slot: "video" });
  expect(notes.at(-1)).toBe("A still, model and current price are required.");
  expect(starts).toHaveLength(1);
});
