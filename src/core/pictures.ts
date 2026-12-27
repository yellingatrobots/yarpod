/** Picture decisions share no frame: one that is put over others takes their frames there. */
import { overlaps } from "./time.ts";
import type { Decision, PictureDecision } from "./types.ts";

/**
 * What the picture decisions that `placed` reaches into become: `changed` holds what is
 * left of them on either side of it, and `gone` the ids of those with nothing left. One
 * that goes on past both ends is two afterwards, the second with an id from `newId`.
 */
export function pictureMakesWay(
  decisions: readonly Decision[],
  placed: PictureDecision,
  newId: () => string,
): { readonly changed: PictureDecision[]; readonly gone: string[] } {
  const changed: PictureDecision[] = [];
  const gone: string[] = [];
  const { start, end } = placed.range;
  for (const other of decisions) {
    if (other.kind !== "picture" || other.id === placed.id) continue;
    if (!overlaps(other.range, placed.range)) continue;
    const left = [
      { start: other.range.start, end: Math.min(other.range.end, start) },
      { start: Math.max(other.range.start, end), end: other.range.end },
    ].filter((range) => range.start < range.end);
    if (left.length === 0) gone.push(other.id);
    for (const [index, range] of left.entries()) {
      changed.push({ ...other, id: index === 0 ? other.id : newId(), range });
    }
  }
  return { changed, gone };
}
