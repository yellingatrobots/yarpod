// Goal: the page says each step of the owner to the server once, the last of
// each kind when they come fast, in the order he made them; and it never says
// what is so already.
// Method: the page's own keeper of the place over a sender that a test holds.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PREFERENCES_DEFAULT, type Place } from "../../src/core/editor.ts";
import { places, STEP_MS } from "../../src/ui/place.ts";

const start: Place = {
  decision: "a",
  marks: null,
  view: "watch",
  script: false,
  panel: null,
  preferences: PREFERENCES_DEFAULT,
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function desk(fails = false) {
  /** Every step, and the requests they were in. */
  const sent: object[] = [];
  const requests: object[] = [];
  const notes: string[] = [];
  const leaving: (() => void)[] = [];
  vi.stubGlobal("window", {
    addEventListener: (_: string, leave: () => void) => leaving.push(leave),
  });
  const send = async (url: string, body: object) => {
    expect(url).toBe("/api/place");
    if (fails) throw new Error("the disk is full");
    sent.push(...(body as { steps: object[] }).steps);
    requests.push(body);
  };
  const at = places(start, (note) => notes.push(note), send);
  const later = () => vi.advanceTimersByTimeAsync(STEP_MS);
  return { at, sent, requests, notes, later, leave: () => leaving.forEach((each) => each()) };
}

it("says the last of each kind when steps come fast, in the order of the last", async () => {
  const { at, sent, later } = desk();
  at.select("b");
  at.mark({ start: 1, end: null });
  at.mark({ start: 1, end: 9 });
  at.select("c");
  at.look({ view: "review" });
  at.look({ script: true });
  expect(sent).toEqual([]);
  await later();
  expect(sent).toEqual([
    { marks: { start: 1, end: 9 } },
    { decision: "c" },
    { view: "review", script: true, panel: null },
  ]);
  at.select("d");
  await later();
  expect(sent.at(-1)).toEqual({ decision: "d" });
});

it("says nothing that is so already", async () => {
  const { at, sent, later } = desk();
  at.select("a");
  at.mark(null);
  at.look({ view: "watch", panel: null });
  await later();
  expect(sent).toEqual([]);
  // A change he made is at its decision: the change itself says so.
  at.select("b");
  at.changing()("c");
  at.select("c");
  await later();
  expect(sent).toEqual([]);
});

it("stays where he went while a change was saved, and says so again after it", async () => {
  const { at, sent, later } = desk();
  const changed = at.changing();
  at.select("b");
  await later();
  // The change is in the log after that step, and would put him back at what he changed.
  changed("a");
  await later();
  expect(sent).toEqual([{ decision: "b" }, { decision: "b" }]);
});

it("has a preference at once, and says it", async () => {
  const { at, sent, later } = desk();
  at.prefer("stillsCount", 5);
  at.prefer("hiddenTracks", ["music"]);
  expect(at.preferences).toMatchObject({ stillsCount: 5, hiddenTracks: ["music"] });
  await later();
  expect(sent).toEqual([
    { preference: "stillsCount", value: 5 },
    { preference: "hiddenTracks", value: ["music"] },
  ]);
});

it("says what waits when the page is left, and tells the owner of a step that could not be kept", async () => {
  const { at, sent, requests, leave } = desk();
  at.select("b");
  at.mark({ start: 1, end: 2 });
  // In one request, sent at once: a page that is gone sends no second one.
  leave();
  expect(requests).toHaveLength(1);
  expect(sent).toEqual([{ decision: "b" }, { marks: { start: 1, end: 2 } }]);
  const broken = desk(true);
  broken.at.select("b");
  await broken.later();
  expect(broken.notes).toEqual(["Where you are could not be kept: the disk is full"]);
});

it("sends what waits when the page is left, also while an earlier request is still out", async () => {
  const requests: object[] = [];
  let leave = () => {};
  vi.stubGlobal("window", {
    addEventListener: (_: string, listener: () => void) => (leave = listener),
  });
  const at = places(
    start,
    () => {},
    (_url, body) => {
      requests.push(body);
      return new Promise(() => {});
    },
  );
  at.select("b");
  await vi.advanceTimersByTimeAsync(STEP_MS);
  at.select("c");
  leave();
  expect(requests).toEqual([{ steps: [{ decision: "b" }] }, { steps: [{ decision: "c" }] }]);
});
