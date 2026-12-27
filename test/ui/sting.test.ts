// Re-derive the show after moving the sting: the music file's ending must start at the playhead.
import { fc, test } from "@fast-check/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { derive } from "../../src/core/derive.ts";
import {
  MUSIC_HEAD_FRAMES_DEFAULT,
  MUSIC_HEAD_FRAMES_MIN,
  MUSIC_HEAD_START,
  MUSIC_STING_FRAMES,
  MUSIC_STING_START,
} from "../../src/core/rules.ts";
import { timecode } from "../../src/core/time.ts";
import type { Decision, SegmentDecision } from "../../src/core/types.ts";
import { inspector } from "../../src/ui/inspector.ts";
import { moveSting, stingAt, stingMoves } from "../../src/ui/sting.ts";
import { tracks } from "../../src/ui/tracks.ts";
import { audition, defaultRoll } from "../../src/ui/view.ts";
import { closing, cut, episodeOf, media, segment, show, voiceOver } from "../core/scenario.ts";
import { stage } from "./stage.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const episode = episodeOf([{ frames: 9000 }]);
const main = show(200, 9000);
const join = cut("skip", 320, 400);
const video = media("/bumper.mp4", 192);
const first = segment("First", 450, { video });
const second = segment("Second", 910, { video });
const empty = segment("Empty", 1200);
const last = closing({ video });
const max = episode.assets.transitionMusic.frames - MUSIC_HEAD_START;
function screen(...decisions: Decision[]) {
  return {
    revision: 1,
    undo: {},
    episode: {
      number: episode.number,
      frames: episode.frames,
      parts: episode.parts.map(({ id, offset, frames, claps }) => ({
        id,
        offset,
        frames,
        claps,
        shares: [],
        bleeps: [],
      })),
    },
    decisions,
    timeline: derive(episode, decisions),
  };
}

test.prop([
  fc.integer({ min: MUSIC_HEAD_FRAMES_MIN, max }),
  fc.integer({ min: 400, max: 2000 }),
  fc.string(),
  fc.boolean(),
])(
  "every legal sting lands exactly at the playhead without editing anything else",
  (by, at, prompt, recorded) => {
    const bumper = segment("Topic", at, {
      video: { ...video, frames: max + 1 },
      musicHeadFrames:
        by === MUSIC_HEAD_FRAMES_DEFAULT ? MUSIC_HEAD_FRAMES_MIN : MUSIC_HEAD_FRAMES_DEFAULT,
      stillPrompt: prompt,
      motionPrompt: "Pan left",
      voiceOver: recorded ? voiceOver(media("/take.wav", 220, "audio")) : null,
    });
    const before = structuredClone(bumper);
    const state = screen(main, join, bumper);
    const frame = state.timeline.shots.find((s) => s.decision === bumper.id)!.out.start + by;
    const next = stingAt(state, bumper, frame);
    if (typeof next === "string") throw Error(next);
    const after = derive(episode, [main, join, next]);
    const sting = after.sounds.find((s) => s.role === "sting");
    expect(sting?.source.start).toBe(MUSIC_STING_START);
    expect(sting?.out.start).toBe(frame);
    expect({
      ...next,
      slot: { ...next.slot, musicHeadFrames: before.slot.musicHeadFrames },
    }).toEqual(before);
    expect(bumper).toEqual(before);
  },
);

const state = screen(main, join, first, second, empty, last);
const start = state.timeline.shots.find((s) => s.decision === second.id)!.out.start;
it("prefers the bumper under the playhead to the selected bumper", () => {
  expect(stingAt(state, first, start + 140)).toEqual({
    ...second,
    slot: { ...second.slot, musicHeadFrames: 140 },
  });
});
it("on the first frame refuses an early sting rather than moving the selected bumper's sting", () => {
  expect(stingAt(state, first, start)).toMatch(/sting.*00:04:00/i);
});
it("uses the selection past the picture, with the first frame after it outside the bumper", () => {
  const end = start + video.frames;
  expect(stingAt(state, second, end + 50)).toMatchObject({
    id: second.id,
    slot: { musicHeadFrames: 242 },
  });
  expect(stingAt(state, main, end)).toMatch(/bumper/i);
});
it("reaches the last frame of the selected sting but not the voice beyond it or an earlier gap", () => {
  const longTake = segment(second.id, second.at, {
    video,
    voiceOver: voiceOver(media("/take.wav", 600, "audio")),
  });
  const screenWithTake = screen(main, join, first, longTake);
  const end = MUSIC_HEAD_FRAMES_DEFAULT + MUSIC_STING_FRAMES;
  expect(stingAt(screenWithTake, longTake, start + end - 1)).toMatchObject({
    slot: { musicHeadFrames: end - 1 },
  });
  for (const by of [end, 2 * 60 * 24, -1])
    expect
      .soft(stingAt(screenWithTake, longTake, start + by))
      .toMatch(/move the playhead into the bumper/i);
});
it("accepts the minimum and explains the time limit one frame earlier", () => {
  expect(stingAt(state, main, start + MUSIC_HEAD_FRAMES_MIN)).toMatchObject({
    slot: { musicHeadFrames: MUSIC_HEAD_FRAMES_MIN },
  });
  expect(stingAt(state, main, start + MUSIC_HEAD_FRAMES_MIN - 1)).toMatch(/sting.*00:04:00/i);
});
it("can use the last frame in the file but not one more", () => {
  const late = segment(second.id, second.at, { video, musicHeadFrames: max - 1 });
  const screenWithLateSting = screen(main, join, first, late);
  expect(stingAt(screenWithLateSting, late, start + max)).toMatchObject({
    slot: { musicHeadFrames: max },
  });
  const why = stingAt(screenWithLateSting, late, start + max + 1);
  expect(why).toMatch(/first part/i);
  expect(why).toContain(timecode(max));
});
it("does not submit a second change for a sting already here", () => {
  expect(stingAt(state, first, start + second.slot.musicHeadFrames)).toMatch(/already/i);
});
it("names the first part and the sting, whose row is after the audio and before the voice-over", () => {
  const blocks = tracks(state).music.filter((b) => b.decision === first.id);
  expect(blocks.map((b) => b.label)).toEqual(["First part", "Sting"]);
  const html = inspector(state, first);
  const order = ['data-field="ian-out"', 'data-field="sting"', "Place at timeline", 'id="voice"'];
  const places = order.map((text) => html.indexOf(text));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  // Where it is reads as a time into the bumper, as the other positions do.
  expect(html).toContain(`value="${timecode(first.slot.musicHeadFrames)}"`);
});
it("plays around a bumper through its sting, even one well after a bumper without a voice-over", () => {
  const late = segment("Late", 450, { video, musicHeadFrames: 500 });
  const screenWithSting = screen(main, late);
  const head = screenWithSting.timeline.sounds.find((s) => s.role === "music");
  const sting = screenWithSting.timeline.sounds.find((s) => s.role === "sting");
  const span = audition(screenWithSting, late, "around", defaultRoll)!;
  expect(span.start).toBe(head!.out.start - defaultRoll.before);
  expect(span.end).toBe(sting!.out.end);
});
it("labels, moves and plays around the two music roles independently of file offsets", () => {
  const late = segment("Late", 450, { video, musicHeadFrames: 500 });
  const screenWithSting = screen(main, late);
  const sounds = screenWithSting.timeline.sounds.map((s) =>
    s.decision === late.id ? { ...s, source: { ...s.source, start: 0 } } : s,
  );
  const moved = { ...screenWithSting, timeline: { ...screenWithSting.timeline, sounds } };
  const blocks = tracks(moved).music.filter((b) => b.decision === late.id);
  expect(blocks.map((b) => b.label)).toEqual(["First part", "Sting"]);
  const at = blocks[0]!.out.start + 400;
  expect(stingAt(moved, late, at)).toMatchObject({ slot: { musicHeadFrames: 400 } });
  expect(audition(moved, late, "around", defaultRoll)!.end).toBe(blocks[1]!.out.end);
});
it("requires a bumper, not an empty slot, a closing video or the opening", () => {
  expect(stingAt(state, empty, 0)).toMatch(/bumper/i);
  expect(stingAt(state, last, state.timeline.frames - 1)).toMatch(/bumper/i);
  expect(stingAt(state, main, start - 1)).toMatch(/bumper/i);
});

// Drive the save callback as the page does: the show changes, then the passes are revised.
async function stingDesk() {
  const { preview, hearing, world, reach, settle } = await stage();
  world.state = state;
  world.selected = first;
  hearing.revise(false);
  preview.seek(start + 180);
  await settle();
  const save = vi.fn(async (next: SegmentDecision) => {
    world.state = { ...screen(main, join, first, next, empty, last), revision: 2 };
    hearing.revise(true);
    return next;
  });
  const actions = {
    preview,
    selected: () => world.selected,
    state: () => world.state,
    busy: () => false,
    save,
    notify: (message: string) => world.notes.push(message),
  };
  return { actions, world, reach, settle };
}

it("saves the bumper in view once, says where its sting is, and plays nothing", async () => {
  const { actions, world, settle } = await stingDesk();
  await moveSting(actions);
  await settle();
  expect(actions.save).toHaveBeenCalledExactlyOnceWith({
    ...second,
    slot: { ...second.slot, musicHeadFrames: 180 },
  });
  expect(world.notes).toEqual(["Sting at 00:07:12 into the bumper."]);
  expect(actions.preview.frame()).toBe(start + 180);
  expect(actions.preview.rate).toBe(0);
});

it("explains an out-of-reach H without saving or starting playback", async () => {
  const { actions, world } = await stingDesk();
  actions.preview.seek(start + 300);
  await moveSting(actions);
  expect(actions.save).not.toHaveBeenCalled();
  expect(world.notes).toEqual(["Move the playhead into the bumper."]);
  expect(actions.preview.rate).toBe(0);
});

it("says nothing and plays nothing when the save is refused", async () => {
  const { actions, world } = await stingDesk();
  await moveSting({ ...actions, save: async () => undefined });
  expect(world.notes).toEqual([]);
  expect(actions.preview.rate).toBe(0);
});

it.each(["recording", "selection", "revision"])(
  "says nothing and plays nothing after a change during save: %s",
  async (change) => {
    const { actions, world } = await stingDesk();
    let busy = false;
    await moveSting({
      ...actions,
      busy: () => busy,
      async save(next) {
        await actions.save(next);
        if (change === "recording") busy = true;
        if (change === "selection") world.selected = main;
        if (change === "revision") world.state = { ...state, revision: 3 };
        return next;
      },
    });
    expect(world.notes).toEqual([]);
    expect(actions.preview.rate).toBe(0);
  },
);

it("a loop that runs goes on from the top when the sting moves, through the sting's new place", async () => {
  const { preview, hearing, world, reach, settle } = await stage({
    transitionRoll: { before: 1, after: 2 },
  });
  const bumper = segment(second.id, second.at, {
    video,
    voiceOver: voiceOver(media("/voice.wav", 100, "audio")),
    musicHeadFrames: 300,
  });
  world.state = screen(main, join, first, bumper);
  world.selected = bumper;
  hearing.revise(false);
  hearing.transition(true);
  await settle();
  expect(preview.frame()).toBe(start - 24);
  await reach(start + 350);
  expect(preview.frame()).toBe(start + 350);
  await moveSting({
    preview,
    selected: () => world.selected,
    state: () => world.state,
    busy: () => false,
    notify: (message) => world.notes.push(message),
    async save(next) {
      world.state = { ...screen(main, join, first, next), revision: 2 };
      world.selected = next;
      hearing.revise(true);
      return next;
    },
  });
  await settle();
  expect(preview.rate).toBe(1);
  expect(preview.frame()).toBe(start - 24);
  const end = start + 350 + MUSIC_STING_FRAMES;
  await reach(end - 1);
  expect(preview.frame()).toBe(end - 1);
  await reach(end);
  expect(preview.looping).toBe(true);
  expect(preview.frame()).toBe(start - 24);
});

/** The sting's row over a show that is derived again at each save. */
function row(selected: SegmentDecision, at = start) {
  vi.useFakeTimers();
  const world = { state, selected, frame: at, busy: false, saving: false };
  const saves: SegmentDecision[] = [];
  const notes: string[] = [];
  const moves = stingMoves({
    preview: {
      get state() {
        return world.state;
      },
      frame: () => world.frame,
    },
    selected: () => world.selected,
    state: () => world.state,
    busy: () => world.busy,
    changed() {},
    notify: (text) => notes.push(text),
    async save(next) {
      if (world.saving) return "busy";
      saves.push(next);
      const decisions = world.state.decisions.map((d) => (d.id === next.id ? next : d));
      world.state = { ...screen(...decisions), revision: world.state.revision + 1 };
      world.selected = next;
      return next;
    },
  });
  const saved = () => vi.advanceTimersByTimeAsync(500);
  return { world, saves, notes, moves, saved };
}
afterEach(() => vi.useRealTimers());

it("places the selected bumper's sting at the playhead, and nothing else of it", async () => {
  const { moves, saves, notes, saved } = row(second, start + 150);
  moves.place(second);
  await saved();
  expect(saves).toEqual([{ ...second, slot: { ...second.slot, musicHeadFrames: 150 } }]);
  expect(notes).toEqual([]);
});
it("does not move a sting to a playhead that is in another bumper, or in none", async () => {
  const { moves, saves, notes, world, saved } = row(first, start + 150);
  moves.place(first);
  world.frame = 0;
  moves.place(first);
  await saved();
  expect(saves).toEqual([]);
  expect(notes).toEqual([
    "Move the playhead into this bumper.",
    "Move the playhead into this bumper.",
  ]);
});
it("says why a segment without a bumper has no place for its sting", () => {
  const { moves, notes } = row(empty);
  moves.place(empty);
  expect(notes).toEqual([expect.stringMatching(/no bumper/)]);
});
it("saves a row of clicks once, also when another change is being saved", async () => {
  const { moves, saves, world, saved } = row(second);
  const from = second.slot.musicHeadFrames;
  world.saving = true;
  for (const by of [5, 5, -1]) moves.to(second, moves.frames(second) + by);
  expect(moves.frames(second)).toBe(from + 9);
  await saved();
  expect(saves).toEqual([]);
  world.saving = false;
  await saved();
  expect(saves.map((d) => d.slot.musicHeadFrames)).toEqual([from + 9]);
  expect(moves.pending()).toBe(false);
});
it("keeps the sting within the music, and still while a voice-over records", async () => {
  const { moves, saves, notes, world, saved } = row(second);
  moves.to(second, MUSIC_HEAD_FRAMES_MIN - 1);
  moves.to(second, max + 1);
  world.busy = true;
  moves.to(second, MUSIC_HEAD_FRAMES_MIN);
  await saved();
  expect(saves).toEqual([]);
  expect(notes).toEqual([
    expect.stringMatching(/at least/),
    expect.stringMatching(/first part/),
    expect.stringMatching(/recording/),
  ]);
});
it("gives up a move of a sting that was moved elsewhere meanwhile", async () => {
  const { moves, saves, notes, world, saved } = row(second);
  moves.to(second, 200);
  const other = { ...second, slot: { ...second.slot, musicHeadFrames: 180 } };
  world.state = screen(main, join, first, other, empty, last);
  await saved();
  expect(saves).toEqual([]);
  expect(notes).toEqual([expect.stringMatching(/moved meanwhile/)]);
});
