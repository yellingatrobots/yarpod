// Goal: the panel shows every chapter there is with its time in the show, says which are left out,
// and never lets a title be markup.
import { expect, it } from "vitest";
import { derive, emptyNotes } from "../../src/core/index.ts";
import type { Chapter, Decision } from "../../src/core/types.ts";
import { notesNow, notesWith, placeIn, rowMarkup, rowsOf } from "../../src/ui/notes.ts";
import type { State } from "../../src/ui/timeline.ts";
import { listed } from "../../src/ui/view.ts";
import { episodeOf, show } from "../core/scenario.ts";

const episode = episodeOf([
  { frames: 6000, shares: [], words: { josh: [], ian: [] }, longer: null },
]);
function state(chapters: Chapter[], summary = "They talk."): State {
  const decisions: Decision[] = [show(0, 6000), { ...emptyNotes(), summary, chapters }];
  const timeline = derive(episode, decisions);
  return { revision: 1, episode, decisions, timeline, undo: {} } as unknown as State;
}
const chapter = (title: string, at: number): Chapter => ({ title, at, segment: null });

it("lists the chapters in the order of the show, and those that are left out last", () => {
  const now = state([chapter("Later", 3000), chapter("", 100), chapter("First", 0)]);
  const rows = rowsOf(now);
  expect(rows.map(({ index, title }) => [index, title])).toEqual([
    [2, "First"],
    [0, "Later"],
    [1, ""],
  ]);
  expect(rows.map(({ out }) => out === null)).toEqual([false, false, true]);
  expect(notesNow(now)).toMatch(/^They talk\.\n\n0:00 First\n\d:\d\d Later$/);
});

it("shows a title as text, and a chapter that is left out without a time to go to", () => {
  const html = rowMarkup({ index: 3, title: '"><b>x</b>', out: 24 * 65 }, false);
  expect(html).toContain('value="&quot;&gt;&lt;b&gt;x&lt;/b&gt;"');
  expect(html).toContain('data-out="1560"');
  expect(html).toContain(">1:05</button>");
  expect(rowMarkup({ index: 3, title: "x", out: null }, true)).not.toContain("data-out");
});

it("makes the decision on first use, and keeps the rest of one that is there", () => {
  expect(notesWith([show(0, 6000)], { summary: "Mine." })).toEqual({
    ...emptyNotes(),
    summary: "Mine.",
  });
  const now = state([chapter("First", 0)]);
  expect(notesWith(now.decisions, { heard: "words" })).toMatchObject({
    summary: "They talk.",
    chapters: [{ title: "First" }],
    heard: "words",
  });
});

it("finds the chapter a row was drawn from after another page took one away or renamed it", () => {
  const [a, b, c] = [chapter("A", 0), chapter("B", 1000), chapter("C", 2000)];
  expect(placeIn([a!, b!, c!], b!, 1)).toBe(1);
  expect(placeIn([b!, c!], b!, 1)).toBe(0);
  expect(placeIn([a!, c!], b!, 1)).toBe(-1);
  expect(placeIn([a!, chapter("Renamed", 1000), c!], b!, 1)).toBe(-1);
  expect(placeIn([b!, b!], b!, 1)).toBe(1);
});

it("is not among the decisions of the show", () => {
  expect(listed(state([]).decisions).map(({ kind }) => kind)).toEqual(["show"]);
});
