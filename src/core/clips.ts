/**
 * The clips that edits make of the recording: what plays without a break between one cut,
 * bumper or segment and the next. A share is placed for one clip at a time, and the edge
 * between two that are placed apart stays in the edit between them when that is moved.
 */
import { recordedLayouts, type Recording } from "./derive.ts";
import { contains, intersect, overlaps, type Frame, type Range } from "./time.ts";
import type {
  CutDecision,
  Decision,
  PictureDecision,
  SegmentDecision,
  ShareLayout,
} from "./types.ts";

export interface Clip {
  /** What plays of it, on the source clock. */
  readonly played: Range;
  /**
   * That, and half of what is removed on either side of it. So a cut can be trimmed to
   * give some of it back, and those frames look like the clip they join.
   */
  readonly cell: Range;
}

type Edit = CutDecision | SegmentDecision;
const isEdit = (decision: Decision): decision is Edit =>
  decision.kind === "cut" || decision.kind === "segment";
/** What an edit removes: nothing, at one frame, for a segment that only stands there. */
const removedBy = (edit: Edit): Range =>
  edit.kind === "cut" ? edit.range : { start: edit.stop, end: edit.at };
const middleOf = ({ start, end }: Range): Frame => start + Math.floor((end - start) / 2);

/** The clips of the show and of the cold open, in source order. */
export function clipsOf(decisions: readonly Decision[]): Clip[] {
  const edits = decisions
    .filter(isEdit)
    .map(removedBy)
    .toSorted((a, b) => a.start - b.start || a.end - b.end);
  const clips = decisions.flatMap((container) => {
    if (container.kind !== "show" && container.kind !== "coldOpen") return [];
    const { start, end } = container.range;
    // Edits that touch are one: nothing plays between them.
    const joins: Range[] = [];
    for (const edit of edits) {
      if (edit.start < start || edit.end > end) continue;
      const last = joins.at(-1);
      if (last !== undefined && edit.start <= last.end)
        joins[joins.length - 1] = { start: last.start, end: Math.max(last.end, edit.end) };
      else joins.push(edit);
    }
    const clips: Clip[] = [];
    let played = start;
    let cell = start;
    for (const join of [...joins, null]) {
      const stop = join?.start ?? end;
      const edge = join === null ? end : middleOf(join);
      if (played < stop) {
        clips.push({ played: { start: played, end: stop }, cell: { start: cell, end: edge } });
        cell = edge;
      }
      played = join?.end ?? end;
    }
    // Where the container ends in a cut, its last clip has all of that.
    const last = clips.at(-1);
    if (last !== undefined) clips[clips.length - 1] = { ...last, cell: { ...last.cell, end } };
    return clips;
  });
  return clips.toSorted((a, b) => a.played.start - b.played.start);
}

/** The clip that plays source frame `at`; undefined where none does. */
export const clipAt = (decisions: readonly Decision[], at: Frame): Clip | undefined =>
  clipsOf(decisions).find(({ played }) => contains(played, at));

/** The share that is recorded at a source frame, as the rules lay it out; null where none is. */
export function recordedShare(
  recording: Recording,
  at: Frame,
): { readonly layout: ShareLayout; readonly range: Range } | null {
  const span = recordedLayouts(recording).find(({ range }) => contains(range, at));
  return span?.layout.kind === "share" ? { layout: span.layout, range: span.range } : null;
}

/**
 * What a decision about the share at source frame `at` is for: the clip there, as far as the
 * share shows in it, and up to the picture decisions beside it. Null where no share is
 * recorded, where nothing plays, and where a picture decision is already.
 */
export function shareClip(
  recording: Recording,
  decisions: readonly Decision[],
  at: Frame,
): { readonly layout: ShareLayout; readonly range: Range } | null {
  const share = recordedShare(recording, at);
  const clip = clipAt(decisions, at);
  let range = share && clip ? intersect(share.range, clip.cell) : null;
  if (share === null || range === null) return null;
  for (const decision of decisions) {
    if (decision.kind !== "picture") continue;
    if (contains(decision.range, at)) return null;
    range =
      decision.range.end <= at
        ? { ...range, start: Math.max(range.start, decision.range.end) }
        : { ...range, end: Math.min(range.end, decision.range.start) };
  }
  return { layout: share.layout, range };
}

/** How many clips a picture decision shows in. */
export const clipsIn = (decisions: readonly Decision[], { range }: PictureDecision): number =>
  clipsOf(decisions).filter(({ played }) => overlaps(played, range)).length;

/** The part of a picture decision that is for the clip at `at`; all of it when that is its only one. */
export function partForClip(
  decisions: readonly Decision[],
  { range }: PictureDecision,
  at: Frame,
): Range {
  const clips = clipsOf(decisions).filter(({ played }) => overlaps(played, range));
  const index = clips.findIndex(({ played }) => contains(played, at));
  const clip = clips[index];
  if (clip === undefined) return range;
  // Only up to a clip that it shows in too: beyond the outermost nothing would be left of it.
  return {
    start: index === 0 ? range.start : Math.max(range.start, clip.cell.start),
    end: index === clips.length - 1 ? range.end : Math.min(range.end, clip.cell.end),
  };
}

/** Where an edit was and where it is: a cut that became part of another is where that is. */
function movesOf(before: readonly Decision[], after: readonly Decision[]) {
  return before.filter(isEdit).flatMap((edit) => {
    const was = removedBy(edit);
    const now =
      after.filter(isEdit).find(({ id }) => id === edit.id) ??
      after.find(
        (other): other is CutDecision => other.kind === "cut" && overlaps(other.range, was),
      );
    if (now === undefined) return [];
    const is = removedBy(now);
    return is.start === was.start && is.end === was.end ? [] : [{ was, is }];
  });
}

/**
 * The placed shares that change with the edits they end at: an edge that was in what an
 * edit removes, and would be in what plays now, goes to where the edit is, though no
 * further than the share is recorded. `gone` are those whose clip has none of it left. None
 * changes when they would not all fit any more. Other picture decisions stay where they
 * were marked.
 */
export function picturesAlong(
  recording: Recording,
  before: readonly Decision[],
  after: readonly Decision[],
): { readonly changed: readonly PictureDecision[]; readonly gone: readonly string[] } {
  const none = { changed: [], gone: [] };
  const moves = movesOf(before, after);
  if (moves.length === 0) return none;
  const edgeOf = (edge: Frame): Frame => {
    const move = moves.find(({ was }) => was.start <= edge && edge <= was.end);
    if (move === undefined || (move.is.start <= edge && edge <= move.is.end)) return edge;
    return middleOf(move.is);
  };
  const layouts = recordedLayouts(recording);
  const pictures = after
    .filter((decision) => decision.kind === "picture")
    .map((was) => {
      const { layout, range } = was;
      if (layout.kind !== "share") return { was, is: was };
      const shown = layouts.filter(
        (span) =>
          span.layout.kind === "share" &&
          span.layout.share === layout.share &&
          overlaps(span.range, range),
      );
      const first = Math.min(range.start, ...shown.map((span) => span.range.start));
      const last = Math.max(range.end, ...shown.map((span) => span.range.end));
      const start = Math.max(edgeOf(range.start), first);
      const end = Math.min(edgeOf(range.end), last);
      return { was, is: { ...was, range: { start, end } } };
    })
    .toSorted((a, b) => a.was.range.start - b.was.range.start);
  const left = pictures.filter(({ is: { range } }) => range.start < range.end);
  const fits = left.every(({ is: { range } }, index) => {
    const next = left[index + 1];
    return next === undefined || range.end <= next.is.range.start;
  });
  if (!fits) return none;
  return {
    changed: left.flatMap(({ was, is }) =>
      was.range.start === is.range.start && was.range.end === is.range.end ? [] : [is],
    ),
    gone: pictures.filter((picture) => !left.includes(picture)).map(({ was }) => was.id),
  };
}
