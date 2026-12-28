// Goal: the owner chooses how many stills, sees each agent from the moment
// the set is asked for, and a picture already on the screen is not loaded
// again when another agent ends or a still is picked.
// Method: the markup and the words the page builds, read as text; the tiles
// on a stand-in gallery that counts what was replaced. No browser.
import { fc, test } from "@fast-check/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { STILLS_COUNT_MAX } from "../../src/core/rules.ts";
import { VARIETY_OFF, VARIETY_RANDOM } from "../../src/core/variety.ts";
import type { Candidate, StillsSet } from "../../src/ui/api.ts";
import { stillTiles } from "../../src/ui/slots.ts";
import { StandInNode } from "./nodes.ts";
import {
  arrowTo,
  galleryDrawer,
  pickedFile,
  planOf,
  stillSets,
  stillsBusy,
  stillsStatus,
  tileDrawer,
  validCount,
} from "../../src/ui/stills.ts";
import { elapsed, POLL_TICKS, READ_AGAIN_MS, READS_MAX, staleNotice } from "../../src/ui/reader.ts";

const at = "2026-12-16T12:00:00.000Z";
const now = Date.parse(at) + 92_000;
const picture: Candidate = { file: "/state/generated/stills-a/hand_1.png", reply: 'A "hand".' };
function setOf(candidates: StillsSet["candidates"], state: StillsSet["state"]): StillsSet {
  return {
    for: { slot: "seg-1" },
    job: "stills-1",
    state,
    prompt: "A hand.",
    time: at,
    candidates,
  };
}

test.prop([fc.oneof(fc.integer({ min: -3, max: 12 }), fc.double(), fc.string())])(
  "takes only a whole number of stills from 1 to the most there can be",
  (value) => {
    const whole = typeof value === "number" && Number.isInteger(value);
    expect(validCount(value)).toBe(whole && value >= 1 && value <= STILLS_COUNT_MAX);
  },
);

it("counts the time since the set was asked for, and never below zero", () => {
  expect(elapsed(at, now)).toBe("1:32");
  expect(elapsed(at, Date.parse(at) + 600_000)).toBe("10:00");
  expect(elapsed(at, Date.parse(at) - 5000)).toBe("0:00");
});

it("says what the agents are doing while a set is made, and how it ended", () => {
  const clock = `<time data-since="${at}">1:32</time>`;
  expect(stillsStatus(setOf([null, null], "waiting"), now)).toBe(
    `2 agents waiting for a turn · ${clock}`,
  );
  expect(stillsStatus(setOf([null, picture, null, { refused: "No." }], "running"), now)).toBe(
    `2 of 4 agents working · 2 finished · ${clock}`,
  );
  expect(stillsStatus(setOf([null], "running"), now)).toBe(
    `1 of 1 agent working · 0 finished · ${clock}`,
  );
  // Ended: when it was asked for, in the reader's own clock, and what came of it.
  const ended = (set: StillsSet) => stillsStatus(set, now).replace(/^[^·]*\d[^·]* · /, "");
  expect(ended(setOf([picture, picture], "done"))).toBe("2 of 2 made");
  expect(ended(setOf([picture, { failed: "x" }, { refused: "No." }], "done"))).toBe("1 of 3 made");
  expect(ended({ ...setOf([null], "failed"), error: "codex <is> not here" })).toBe(
    "0 of 1 made · Failed: codex &lt;is&gt; not here",
  );
  expect(ended(setOf([picture, null], "interrupted"))).toBe("1 of 2 made · Interrupted");
  const states = ["waiting", "running", "done", "failed", "interrupted"] as const;
  expect(states.map((state) => stillsBusy(setOf([], state)))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

it("has one tile for each alternate of a slot's set: a picture to pick, the reason, or the agent", () => {
  const tiles = stillTiles(
    setOf([picture, null, { refused: "<No>" }, { failed: "broke" }], "running"),
  );
  expect(tiles).toHaveLength(4);
  expect(tiles[0]).toMatch(
    /<button data-candidate="0" data-job="stills-1" aria-pressed="false" title="A &quot;hand&quot;\."><b>Pick 1<\/b>/,
  );
  expect(tiles[0]).toContain("<button data-alter ");
  for (const other of tiles.slice(1)) expect(other).not.toContain("data-alter");
  // The picture is a button of its own: it shows the still large, and picks nothing.
  expect(tiles[0]).toMatch(/<button data-large [^>]*>\s*<img [^>]*><\/button>/);
  expect(tiles[0]).toContain(encodeURIComponent("/state/generated/stills-a/hand_1.png"));
  expect(tiles[1]).toBe('<span class="agent running"><b>Agent 2</b>working…</span>');
  expect(tiles[2]).toBe("<span>Refused: &lt;No&gt;</span>");
  expect(tiles[3]).toBe("<span>Failed: broke</span>");
  expect(stillTiles(setOf([null], "waiting"))[0]).toContain("waiting");
  expect(stillTiles(setOf([null], "failed"))[0]).toContain("did not finish");
});

/** A gallery that records what was written to it and to each of its tiles. */
function gallery() {
  const writes: string[] = [];
  const children: { outerHTML: string }[] = [];
  const tile = (index: number) => ({
    set outerHTML(html: string) {
      writes.push(`tile ${index}: ${html}`);
    },
  });
  const node = {
    children,
    set innerHTML(html: string) {
      writes.push(`all: ${html}`);
      children.length = 0;
    },
  };
  return {
    node: node as unknown as HTMLElement,
    writes,
    hold: (count: number) => {
      for (let index = children.length; index < count; index += 1)
        children.push(tile(index) as { outerHTML: string });
    },
  };
}

it("replaces only the tiles that changed, and starts over for another set", () => {
  const draw = tileDrawer();
  const { node, writes, hold } = gallery();
  draw(node, "seg-1 stills-1", ["a", "b", "c"]);
  hold(3);
  expect(writes).toEqual(["all: abc"]);
  draw(node, "seg-1 stills-1", ["a", "b", "c"]);
  expect(writes).toHaveLength(1);
  draw(node, "seg-1 stills-1", ["a", "B", "c"]);
  expect(writes.slice(1)).toEqual(["tile 1: B"]);
  draw(node, "seg-1 stills-2", ["a", "B", "c"]);
  hold(3);
  expect(writes.slice(2)).toEqual(["all: aBc"]);
  draw(node, "seg-1 stills-2", ["a", "B"]);
  expect(writes.slice(3)).toEqual(["all: aB"]);
  // Another element, such as the inspector drawn again, has nothing on it yet.
  const other = gallery();
  draw(other.node, "seg-1 stills-2", ["a", "B"]);
  expect(other.writes).toEqual(["all: aB"]);
});

// The list of sets as the page keeps it, over a stand-in browser: a storage,
// a server whose answers a test gives one at a time, and a clock that counts
// how often it was started and stopped.

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

class StandInElement {
  closest(selector: string) {
    return selector === '[data-read="Stills"]' ? this : null;
  }
}

function page() {
  const clicks: ((event: { target: unknown }) => void)[] = [];
  vi.stubGlobal("Element", StandInElement);
  vi.stubGlobal("document", {
    addEventListener: (_type: string, listener: (event: { target: unknown }) => void) =>
      clicks.push(listener),
    querySelectorAll: () => [],
  });
  const clocks = { started: 0, stopped: 0, tick: () => {} };
  vi.stubGlobal("window", {
    setInterval(tick: () => void) {
      clocks.tick = tick;
      return (clocks.started += 1);
    },
  });
  vi.stubGlobal("clearInterval", () => (clocks.stopped += 1));
  const asked: { answer(list: StillsSet[]): void; fail(problem: string): void }[] = [];
  vi.stubGlobal(
    "fetch",
    (url: string) =>
      new Promise((done, fail) => {
        expect(url).toBe("/api/stills");
        asked.push({
          answer: (list) => done({ ok: true, json: async () => list }),
          fail: (problem) => fail(new Error(problem)),
        });
      }),
  );
  const notes: string[] = [];
  const drawn = { times: 0 };
  const preference = {
    count: 3,
    variety: VARIETY_RANDOM,
    prefer(count: number) {
      preference.count = count;
    },
  };
  const sets = stillSets((note) => notes.push(note), preference);
  sets.changed(() => (drawn.times += 1));
  const clickReadAgain = () => {
    for (const click of clicks) click({ target: new StandInElement() });
  };
  return { sets, preference, clocks, asked, notes, drawn, clickReadAgain };
}
const box = (value: number, valid = true) =>
  ({ valueAsNumber: value, reportValidity: () => valid }) as HTMLInputElement;
const slot = { slot: "seg-1" };

it("takes the number of stills from its box to the owner's preferences, and nothing that is none", () => {
  const { sets, preference, drawn } = page();
  expect(sets.count).toBe(3);
  expect(sets.take(box(4))).toBe(true);
  expect([sets.count, preference.count, drawn.times]).toEqual([4, 4, 1]);
  // What the browser calls no number, and a number outside the range, change nothing.
  expect(sets.take(box(2, false))).toBe(false);
  expect(sets.take(box(7))).toBe(false);
  expect(sets.take(box(Number.NaN))).toBe(false);
  expect([sets.count, drawn.times]).toEqual([4, 1]);
});

it("reads the list once at a time: a question during a read is answered by one more read after it", async () => {
  const { sets, asked, drawn } = page();
  const first = sets.refresh();
  const second = sets.refresh();
  const third = sets.refresh();
  // No second read beside the first, so no answer can overtake a later one.
  expect(asked).toHaveLength(1);
  asked[0]!.answer([setOf([null], "running")]);
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  expect(sets.of(slot)[0]?.state).toBe("running");
  asked[1]!.answer([setOf([picture], "done")]);
  await Promise.all([first, second, third]);
  expect(sets.of(slot)[0]?.state).toBe("done");
  // Two questions during the read were one more read, not two.
  expect([asked.length, drawn.times]).toEqual([2, 2]);
});

it("asks again a few times when the server does not answer, then says the list is stale and stops", async () => {
  vi.useFakeTimers();
  const { sets, asked, notes, clickReadAgain } = page();
  const shown = sets.refresh();
  asked[0]!.answer([setOf([null, null], "running")]);
  await shown;
  expect(sets.stale).toBe(undefined);

  const failing = sets.refresh();
  for (let read = 1; read <= READS_MAX; read += 1) {
    expect(asked).toHaveLength(read + 1);
    asked[read]!.fail("the server is gone");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  await failing;
  // No further try. The set stays shown, and the page says it may be out of date.
  await vi.advanceTimersByTimeAsync(10 * READ_AGAIN_MS);
  expect(asked).toHaveLength(READS_MAX + 1);
  expect(notes).toEqual(["Stills: the server is gone"]);
  expect(sets.of(slot)[0]?.state).toBe("running");
  expect(sets.stale).toBe("the server is gone");
  expect(staleNotice(sets)).toContain('<button data-read="Stills">Read again</button>');
  expect(staleNotice({ what: "Stills", stale: "<b>" })).toContain("&lt;b&gt;");
  expect(staleNotice({ what: "Stills", stale: undefined })).toBe("");

  clickReadAgain();
  expect(asked).toHaveLength(READS_MAX + 2);
  asked.at(-1)!.answer([setOf([picture, picture], "done")]);
  await vi.advanceTimersByTimeAsync(0);
  expect([sets.stale, sets.of(slot)[0]?.state]).toEqual([undefined, "done"]);
});

it("adds no try for a question that comes while the server does not answer: the next try answers it", async () => {
  vi.useFakeTimers();
  const { sets, asked, notes } = page();
  const first = sets.refresh();
  asked[0]!.fail("slow to fail");
  await vi.advanceTimersByTimeAsync(READ_AGAIN_MS / 2);
  // In the wait before its second try, the list is asked for again.
  const second = sets.refresh();
  await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  expect(asked).toHaveLength(2);
  asked[1]!.answer([]);
  await Promise.all([first, second]);
  await vi.advanceTimersByTimeAsync(10 * READ_AGAIN_MS);
  expect(asked).toHaveLength(2);
  expect([sets.stale, notes]).toEqual([undefined, []]);
});

it("is stale after three tries against a server that hangs, however long the clock ticks meanwhile", async () => {
  vi.useFakeTimers();
  const { sets, asked, clocks, notes } = page();
  const shown = sets.refresh();
  asked[0]!.answer([setOf([null], "running")]);
  await shown;
  // The clock asks for the list. From here every answer is a deadline passed, minutes later.
  for (let second = 0; second < POLL_TICKS; second += 1) clocks.tick();
  expect(asked).toHaveLength(2);
  for (let read = 1; read <= READS_MAX; read += 1) {
    for (let second = 0; second < 9 * POLL_TICKS; second += 1) clocks.tick();
    expect(asked).toHaveLength(read + 1);
    asked[read]!.fail("The operation timed out.");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  // The clock added nothing to the read that was out, and adds nothing to a stale list.
  for (let second = 0; second < 9 * POLL_TICKS; second += 1) clocks.tick();
  await vi.advanceTimersByTimeAsync(10 * READ_AGAIN_MS);
  expect(asked).toHaveLength(READS_MAX + 1);
  expect(notes).toEqual(["Stills: The operation timed out."]);
  expect(sets.stale).toBe("The operation timed out.");
});

it("reports a listener that cannot draw, and goes on reading: the question that waited is still answered", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const { sets, asked, notes, drawn } = page();
  let broken = true;
  sets.changed(() => {
    if (broken) throw new Error("the inspector is gone");
  });
  const first = sets.refresh();
  const second = sets.refresh();
  asked[0]!.answer([setOf([null], "running")]);
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  // The answer was shown, the other listener drew, and the failure was said, not taken for a dead server.
  expect([sets.of(slot)[0]?.state, sets.stale, drawn.times]).toEqual(["running", undefined, 1]);
  expect(notes).toEqual(["Showing stills: the inspector is gone"]);
  expect(errors).toHaveBeenCalledTimes(1);
  broken = false;
  asked[1]!.answer([setOf([picture], "done")]);
  await Promise.all([first, second]);
  expect([sets.of(slot)[0]?.state, asked.length]).toEqual(["done", 2]);
  errors.mockRestore();
});

it("starts a new read for a question that comes just as the last read ends", async () => {
  const { sets, asked } = page();
  let once = true;
  sets.changed(() => {
    if (!once) return;
    once = false;
    // After the listeners, before anything else: the read in hand is just over.
    queueMicrotask(() => void sets.refresh());
  });
  const reading = sets.refresh();
  asked[0]!.answer([setOf([null], "running")]);
  await reading;
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  asked[1]!.answer([setOf([picture], "done")]);
  await vi.waitFor(() => expect(sets.of(slot)[0]?.state).toBe("done"));
});

it("reads the list again every few seconds while a set is being made, so a missed end is still learned of", async () => {
  vi.useFakeTimers();
  const { sets, asked, clocks } = page();
  const shown = sets.refresh();
  asked[0]!.answer([setOf([null], "running")]);
  await shown;
  for (let second = 1; second < POLL_TICKS; second += 1) clocks.tick();
  expect(asked).toHaveLength(1);
  clocks.tick();
  expect(asked).toHaveLength(2);
  // No event ever came.
  asked[1]!.answer([]);
  await vi.advanceTimersByTimeAsync(0);
  expect([sets.of(slot), clocks.stopped]).toEqual([[], 1]);

  // A list that is stale is not read again by the clock: that is done by hand.
  const again = sets.refresh();
  asked[2]!.answer([setOf([null], "running")]);
  await again;
  const failing = sets.refresh();
  for (let read = 3; read < 3 + READS_MAX; read += 1) {
    asked[read]!.fail("the server is gone");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  await failing;
  expect(sets.stale).toBe("the server is gone");
  for (let second = 0; second < 3 * POLL_TICKS; second += 1) clocks.tick();
  expect(asked).toHaveLength(3 + READS_MAX);
});

it("takes a click on a candidate for the picture in that place of its own set", () => {
  const other: Candidate = { file: "/state/generated/stills-b/hand_1.png", reply: "" };
  const sets = [
    { ...setOf([other], "done"), job: "stills-2" },
    setOf([picture, { refused: "No." }, null], "running"),
  ];
  expect(pickedFile(sets, "stills-1", 0)).toBe("/state/generated/stills-a/hand_1.png");
  expect(pickedFile(sets, "stills-2", 0)).toBe("/state/generated/stills-b/hand_1.png");
  for (const index of [1, 2, 3]) expect(pickedFile(sets, "stills-1", index)).toBeNull();
  expect(pickedFile(sets, "stills-3", 0)).toBeNull();
  expect(pickedFile(sets, undefined, 0)).toBeNull();
});

it("has every set of a target, in the order the server gave them", async () => {
  const { sets, asked } = page();
  const reading = sets.refresh();
  const cover = { ...setOf([null], "waiting"), job: "c", for: { art: "cover" as const } };
  asked[0]!.answer([
    { ...setOf([null], "running"), job: "new" },
    cover,
    { ...setOf([picture], "done"), job: "old" },
  ]);
  await reading;
  expect(sets.of(slot).map((set) => set.job)).toEqual(["new", "old"]);
  expect(sets.of({ art: "cover" })).toEqual([cover]);
  expect(sets.of({ slot: "seg-2" })).toEqual([]);
});

it("shows every set with its prompt, and leaves what is already there as it is", () => {
  vi.stubGlobal("document", { createElement: () => new StandInNode() });
  const draw = galleryDrawer();
  const root = new StandInNode();
  const show = (owner: string, ...sets: StillsSet[]) =>
    draw(root as unknown as HTMLElement, owner, sets, stillTiles);
  const old = { ...setOf([picture], "done"), job: "old", prompt: "A <big> hand." };
  show("seg-1", old);
  const [first] = root.children;
  expect(first!.innerHTML).toContain("A &lt;big&gt; hand.");
  const pictures = first!.children[2]!;
  const [shown] = pictures.children;
  expect(shown!.innerHTML).toContain("hand_1.png");

  // A newer set comes first. The older one is the same element, its picture not written again.
  const newer = { ...setOf([null, null], "running"), job: "new" };
  show("seg-1", newer, old);
  expect(root.children.map((section) => section.dataset.job)).toEqual(["new", "old"]);
  expect(root.children[1]).toBe(first);
  expect(pictures.children[0]).toBe(shown);
  expect(pictures.writes).toHaveLength(1);

  // One agent ends: only its tile is written.
  const tiles = root.children[0]!.children[2]!;
  const waiting = tiles.children[1];
  show("seg-1", { ...newer, candidates: [picture, null] }, old);
  expect(tiles.writes).toHaveLength(1);
  expect(tiles.children[0]!.innerHTML).toContain("<b>Pick 1</b>");
  expect(tiles.children[1]).toBe(waiting);
  expect(root.children[0]!.children[0]!.innerHTML).toContain("1 of 2 agents working");

  // Another slot starts over, and a slot without sets shows none.
  show("seg-2", { ...old, job: "other" });
  expect(root.children.map((section) => section.dataset.job)).toEqual(["other"]);
  show("seg-3");
  expect(root.children).toEqual([]);
});

it("runs one clock while any set is being made, and stops it when none is", async () => {
  const { sets, asked, clocks } = page();
  const read = async (list: StillsSet[]) => {
    const reading = sets.refresh();
    asked.at(-1)!.answer(list);
    await reading;
  };
  await read([setOf([picture], "done")]);
  expect(clocks).toMatchObject({ started: 0, stopped: 0 });
  await read([setOf([null], "waiting")]);
  await read([setOf([null], "running")]);
  expect(clocks).toMatchObject({ started: 1, stopped: 0 });
  await read([setOf([picture], "done")]);
  await read([]);
  expect(clocks).toMatchObject({ started: 1, stopped: 1 });
});

test.prop([fc.integer({ min: 1, max: 30 }), fc.nat(), fc.array(fc.constantFrom(1, -1))])(
  "goes round all the large pictures with the arrows, and back the same way",
  (count, start, steps) => {
    const from = start % count;
    let at = from;
    for (const step of steps) at = arrowTo(step === 1 ? "ArrowRight" : "ArrowLeft", at, count)!;
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(count);
    for (const step of steps) at = arrowTo(step === 1 ? "ArrowUp" : "ArrowDown", at, count)!;
    expect(at).toBe(from);
    expect(arrowTo("Enter", from, count)).toBeNull();
  },
);

it("says what the next set will be, and offers one as written after the first", () => {
  const plan = (sets: StillsSet[], count: number, variety = VARIETY_RANDOM) =>
    planOf(sets, count, variety);
  expect(plan([], 1).words).toBe(
    "The first is your prompt as written. The next ones follow Variety.",
  );
  expect(plan([], 2).words).toContain("The other one follows Variety.");
  expect(plan([], 3)).toEqual({
    words: "The first is your prompt as written. The other 2 follow Variety.",
    offersPlain: false,
  });
  const later = { words: "Each follows Variety.", offersPlain: true };
  expect(plan([setOf([null], "running")], 3)).toEqual(later);
  expect(plan([setOf([picture], "done")], 3)).toEqual(later);
  expect(plan([setOf([null], "interrupted")], 3).offersPlain).toBe(false);
  expect(plan([setOf([picture], "done")], 3, VARIETY_OFF)).toEqual({
    words: "",
    offersPlain: false,
  });
});
