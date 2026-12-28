// Goal: a share is placed for one clip, and stays right in every clip when the edits
// between them are trimmed and moved.
// Method: clips against what derive plays; then every played frame's view after random trims.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  clipAt,
  clipsIn,
  clipsOf,
  partForClip,
  picturesAlong,
  shareClip,
} from "../../src/core/clips.ts";
import { derive } from "../../src/core/derive.ts";
import { parseDecisions } from "../../src/core/parse.ts";
import { plainShare, withView } from "../../src/core/share.ts";
import { contains } from "../../src/core/time.ts";
import type { Decision, Episode, PictureDecision } from "../../src/core/types.ts";
import { aScenario, coldOpen, cut, episodeOf, media, picture, segment, show } from "./scenario.ts";

test.prop([aScenario])(
  "the clips are what plays, and their cells tile it",
  ({ episode, decisions }) => {
    const clips = clipsOf(decisions);
    const frames = clips.reduce((sum, { played }) => sum + played.end - played.start, 0);
    const shots = derive(episode, decisions).shots.filter(({ source }) => source.kind === "hosts");
    expect(frames).toBe(shots.reduce((sum, { out }) => sum + out.end - out.start, 0));
    for (const container of decisions) {
      if (container.kind !== "show" && container.kind !== "coldOpen") continue;
      const own = clips.filter(({ played }) => contains(container.range, played.start));
      let end = container.range.start;
      for (const { played, cell } of own) {
        expect(cell.start).toBe(end);
        expect(cell.start).toBeLessThanOrEqual(played.start);
        expect(cell.end).toBeGreaterThanOrEqual(played.end);
        end = cell.end;
      }
      if (own.length > 0) expect(end).toBe(container.range.end);
    }
  },
);

const episode = episodeOf([{ frames: 4000, shares: [[{ start: 500, end: 3500 }]] }]);
const share = plainShare("screenshare1");
const left = withView(share, { zoom: 2, x: 0, y: 0 });
const right = withView(share, { zoom: 3, x: 1, y: 1 });

/** Each played frame of the share by its source frame, and the zoom it is shown at. */
function zooms(of: Episode, decisions: readonly Decision[]): Map<number, number> {
  const seen = new Map<number, number>();
  for (const { out, source } of derive(of, decisions).shots) {
    if (source.kind !== "hosts" || source.layout.kind !== "share") continue;
    const zoom = source.layout.view?.zoom ?? 1;
    for (let i = 0; i < out.end - out.start; i += 1) seen.set(source.start + i, zoom);
  }
  return seen;
}
/** Both clips placed: zoom 2 before the edit, 3 after it. */
function placed(edit: Decision): Decision[] {
  const base = [show(0, 4000), edit];
  const made = (at: number, id: string, layout: typeof share): PictureDecision => ({
    ...picture(id, 0, 1, layout),
    range: shareClip(episode, base, at)!.range,
  });
  return [...base, made(600, "l", left), made(3400, "r", right)];
}
function edited(decisions: readonly Decision[], edit: Decision): Decision[] {
  const after = decisions.map((decision) => (decision.id === edit.id ? edit : decision));
  const { changed, gone } = picturesAlong(episode, decisions, after);
  const next = after
    .filter(({ id }) => !gone.includes(id))
    .map((decision) => changed.find(({ id }) => id === decision.id) ?? decision);
  return parseDecisions(next, episode);
}

describe("two clips of one share", () => {
  const anEdge = fc.integer({ min: 700, max: 3300 });
  const aTrim = fc.uniqueArray(anEdge, { minLength: 2, maxLength: 2 }).map((edges) => {
    const [start, end] = edges.toSorted((a, b) => a - b) as [number, number];
    return { start, end };
  });

  test.prop([aTrim, fc.array(aTrim, { minLength: 1, maxLength: 5 })])(
    "each keeps its own view however the cut between them is trimmed or moved",
    (first, trims) => {
      let now = placed(cut("c", first.start, first.end));
      for (const { start, end } of trims) {
        now = edited(now, cut("c", start, end));
        const seen = zooms(episode, now);
        for (let frame = 500; frame < 3500; frame += 1)
          expect(seen.get(frame)).toBe(frame < start ? 2 : frame < end ? undefined : 3);
      }
    },
  );

  test.prop([anEdge, fc.array(anEdge, { minLength: 1, maxLength: 5 })])(
    "and however the bumper between them is moved",
    (first, places) => {
      const video = media("/bumper.mp4", 100);
      let now = placed(segment("s", first, { video }));
      for (const at of places) {
        now = edited(now, segment("s", at, { video }));
        const seen = zooms(episode, now);
        for (let frame = 500; frame < 3500; frame += 1)
          expect(seen.get(frame)).toBe(frame < at ? 2 : 3);
      }
    },
  );

  it("leaves one view when a bumper is moved past the end of the share", () => {
    const now = placed(segment("s", 2000));
    const after = now.map((d) => (d.id === "s" ? segment("s", 3800) : d));
    const { changed, gone } = picturesAlong(episode, now, after);
    expect(gone).toEqual(["r"]);
    // No further than the share is recorded.
    expect(changed.map(({ id, range }) => [id, range])).toEqual([["l", { start: 500, end: 3500 }]]);
  });

  it("leaves a picture decision that is no share where it was marked", () => {
    const alone = picture("p", 800, 1000, { kind: "single", host: "ian" });
    const now = [show(0, 4000), segment("s", 1000), alone];
    const after = [show(0, 4000), segment("s", 1200), alone];
    expect(picturesAlong(episode, now, after)).toEqual({ changed: [], gone: [] });
  });

  it("follows a cut that becomes part of another", () => {
    const now = placed(cut("c", 1000, 1100));
    const wide = cut("wide", 1080, 1500);
    const after = [...now.filter(({ id }) => id !== "c"), wide];
    expect(picturesAlong(episode, now, after).changed[0]?.range).toEqual({ start: 500, end: 1290 });
  });
});

it("has the clips in the order of the recording, whichever decision is first", () => {
  const wide = picture("wide", 0, 2000, left);
  const decisions = [show(1000, 2000), coldOpen(0, 1000), wide];
  expect(partForClip(decisions, wide, 500)).toEqual({ start: 0, end: 1000 });
  expect(partForClip(decisions, wide, 1500)).toEqual({ start: 1000, end: 2000 });
});

it("gives one clip its own part of a decision that shows in several", () => {
  const wide = picture("wide", 500, 3500, left);
  const decisions = [show(0, 4000), cut("a", 1000, 1100), segment("s", 2000), wide];
  expect(clipsIn(decisions, wide)).toBe(3);
  expect(partForClip(decisions, wide, 700)).toEqual({ start: 500, end: 1050 });
  expect(partForClip(decisions, wide, 1500)).toEqual({ start: 1050, end: 2000 });
  expect(partForClip(decisions, wide, 3000)).toEqual({ start: 2000, end: 3500 });
  // One that goes on only into what the cut removed has nothing to leave behind there.
  const alone = picture("alone", 1090, 1900, left);
  expect(clipsIn(decisions, alone)).toBe(1);
  expect(partForClip(decisions, alone, 1500)).toEqual(alone.range);
  expect(clipAt(decisions, 1050)).toBeUndefined();
});
