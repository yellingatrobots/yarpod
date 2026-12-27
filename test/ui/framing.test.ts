// Goal: placing a share changes only its view, saves a drag as one change, and gives way to
// what was changed meanwhile.
// Method: the moves with a stand-in save, and the inspector's markup.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { plainShare, withView } from "../../src/core/share.ts";
import type { Decision, PictureDecision } from "../../src/core/types.ts";
import { framingMoves, framingRows, shareFrameAt, shareOf } from "../../src/ui/framing.ts";
import { inspector } from "../../src/ui/inspector.ts";
import { chunkKey, reposition, type State } from "../../src/ui/timeline.ts";
import { openingPlace } from "../../src/ui/watch.ts";
import { ordered } from "../../src/ui/view.ts";
import { coldOpen, episodeOf, opening, picture, show } from "../core/scenario.ts";

const recording = episodeOf([
  { frames: 1000 },
  { frames: 2000, shares: [[{ start: 500, end: 1500 }]] },
]);
function screen(...decisions: Decision[]): State {
  return {
    revision: 1,
    undo: {},
    episode: {
      number: recording.number,
      frames: recording.frames,
      parts: recording.parts.map((part) => ({
        ...part,
        shares: part.shares.map((share) => ({ ...share, width: 1920, height: 970 })),
        bleeps: [],
      })),
    },
    decisions,
    timeline: derive(recording, decisions),
  };
}
const share = plainShare("screenshare1");
const placed = { ...picture("p", 1500, 2500, share), covers: true } as const;
type Placed = Parameters<ReturnType<typeof framingMoves>["to"]>[0];

function desk() {
  const world = { state: screen(show(0, 3000), placed), saves: [] as PictureDecision[] };
  const notes: string[] = [];
  const now = () => world.state.decisions.find((d) => d.id === "p") as Placed;
  const moves = framingMoves({
    selected: now,
    state: () => world.state,
    async save(next) {
      world.saves.push(next);
      world.state = screen(show(0, 3000), next);
      return next;
    },
    notify: (note) => notes.push(note),
    changed: () => {},
  });
  return { world, notes, moves, now };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("saves a drag as one change, of the view alone", async () => {
  const { world, moves, now } = desk();
  for (let step = 1; step <= 10; step += 1)
    moves.to(now(), { zoom: 1, x: 0.5 - step / 50, y: 0.5 });
  expect(moves.view(now())).toEqual({ zoom: 1, x: 0.3, y: 0.5 });
  expect(world.saves).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.saves).toEqual([
    { ...placed, layout: withView(share, { zoom: 1, x: 0.3, y: 0.5 }) },
  ]);
  expect(moves.pending()).toBe(false);
});

it("gives a move up when the share was moved meanwhile, and says so", async () => {
  const { world, notes, moves, now } = desk();
  moves.to(now(), { zoom: 2, x: 0.5, y: 0.5 });
  const other = { ...placed, layout: withView(share, { zoom: 3, x: 0, y: 0 }) };
  world.state = screen(show(0, 3000), other);
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.saves).toEqual([]);
  expect(notes).toEqual(["The share was placed another way meanwhile. This move was given up."]);
});

it("does not carry a move over to another preset, whose zoom means something else", async () => {
  const { world, notes, moves, now } = desk();
  moves.to(now(), { zoom: 0.9, x: 0.5, y: 0.5 });
  world.state = screen(show(0, 3000), { ...placed, layout: { ...share, preset: "rail" } });
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.saves).toEqual([]);
  expect(notes).toHaveLength(1);
});

it("saves nothing while the pointer has the share, however long it rests", async () => {
  const { world, moves, now } = desk();
  moves.to(now(), { zoom: 1, x: 0.4, y: 0.5 }, true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(world.saves).toEqual([]);
  moves.to(now(), { zoom: 1, x: 0.3, y: 0.5 }, true);
  moves.letGo();
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.saves).toHaveLength(1);
});

it("says whether what waited was saved", async () => {
  const { world, moves, now } = desk();
  moves.to(now(), { zoom: 2, x: 0.5, y: 0.5 }, true);
  const saved = moves.drain();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await saved).toBe(true);
  expect(world.saves).toHaveLength(1);
  moves.to(now(), { zoom: 3, x: 0.5, y: 0.5 });
  world.state = screen(show(0, 3000), placed);
  const refused = moves.drain();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await refused).toBe(false);
  expect(moves.pending()).toBe(false);
});

it("fetches only the chunks with the sign when the name changes", () => {
  const named = (title: string) => screen(show(0, 3000), opening("coding", title)).timeline;
  const changed = Array.from({ length: 20 }, (_, n) => n).filter(
    (n) => chunkKey(named("One"), "video", n) !== chunkKey(named("Two"), "video", n),
  );
  // Frames 466 to 636, in chunks of 48.
  expect(changed).toEqual([9, 10, 11, 12, 13]);
});

it("keeps what else was changed of the decision before the move was saved", async () => {
  const { world, moves, now } = desk();
  moves.to(now(), { zoom: 2, x: 0.5, y: 0.5 });
  world.state = screen(show(0, 3000), { ...placed, range: { start: 1600, end: 2400 } });
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.saves[0]?.range).toEqual({ start: 1600, end: 2400 });
});

it("asks for the frame of the share's own recording that is on the monitor", () => {
  const state = screen(show(100, 3000), placed);
  const out = 417 + (1500 - 100) + 40;
  expect(shareFrameAt(state, placed, out)).toEqual({
    part: "pt2",
    share: "screenshare1",
    frame: 540,
  });
  expect(shareFrameAt(state, placed, out - 41)).toBeNull();
  expect(shareOf(state, placed as Placed)).toMatchObject({ width: 1920, height: 970 });
});

it("has the rows of a share in its inspector, and of nothing else", () => {
  const state = screen(show(0, 3000), placed);
  expect(framingRows(state, placed)).toContain('name="zoom"');
  expect(framingRows(state, picture("p", 1500, 2500, { kind: "twoUp" }))).toBe("");
  expect(inspector(state, placed)).toMatch(/name="covers" checked/);
});

it("offers the opening where it plays until there is a decision about it", () => {
  const plain = screen(coldOpen(0, 300), show(300, 3000), placed);
  const place = openingPlace(plain, ordered(plain));
  expect(ordered(plain)[place - 1]?.kind).toBe("coldOpen");
  const chosen = screen(coldOpen(0, 300), show(300, 3000), opening("coding", "<Name>"));
  expect(openingPlace(chosen, ordered(chosen))).toBe(-1);
  expect(ordered(chosen).map(({ kind }) => kind)).toEqual(["coldOpen", "opening", "show"]);
  const markup = inspector(chosen, opening("coding", '"<Name>'));
  expect(markup).toContain('value="&quot;&lt;Name&gt;"');
  // A second into the sign: 300 + 466 + 24.
  expect(markup).toContain('data-act="seek" data-id="790"');
});

it("stays in the opening when other credits are chosen", () => {
  const before = screen(coldOpen(0, 300), show(300, 3000));
  const after = screen(coldOpen(0, 300), show(300, 3000), opening("coding"));
  expect(reposition(before, after, 310)).toBe(310);
  expect(reposition(after, before, 300 + 600)).toBe(300 + 416);
  expect(reposition(before, after, 300 + 417 + 50)).toBe(300 + 647 + 50);
});
