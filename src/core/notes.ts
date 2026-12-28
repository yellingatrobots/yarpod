/**
 * The show notes as they are published: the summary, and the chapters at
 * their times in the finished show. A chapter is kept where its subject is
 * said in the recording, or at its segment, so its time follows every edit.
 */
import { outAtOrAfter } from "./clock.ts";
import { FRAME_RATE, type Frame } from "./time.ts";
import type { Decision, NotesDecision, Part, Timeline } from "./types.ts";

/** YouTube reads a list of chapters only when none is shorter than this. */
export const CHAPTER_FRAMES_MIN: Frame = 10 * FRAME_RATE;

/** A chapter that is in the finished show. `index` is its place in the decision. */
export interface PlacedChapter {
  readonly index: number;
  readonly out: Frame;
  readonly title: string;
}

export function notesOf(decisions: readonly Decision[]): NotesDecision | undefined {
  return decisions.find((decision) => decision.kind === "notes");
}

/**
 * The chapters of the show as it is now, in the order they come. The first
 * one starts the show. One without a title is left out, and so is one that
 * would be too short: what an edit left of it goes to the one before.
 */
export function chaptersNow(
  parts: readonly Pick<Part, "id" | "offset">[],
  timeline: Timeline,
  chapters: NotesDecision["chapters"],
): PlacedChapter[] {
  const segments = new Map(
    timeline.markers.flatMap(({ kind, decision, out }) =>
      kind === "segment" ? [[decision, out] as const] : [],
    ),
  );
  const placed = chapters
    .map(({ title, at, segment }, index) => {
      const marked = segment === null ? undefined : segments.get(segment);
      return { index, title: title.trim(), out: marked ?? outAtOrAfter(parts, timeline, at) };
    })
    .filter(({ title }) => title !== "")
    .toSorted((a, b) => a.out - b.out);
  if (placed[0] !== undefined) placed[0].out = 0;
  const kept = placed.filter(
    ({ out }, at) => (placed[at + 1]?.out ?? timeline.frames) - out >= CHAPTER_FRAMES_MIN,
  );
  if (kept[0] !== undefined) kept[0].out = 0;
  return kept;
}

/** A time as YouTube and the podcast players read it: `4:07`, `1:04:07`. */
export function chapterClock(out: Frame): string {
  const seconds = Math.floor(out / FRAME_RATE);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = two(seconds % 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${rest}` : `${minutes}:${rest}`;
}

/** The notes as they are pasted and filed: the summary, then a line for each chapter. */
export function notesText(summary: string, chapters: readonly PlacedChapter[]): string {
  const lines = chapters.map(({ out, title }) => `${chapterClock(out)} ${title}`).join("\n");
  return [summary.trim(), lines].filter((text) => text !== "").join("\n\n");
}
