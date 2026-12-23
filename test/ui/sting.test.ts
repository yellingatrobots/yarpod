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
import { moveSting, stingAt, stingReplay } from "../../src/ui/sting.ts";
import { tracks } from "../../src/ui/tracks.ts";
import { defaultRoll } from "../../src/ui/view.ts";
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
it("names the first part, the sting and its position in frames", () => {
  const blocks = tracks(state).music.filter((b) => b.decision === first.id);
  expect(blocks.map((b) => b.label)).toEqual(["First part", "Sting"]);
  expect(inspector(state, first)).toContain("Sting · frames into bumper");
});
it("replays through the sting even when it comes well after a bumper without a voice-over", () => {
  const late = segment("Late", 450, { video, musicHeadFrames: 500 });
  const screenWithSting = screen(main, late);
  const head = screenWithSting.timeline.sounds.find((s) => s.role === "music");
  const sting = screenWithSting.timeline.sounds.find((s) => s.role === "sting");
  const replay = stingReplay(screenWithSting, late, defaultRoll);
  expect(replay.start).toBe(head!.out.start - defaultRoll.before);
  expect(replay.end).toBeGreaterThanOrEqual(sting!.out.end);
});
it("labels, moves and replays the two music roles independently of file offsets", () => {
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
  expect(stingReplay(moved, late, defaultRoll).end).toBe(blocks[1]!.out.end);
});
it("requires a bumper, not an empty slot, a closing video or the opening", () => {
  expect(stingAt(state, empty, 0)).toMatch(/bumper/i);
  expect(stingAt(state, last, state.timeline.frames - 1)).toMatch(/bumper/i);
  expect(stingAt(state, main, start - 1)).toMatch(/bumper/i);
});

// Drive the save callback and play the revised timeline, not a reconstruction of its span.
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
    replay: hearing.replaySting,
  };
  return { actions, world, reach, settle };
}

it("saves the bumper in view once and stops on the last frame of its revised sting", async () => {
  const { actions, world, reach, settle } = await stingDesk();
  await moveSting(actions);
  await settle();
  expect(actions.save).toHaveBeenCalledExactlyOnceWith({
    ...second,
    slot: { ...second.slot, musicHeadFrames: 180 },
  });
  expect(world.notes).toEqual(["Sting at 00:07:12 into the bumper."]);
  expect(actions.preview.frame()).toBe(start - defaultRoll.before);
  expect(actions.preview.rate).toBe(1);
  const end = start + 180 + MUSIC_STING_FRAMES;
  await reach(end - 1);
  expect(actions.preview.rate).toBe(1);
  await reach(end);
  expect(actions.preview.rate).toBe(0);
  expect(actions.preview.frame()).toBe(end - 1);
});

it("explains an out-of-reach H without saving or starting playback", async () => {
  const { actions, world } = await stingDesk();
  actions.preview.seek(start + 300);
  await moveSting(actions);
  expect(actions.save).not.toHaveBeenCalled();
  expect(world.notes).toEqual(["Move the playhead into the bumper."]);
  expect(actions.preview.rate).toBe(0);
});

it.each(["refusal", "recording", "selection", "revision"])(
  "does not replay a sting after a change during save: %s",
  async (change) => {
    const { actions, world } = await stingDesk();
    let busy = false;
    await moveSting({
      ...actions,
      busy: () => busy,
      async save(next) {
        if (change === "refusal") return undefined;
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

it("replaySting replaces a looping transition with a loop through the full sting", async () => {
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
  hearing.replaySting(bumper);
  await settle();
  expect(world.ended).toBe(1);
  expect(preview.frame()).toBe(start - 24);
  const end = start + 300 + MUSIC_STING_FRAMES;
  await reach(end - 1);
  expect(preview.frame()).toBe(end - 1);
  await reach(end);
  expect(preview.looping).toBe(true);
  expect(preview.frame()).toBe(start - 24);
});
