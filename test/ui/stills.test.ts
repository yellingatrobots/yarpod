// Goal: the owner chooses how many stills, sees each agent from the moment
// the set is asked for, and a picture already on the screen is not loaded
// again when another agent ends or a still is picked.
// Method: the markup and the words the page builds, read as text; the tiles
// on a stand-in gallery that counts what was replaced. No browser.
import { fc, test } from "@fast-check/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { STILLS_COUNT_MAX } from "../../src/core/rules.ts";
import type { Candidate, StillsSet } from "../../src/ui/api.ts";
import { stillTiles } from "../../src/ui/slots.ts";
import {
  countField,
  elapsed,
  generateLabel,
  pickedFile,
  POLL_TICKS,
  READ_AGAIN_MS,
  READS_MAX,
  staleNotice,
  stillSets,
  stillsBusy,
  stillsStatus,
  tileDrawer,
  validCount,
} from "../../src/ui/stills.ts";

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

it("asks for the number in a box that holds 1 to the most, and names it on the button", () => {
  expect(countField(5)).toContain(`min="1" max="${STILLS_COUNT_MAX}" step="1" value="5" required`);
  expect(generateLabel(1, false)).toBe("Generate 1 still");
  expect(generateLabel(5, false)).toBe("Generate 5 stills");
  expect(generateLabel(5, true)).toBe("Generating stills…");
});

it("counts the time since the set was asked for, and never below zero", () => {
  expect(elapsed(at, now)).toBe("1:32");
  expect(elapsed(at, Date.parse(at) + 600_000)).toBe("10:00");
  expect(elapsed(at, Date.parse(at) - 5000)).toBe("0:00");
});

it("says what the agents are doing while a set is made, and how it ended", () => {
  expect(stillsStatus(undefined, now)).toBe("");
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
  expect(stillsStatus(setOf([picture, picture], "done"), now)).toBe("");
  expect(stillsStatus(setOf([picture, { failed: "x" }, { refused: "No." }], "done"), now)).toBe(
    "1 of 3 stills made. The others say why not.",
  );
  expect(stillsStatus({ ...setOf([null], "failed"), error: "codex <is> not here" }, now)).toBe(
    "Stills failed: codex &lt;is&gt; not here",
  );
  expect(
    [undefined, "waiting", "running", "done", "failed"].map((state) =>
      stillsBusy(state === undefined ? undefined : setOf([], state as StillsSet["state"])),
    ),
  ).toEqual([false, true, true, false, false]);
});

it("has one tile for each alternate of a slot's set: a picture to pick, the reason, or the agent", () => {
  const tiles = stillTiles(
    setOf([picture, null, { refused: "<No>" }, { failed: "broke" }], "running"),
  );
  expect(tiles).toHaveLength(4);
  expect(tiles[0]).toMatch(
    /^<button data-candidate="0" data-job="stills-1" aria-pressed="false" title="A &quot;hand&quot;\.">/,
  );
  expect(tiles[0]).toContain(encodeURIComponent("/state/generated/stills-a/hand_1.png"));
  expect(tiles[0]).toContain("<b>Pick 1</b>");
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
    return selector === '[data-stills="read"]' ? this : null;
  }
}

function page(kept: string | null | Error = null) {
  const stored = new Map<string, string>(
    typeof kept === "string" ? [["yarpod.stills.count", kept]] : [],
  );
  vi.stubGlobal("localStorage", {
    getItem(key: string) {
      if (kept instanceof Error) throw kept;
      return stored.get(key) ?? null;
    },
    setItem: (key: string, value: string) => stored.set(key, value),
  });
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
  const sets = stillSets((note) => notes.push(note));
  sets.changed(() => (drawn.times += 1));
  const clickReadAgain = () => {
    for (const click of clicks) click({ target: new StandInElement() });
  };
  return { sets, stored, clocks, asked, notes, drawn, clickReadAgain };
}
const box = (value: number, valid = true) =>
  ({ valueAsNumber: value, reportValidity: () => valid }) as HTMLInputElement;
const slot = { slot: "seg-1" };

it("remembers the number of stills, and starts from three when what was kept is no such number", () => {
  expect(page("5").sets.count).toBe(5);
  for (const kept of [null, "0", "7", "2.5", "many"]) expect(page(kept).sets.count).toBe(3);
  const broken = page(new Error("storage is off"));
  expect(broken.sets.count).toBe(3);
  expect(broken.notes).toEqual(["Cannot read the number of stills: storage is off"]);

  const { sets, stored, drawn } = page();
  expect(sets.take(box(4))).toBe(true);
  expect([sets.count, stored.get("yarpod.stills.count"), drawn.times]).toEqual([4, "4", 1]);
  // What the browser calls no number, and a number outside the range, change nothing.
  expect(sets.take(box(2, false))).toBe(false);
  expect(sets.take(box(7))).toBe(false);
  expect(sets.take(box(Number.NaN))).toBe(false);
  expect([sets.count, stored.get("yarpod.stills.count"), drawn.times]).toEqual([4, "4", 1]);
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
  expect(sets.of(slot)?.state).toBe("running");
  asked[1]!.answer([setOf([picture], "done")]);
  await Promise.all([first, second, third]);
  expect(sets.of(slot)?.state).toBe("done");
  // Two questions during the read were one more read, not two.
  expect([asked.length, drawn.times]).toEqual([2, 2]);
});

it("asks again a few times when the server does not answer, then says the list is stale and stops", async () => {
  vi.useFakeTimers();
  const { sets, asked, notes, clickReadAgain } = page();
  const shown = sets.refresh();
  asked[0]!.answer([setOf([null, null], "running")]);
  await shown;
  expect([sets.stale, sets.making(slot)]).toEqual([undefined, true]);

  const failing = sets.refresh();
  for (let read = 1; read <= READS_MAX; read += 1) {
    expect(asked).toHaveLength(read + 1);
    asked[read]!.fail("the server is gone");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  await failing;
  // No further try. The set shown is no longer relied on: Generate is not held by it.
  await vi.advanceTimersByTimeAsync(10 * READ_AGAIN_MS);
  expect(asked).toHaveLength(READS_MAX + 1);
  expect(notes).toEqual(["Stills: the server is gone"]);
  expect(sets.of(slot)?.state).toBe("running");
  expect([sets.stale, sets.making(slot)]).toEqual(["the server is gone", false]);
  expect(staleNotice(sets.stale)).toContain('<button data-stills="read">Read again</button>');
  expect(staleNotice("<b>")).toContain("&lt;b&gt;");
  expect(staleNotice(undefined)).toBe("");

  clickReadAgain();
  expect(asked).toHaveLength(READS_MAX + 2);
  asked.at(-1)!.answer([setOf([picture, picture], "done")]);
  await vi.advanceTimersByTimeAsync(0);
  expect([sets.stale, sets.making(slot), sets.of(slot)?.state]).toEqual([undefined, false, "done"]);
});

it("stays stale when nothing newer was read: no answer from before the failure can clear it", async () => {
  vi.useFakeTimers();
  const { sets, asked } = page();
  // A read is out when the list is asked for again: the second question waits for it.
  const early = sets.refresh();
  const late = sets.refresh();
  asked[0]!.answer([setOf([null], "running")]);
  await vi.advanceTimersByTimeAsync(0);
  expect(asked).toHaveLength(2);
  for (let read = 1; read <= READS_MAX; read += 1) {
    asked[read]!.fail("the server is gone");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  await Promise.all([early, late]);
  // The earlier answer was shown first, and the failure after it stands.
  expect(sets.of(slot)?.state).toBe("running");
  expect([sets.stale, sets.making(slot)]).toEqual(["the server is gone", false]);
  expect(asked).toHaveLength(READS_MAX + 1);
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
  expect([sets.stale, sets.making(slot)]).toEqual(["The operation timed out.", false]);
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
  expect([sets.of(slot)?.state, sets.stale, drawn.times]).toEqual(["running", undefined, 1]);
  expect(notes).toEqual(["Showing the stills: the inspector is gone"]);
  expect(errors).toHaveBeenCalledTimes(1);
  broken = false;
  asked[1]!.answer([setOf([picture], "done")]);
  await Promise.all([first, second]);
  expect([sets.of(slot)?.state, sets.making(slot), asked.length]).toEqual(["done", false, 2]);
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
  await vi.waitFor(() => expect(sets.of(slot)?.state).toBe("done"));
});

it("shows a set the server has just taken at once, as waiting, then what the server says", async () => {
  const { sets, asked, clocks, drawn } = page();
  sets.expect({ art: "cover" }, "stills-7", "Two hosts.", 4);
  expect(sets.of({ art: "cover" })).toMatchObject({
    job: "stills-7",
    state: "waiting",
    prompt: "Two hosts.",
    candidates: [null, null, null, null],
  });
  expect([sets.making({ art: "cover" }), clocks.started, drawn.times]).toEqual([true, 1, 1]);
  // It asks for the list, and the server's own set takes its place.
  expect(asked).toHaveLength(1);
  asked[0]!.answer([{ ...setOf([picture, null, null, null], "running"), for: { art: "cover" } }]);
  await vi.waitFor(() => expect(sets.of({ art: "cover" })?.state).toBe("running"));
});

it("leaves a set as it is shown when the server's answer names a job the list already has", async () => {
  const { sets, asked, drawn } = page();
  // The job's event came before the answer to the request that started it.
  const early = sets.refresh();
  asked[0]!.answer([{ ...setOf([picture, null], "running"), job: "stills-2" }]);
  await early;
  sets.expect(slot, "stills-2", "A hand.", 2);
  // No waiting set takes the place of the picture that is there, and may be picked.
  expect(sets.of(slot)).toMatchObject({ state: "running", candidates: [picture, null] });
  expect(drawn.times).toBe(1);
  expect(asked).toHaveLength(2);
  asked[1]!.answer([{ ...setOf([picture, picture], "done"), job: "stills-2" }]);
  await vi.waitFor(() => expect(sets.of(slot)?.state).toBe("done"));
});

it("keeps a set just taken against an answer that was asked for before it, and through a server that then stops answering", async () => {
  vi.useFakeTimers();
  const { sets, asked } = page();
  const before = sets.refresh();
  // The server takes a new set while that read is out. The read's answer is the old set.
  sets.expect(slot, "stills-2", "Newer.", 2);
  asked[0]!.answer([setOf([picture], "done")]);
  await vi.advanceTimersByTimeAsync(0);
  expect(sets.of(slot)).toMatchObject({ job: "stills-2", state: "waiting" });
  expect(sets.making(slot)).toBe(true);
  // The read that can know of the new set fails every time: the old pictures do not come back.
  for (let read = 1; read <= READS_MAX; read += 1) {
    expect(asked).toHaveLength(read + 1);
    asked[read]!.fail("the server is gone");
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  }
  await before;
  expect(sets.of(slot)).toMatchObject({ job: "stills-2", candidates: [null, null] });
  expect([sets.stale, sets.making(slot)]).toEqual(["the server is gone", false]);
  // The next answer is the server's own word on it.
  const later = sets.refresh();
  asked.at(-1)!.answer([{ ...setOf([picture, null], "running"), job: "stills-2" }]);
  await later;
  expect(sets.of(slot)).toMatchObject({ job: "stills-2", state: "running" });
  // And one after that with no such set is believed: nothing is kept for good.
  const last = sets.refresh();
  asked.at(-1)!.answer([]);
  await last;
  expect(sets.of(slot)).toBeUndefined();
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
  // No event ever came. The server, started again, knows of no such set.
  asked[1]!.answer([]);
  await vi.advanceTimersByTimeAsync(0);
  expect([sets.of(slot), sets.making(slot), clocks.stopped]).toEqual([undefined, false, 1]);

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

it("takes a click on a candidate for its picture only while its own set is the one shown", () => {
  const other: Candidate = { file: "/state/generated/stills-b/hand_1.png", reply: "" };
  const drawn = setOf([picture, { refused: "No." }, null], "running");
  expect(pickedFile(drawn, "stills-1", 0)).toBe("/state/generated/stills-a/hand_1.png");
  expect(pickedFile(drawn, "stills-1", 1)).toBeNull();
  expect(pickedFile(drawn, "stills-1", 2)).toBeNull();
  expect(pickedFile(drawn, "stills-1", 3)).toBeNull();
  // A newer set has another picture in the same place: the old button means nothing now.
  const replaced = { ...setOf([other], "done"), job: "stills-2" };
  expect(pickedFile(replaced, "stills-1", 0)).toBeNull();
  expect(pickedFile(replaced, undefined, 0)).toBeNull();
  expect(pickedFile(undefined, "stills-1", 0)).toBeNull();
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
