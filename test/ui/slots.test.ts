// Goal: what a click in a slot's inspector asks for is what was on the screen
// when it was made, and more stills can be asked for at any time. Generate
// sends the number that was in the box at the click and leaves the owner's
// chosen number alone; a click on a candidate picks its own set's picture.
// Method: the slot panel itself over a stand-in page whose every element
// takes what is written to it, a stand-in list of sets, and jobs that keep
// what they were asked to start.
import { afterEach, expect, it, vi } from "vitest";
import { defaultCutAudio, emptySlot } from "../../src/core/index.ts";
import type { Decision, SegmentDecision } from "../../src/core/types.ts";
import { VARIETY_OFF, VARIETY_RANDOM } from "../../src/core/variety.ts";
import type { Model, StillsSet } from "../../src/ui/api.ts";
import type { Jobs } from "../../src/ui/jobs.ts";
import { slots } from "../../src/ui/slots.ts";
import { COUNT_HELP, type StillSets } from "../../src/ui/stills.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { VideoLists, Videos } from "../../src/ui/videos.ts";
import { StandInNode } from "./nodes.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const segment: SegmentDecision = {
  id: "segment-10",
  kind: "segment",
  origin: "user",
  reason: "",
  stop: 10,
  at: 10,
  audio: defaultCutAudio(),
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
  const elements = new Map<string, StandInNode>();
  vi.stubGlobal("document", {
    activeElement: null,
    createElement: () => new StandInNode(),
    querySelectorAll: () => [],
    querySelector(selector: string) {
      if (!elements.has(selector)) elements.set(selector, new StandInNode());
      return elements.get(selector);
    },
  });
  const answers: Record<string, unknown> = { "/api/models": [model], "/api/setups": {} };
  vi.stubGlobal("fetch", async (url: string) => {
    expect(answers).toHaveProperty([url]);
    return { ok: true, json: async () => answers[url] };
  });
  const starts: { kind: string; url: string; body: unknown }[] = [];
  const notes: string[] = [];
  const shown = { sets: [] as StillsSet[], reads: 0, made: { videos: [], bakeoffs: [] } as Videos };
  let selected = segment;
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
    variety: VARIETY_RANDOM,
    stale: undefined,
    get all() {
      return shown.sets;
    },
    of: () => shown.sets.filter(({ for: place }) => "slot" in place && place.slot === segment.id),
    take: () => true,
    refresh: async () => void (shown.reads += 1),
  } as unknown as StillSets;
  const state = () => ({ revision: 1, undo: {}, decisions: [show, selected] }) as unknown as State;
  const videos = {
    what: "Videos",
    stale: undefined,
    of: () => shown.made,
    refresh: async () => void (shown.reads += 1),
  } as unknown as VideoLists;
  const slot = slots(jobs, {
    state,
    selected: () => selected,
    // As the server does: what is saved is the decision from then on.
    async put(d) {
      selected = d as SegmentDecision;
      return d;
    },
    apply() {},
    notify: (note) => notes.push(note),
    stills,
    videos,
  });
  // The models are in: a video can be asked for once a still is picked.
  await vi.waitFor(() =>
    expect(String(elements.get('[data-slot="models"]')?.innerHTML)).toContain("Kling"),
  );
  const click = async (dataset: Record<string, string>, count?: number) => {
    slot.action({ dataset } as unknown as HTMLButtonElement, selected, count);
    await new Promise((done) => setTimeout(done, 0));
  };
  const button = elements.get('[data-slot="stills"]') as unknown as HTMLButtonElement;
  const text = (selector: string) => elements.get(selector)!;
  return { click, starts, notes, shown, stills, button, text, slotNow: () => selected.slot };
}

it("asks for the number of stills that was in the box at the click, and leaves the chosen number as it is", async () => {
  const { click, starts, notes, shown, stills } = await panel(1);
  await click({ slot: "stills" }, 6);
  expect(starts).toEqual([
    {
      kind: "stills",
      url: "/api/slots/segment-10/stills",
      body: { prompt: "A hand lifts a robot.", count: 6, variety: VARIETY_RANDOM },
    },
  ]);
  // The set is in the log: the page reads it from there.
  expect(shown.reads).toBe(1);
  expect(stills.count).toBe(1);
  expect(notes).toEqual([]);
});

it("asks for one still of the prompt as written, whatever the count and the variety are", async () => {
  const { click, starts } = await panel(4);
  await click({ slot: "plain" }, 4);
  expect(starts.map(({ body }) => body)).toEqual([
    { prompt: "A hand lifts a robot.", count: 1, variety: VARIETY_OFF },
  ]);
});

it.each([undefined, 0, 7, 2.5, Number.NaN])(
  "asks for no stills when the box held %s, and says what it can hold",
  async (count) => {
    const { click, starts, notes } = await panel(3);
    await click({ slot: "stills" }, count);
    expect([starts, notes]).toEqual([[], [COUNT_HELP]]);
  },
);

it("asks for another set while one is being made", async () => {
  const { click, starts, shown, button } = await panel(2);
  shown.sets = [{ ...setOf("stills-1", "x"), state: "running", candidates: [null, null] }];
  await click({ slot: "stills" }, 2);
  await click({ slot: "stills" }, 3);
  expect(starts.map(({ body }) => body)).toMatchObject([{ count: 2 }, { count: 3 }]);
  expect(button.disabled).toBe(false);
  expect(button.textContent).toBe("Generate 2 stills");
});

it("saves a pick, a length and a model in the slot, so that a page loaded again has them", async () => {
  const { click, starts, notes, shown, slotNow } = await panel(3);
  shown.sets = [setOf("stills-2", "newer_1"), setOf("stills-1", "older_1")];
  await click({ candidate: "0", job: "stills-9" });
  expect(notes).toEqual(["That picture is no longer there."]);
  await click({ slot: "video" });
  expect(notes.at(-1)).toBe("A still, model and current price are required.");

  await click({ candidate: "0", job: "stills-1" });
  expect(slotNow().still).toBe("/state/generated/older_1.png");
  await click({ seconds: "12" });
  expect(slotNow()).toMatchObject({ seconds: 12, still: "/state/generated/older_1.png" });
  await click({ slot: "video" });
  // The one model there is makes no 12 s video.
  expect(notes.at(-1)).toBe("A still, model and current price are required.");
  await click({ seconds: "8" });

  shown.sets = [setOf("stills-3", "newest_1"), ...shown.sets];
  await click({ slot: "video" });
  expect(starts).toEqual([
    {
      kind: "video",
      url: "/api/slots/segment-10/video",
      body: {
        prompt: "It rises.",
        still: "/state/generated/older_1.png",
        seconds: 8,
        model: "kling",
      },
    },
  ]);
});

it("starts a video from a still of any place, and says which it is", async () => {
  const { click, shown, starts, text, slotNow } = await panel(3);
  const cover: StillsSet = { ...setOf("stills-1", "cover_1"), for: { art: "cover" } };
  const gone: StillsSet = { ...setOf("stills-2", "gone_1"), for: { slot: "segment-99" } };
  shown.sets = [
    gone,
    { ...cover, candidates: [{ refused: "No." }, picture("cover_2")] },
    { ...setOf("stills-3", "x"), for: { art: "thumbnail" }, candidates: [{ failed: "No." }] },
  ];
  await click({ candidate: "1", job: "stills-1" });
  expect(slotNow().still).toBe("/state/generated/cover_2.png");
  // Two pictures: what was refused or failed is none.
  expect(text(".slot .elsewhere summary").textContent).toBe(
    "Stills from elsewhere in this episode · 2",
  );
  expect(text(".slot .seed").innerHTML).toContain("It was made for: Cover. It is square");
  await click({ slot: "video" });
  expect(starts[0]?.body).toMatchObject({ still: "/state/generated/cover_2.png" });
  await click({ candidate: "0", job: "stills-2" });
  expect(text(".slot .seed").innerHTML).toContain("A segment that was removed");
});

it("keeps both of two choices that are made before the first is saved", async () => {
  const { click, shown, slotNow } = await panel(3);
  shown.sets = [setOf("stills-1", "a_1")];
  await Promise.all([click({ candidate: "0", job: "stills-1" }), click({ seconds: "8" })]);
  await vi.waitFor(() =>
    expect(slotNow()).toMatchObject({ still: "/state/generated/a_1.png", seconds: 8 }),
  );
});

it("says from the server's list what is being made, and how the last video ended", async () => {
  const { click, shown, text } = await panel(3);
  shown.sets = [setOf("stills-1", "older_1")];
  await click({ candidate: "0", job: "stills-1" });
  const button = text('[data-slot="video"]') as unknown as HTMLButtonElement;
  expect([button.disabled, button.textContent]).toEqual([
    false,
    "Generate video · 100 credits · $0.47",
  ]);
  const asked = {
    job: "video-1",
    slot: "segment-10",
    model: "kling",
    seconds: 8,
    still: "a",
    prompt: "p",
    time: "2026-12-16T12:00:00.000Z",
  } as const;
  const show = async (...videos: Videos["videos"]) => {
    shown.made = { videos, bakeoffs: [] };
    await click({ candidate: "0", job: "stills-1" });
    return text("#outcome").innerHTML;
  };
  expect(await show({ ...asked, state: "running", outcome: null })).not.toContain("alert");
  expect(text("#videos").innerHTML).toContain("making…");
  // Another can be asked for meanwhile: it is one more to pick from.
  expect([button.disabled, button.textContent]).toEqual([
    false,
    "Generate another · 100 credits · $0.47",
  ]);
  const refused = { ...asked, state: "done", outcome: { refused: "<No>" } } as const;
  expect(await show(refused)).toContain("Refused: &lt;No&gt;");
  expect(button.disabled).toBe(false);
  // Only the last one counts, and one that is in the slot says nothing more.
  const placed = { ...asked, state: "done", outcome: { file: "/v.mp4", credits: 1 } } as const;
  expect(await show(placed, refused)).not.toContain("Refused");
});

it("shows a wheel on Enhance for as long as it works, and then the plain button again", async () => {
  const { click, text } = await panel(3);
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((done) => (answer = done)));
  await click({ slot: "stillPrompt" });
  const button = text('[data-slot="stillPrompt"]') as unknown as HTMLButtonElement;
  expect(button).toMatchObject({ ariaBusy: "true", disabled: true });
  expect(button.innerHTML).toMatch(/class="wheel".*Enhancing…/);
  answer(Response.json({ text: "A hand lifts a robot, slowly." }));
  await vi.waitFor(() => expect(button).toMatchObject({ ariaBusy: "false", disabled: false }));
  expect(button.innerHTML).not.toContain("wheel");
});
