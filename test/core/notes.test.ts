// Goal: the published chapters always make a list YouTube reads, whatever was edited, and a
// chapter's time is where its subject is heard in the finished show.
// Method: properties over whole episodes with derive's own timelines; then examples.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { derive, emptyNotes, parseDecisions } from "../../src/core/index.ts";
import { CHAPTER_FRAMES_MIN, chapterClock, chaptersNow, notesText } from "../../src/core/notes.ts";
import type { Chapter, Decision } from "../../src/core/types.ts";
import { aScenario, cut, episodeOf, segment, show } from "./scenario.ts";

const aChapter = (segments: readonly string[]): fc.Arbitrary<Chapter> =>
  fc.record({
    title: fc.constantFrom("Nix", "Riverside", " ", "", "Carl"),
    segment: fc.constantFrom(null, "gone", ...segments),
    at: fc.integer({ min: 0, max: 14_000 }),
  });

test.prop([
  aScenario.chain((scenario) => {
    const segments = scenario.decisions.flatMap(({ kind, id }) => (kind === "segment" ? [id] : []));
    return fc.record({
      scenario: fc.constant(scenario),
      chapters: fc.array(aChapter(segments), { maxLength: 8 }),
    });
  }),
])(
  "start at 0, come in order, last long enough, have a title, and are each there once",
  ({ scenario: { episode, decisions }, chapters }) => {
    const timeline = derive(episode, decisions);
    const placed = chaptersNow(episode.parts, timeline, chapters);
    if (placed.length > 0) expect(placed[0]!.out).toBe(0);
    for (const [at, { out }] of placed.entries()) {
      const end = placed[at + 1]?.out ?? timeline.frames;
      expect(end - out).toBeGreaterThanOrEqual(CHAPTER_FRAMES_MIN);
    }
    for (const { index, title } of placed) expect(title).toBe(chapters[index]!.title.trim());
    expect(placed.every(({ title }) => title !== "")).toBe(true);
    expect(new Set(placed.map(({ index }) => index)).size).toBe(placed.length);
    const marks = new Map(timeline.markers.map(({ decision, out }) => [decision, out]));
    for (const { index, out } of placed.slice(1)) {
      const { segment: id } = chapters[index]!;
      if (id !== null && marks.has(id)) expect(out).toBe(marks.get(id));
    }
  },
);

test.prop([aScenario])("change nothing in the show: its master is still of it", (scenario) => {
  const { episode, decisions } = scenario;
  const withNotes = [...decisions, { ...emptyNotes(), summary: "They talk." }];
  expect(derive(episode, withNotes)).toEqual(derive(episode, decisions));
});

test.prop([fc.integer({ min: 0, max: 24 * 60 * 60 * 24 })])(
  "a time reads back as its whole seconds",
  (out) => {
    const text = chapterClock(out);
    expect(text).toMatch(/^(\d+:[0-5]\d|[1-5]?\d):[0-5]\d$/);
    const seconds = text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
    expect(seconds).toBe(Math.floor(out / 24));
  },
);

const episode = episodeOf([
  { frames: 6000, shares: [], words: { josh: [], ian: [] }, longer: null },
]);
const chapter = (title: string, at: number, id: string | null = null): Chapter => ({
  title,
  at,
  segment: id,
});
const titles = (decisions: Decision[], chapters: Chapter[]) =>
  chaptersNow(episode.parts, derive(episode, decisions), chapters).map(({ title }) => title);

it("moves a chapter with what is cut before it, and one that is cut away gives way", () => {
  const chapters = [chapter("One", 0), chapter("Two", 2000), chapter("Three", 4000)];
  const at = (decisions: Decision[]) =>
    chaptersNow(episode.parts, derive(episode, decisions), chapters);
  const [, two, three] = at([show(0, 6000)]);
  const [, , later] = at([show(0, 6000), cut("c", 2500, 3000)]);
  expect(two!.out).toBeGreaterThan(0);
  expect(later!.out).toBe(three!.out - 500);
  // All of Two is cut: what is left at its place is where Three starts.
  expect(titles([show(0, 6000), cut("c", 1990, 4000)], chapters)).toEqual(["One", "Three"]);
});

it("keeps a chapter at its segment when that moves, and in the recording when it is gone", () => {
  const chapters = [chapter("One", 0), chapter("Two", 2000, "s")];
  const out = (decisions: Decision[]) =>
    chaptersNow(episode.parts, derive(episode, decisions), chapters)[1]!.out;
  const gone = out([show(0, 6000)]);
  expect(out([show(0, 6000), segment("s", 2000)])).toBe(gone);
  expect(out([show(0, 6000), segment("s", 3000)])).toBe(gone + 1000);
});

it("writes the summary, then a line for each chapter, and no empty part", () => {
  const chapters = [
    { index: 0, out: 0, title: "Hello" },
    { index: 1, out: 24 * 3725, title: "Later" },
  ];
  expect(notesText(" They talk.\n", chapters)).toBe("They talk.\n\n0:00 Hello\n1:02:05 Later");
  expect(notesText("", chapters.slice(0, 1))).toBe("0:00 Hello");
  expect(notesText("They talk.", [])).toBe("They talk.");
  expect(notesText(" ", [])).toBe("");
});

const notes = { ...emptyNotes(), summary: "They talk.\n", chapters: [chapter("One", 0, "s")] };

it("is read from JSON as it was written", () => {
  const decisions = [show(0, 6000), notes];
  expect(parseDecisions(JSON.parse(JSON.stringify(decisions)), episode)).toEqual(decisions);
});

it.each([
  ["another id", { ...notes, id: "notes-2" }, /must have the id "notes"/],
  ["no list of chapters", { ...notes, chapters: null }, /chapters is not a list/],
  ["a chapter before the recording", { ...notes, chapters: [chapter("One", -1)] }, /\.at is not a/],
  ["a chapter without a title", { ...notes, chapters: [{ at: 0, segment: null }] }, /title is not/],
  ["its id on a cut", cut("notes", 10, 20), /kept for the show notes/],
])("refuses show notes with %s", (_name, decision, message) => {
  expect(() => parseDecisions([show(0, 6000), decision], episode)).toThrow(message);
});
