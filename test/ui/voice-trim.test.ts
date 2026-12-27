// Exercise a sequence on the recording and output clocks, then drive the actual key map against a delayed save.
import { fc, test } from "@fast-check/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { range } from "../../src/core/time.ts";
import type { Decision, VoiceOver } from "../../src/core/types.ts";
import { keyAction, trimFocus } from "../../src/ui/keys.ts";
import { audition } from "../../src/ui/view.ts";
import { moveVoice, voiceMoves, type Slotted } from "../../src/ui/voice-trim.ts";
import { closing, media, segment, voiceOver } from "../core/scenario.ts";
import { show, stage } from "./stage.ts";

const take = voiceOver(media("/raw.wav", 120, "audio"), { range: range(20, 100) });
const bumper = segment("topic", 300, { video: media("/clip.mp4", 48), voiceOver: take });
const edits = fc.array(
  fc.record({
    part: fc.constantFrom("In", "Out", "Position"),
    by: fc.integer({ min: -240, max: 240 }),
  }),
  { minLength: 1, maxLength: 50 },
);
test.prop([edits])(
  "no sequence empties the take, exceeds the recording or starts before the slot",
  (steps) => {
    let now = take;
    for (const step of steps) {
      now = moveVoice(now, step);
      expect(now.range.start).toBeGreaterThanOrEqual(0);
      expect(now.range.end).toBeGreaterThan(now.range.start);
      expect(now.range.end).toBeLessThanOrEqual(now.recorded.frames);
      expect(now.offset).toBeGreaterThanOrEqual(0);
    }
  },
);
test.prop([edits])(
  "In leaves each retained frame in place and Position changes nothing but offset",
  (steps) => {
    let now = take;
    for (const step of steps) {
      const next = moveVoice(now, step);
      if (step.part === "In") {
        expect(next.range.end).toBe(now.range.end);
        for (
          let frame = Math.max(now.range.start, next.range.start);
          frame < now.range.end;
          frame++
        )
          expect(next.offset + frame - next.range.start).toBe(now.offset + frame - now.range.start);
      }
      if (step.part === "Position")
        expect(next).toEqual({ ...now, offset: Math.max(0, now.offset + step.by) });
      now = next;
    }
  },
);
it("stops In at the slot or last heard frame, Out at In + 1 or the recording end", () => {
  expect(moveVoice(take, { part: "In", by: -40 })).toMatchObject({
    offset: 0,
    range: range(12, 100),
  });
  expect(moveVoice(take, { part: "In", by: 100 })).toMatchObject({
    offset: 87,
    range: range(99, 100),
  });
  expect(moveVoice(take, { part: "Out", by: -200 }).range).toEqual(range(20, 21));
  expect(moveVoice(take, { part: "Out", by: 50 }).range).toEqual(range(20, 120));
});

const screen = {
  ...show,
  decisions: [bumper],
  timeline: {
    ...show.timeline,
    frames: 500,
    markers: [{ decision: bumper.id, out: 100, kind: bumper.kind }],
  },
};
it("auditions through the later of picture and voice, within the show, including a stock closing", () => {
  expect(audition(screen, bumper)).toEqual(range(52, 236));
  expect(
    audition(screen, segment(bumper.id, 300, { ...bumper.slot, video: media("/long.mp4", 200) })),
  ).toEqual(range(52, 348));
  const ending = { ...screen, timeline: { ...screen.timeline, frames: 395 } };
  expect(audition(ending, closing({ voiceOver: take }, bumper.id))).toEqual(range(52, 395));
  expect(audition({ ...screen, timeline: { ...screen.timeline, frames: 150 } }, bumper)).toEqual(
    range(52, 150),
  );
});

it("stops a transition after the voice, repeats it on Loop, and returns to the show on Esc", async () => {
  const { hearing, preview, world, settle, reach } = await stage();
  world.state = { ...screen, revision: 2 };
  world.selected = bumper;
  hearing.revise(false);
  hearing.transition();
  await settle();
  expect(preview.frame()).toBe(52);
  expect(preview.rate).toBe(1);
  await reach(236);
  expect(preview.frame()).toBe(235);
  expect(preview.rate).toBe(0);
  hearing.transition(true);
  await settle();
  await reach(236);
  expect(preview.frame()).toBe(52);
  expect(preview.looping).toBe(true);
  expect(hearing.leave()).toBe(true);
  expect(preview.looping).toBe(false);
  preview.toggle();
  await reach(240);
  expect(preview.rate).toBe(1);
});
it("uses transition rolls instead of the saved ten-second cut handles", async () => {
  const { hearing, preview, world, settle, reach } = await stage({
    cutRoll: { before: 10, after: 10 },
    transitionRoll: { before: 0.5, after: 1 },
  });
  world.state = { ...screen, revision: 2 };
  world.selected = bumper;
  hearing.revise(false);
  hearing.transition();
  await settle();
  expect(preview.frame()).toBe(88);
  await reach(212);
  expect(preview.frame()).toBe(211);
  expect(preview.rate).toBe(0);
});
function desk() {
  vi.useFakeTimers();
  const writes: Slotted[] = [];
  const messages: string[] = [];
  const world: { selected: Slotted; frame: number; refuse: boolean; busy: boolean } = {
    selected: bumper,
    frame: 115,
    refuse: false,
    busy: false,
  };
  const moves = voiceMoves({
    focus: trimFocus(),
    selected: () => world.selected,
    state: () => ({ ...screen, decisions: [world.selected] }),
    frame: () => world.frame,
    changed() {},
    notify: (text) => messages.push(text),
    async save(d): Promise<Decision | "busy" | undefined> {
      if (world.busy) return "busy";
      writes.push(d);
      if (world.refuse) {
        messages.push("Stale revision");
        return undefined;
      }
      // A simultaneous job can deliver a new revision after the move was accepted.
      world.selected = { ...d };
      return d;
    },
  });
  moves.select(world.selected);
  return { world, writes, messages, moves };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("gathers real trim actions through the repeat delay, keeping the latest Finalize result", async () => {
  const { world, writes, moves } = desk();
  const held = "arrowright";
  for (let i = 0; i < 4; i++) {
    moves.key(keyAction(held, { altKey: true, shiftKey: true })!, held);
    await vi.advanceTimersByTimeAsync(i ? 35 : 1000);
  }
  expect(writes).toEqual([]);
  const finalized = { ...take.recorded, path: "/done.wav" };
  world.selected = { ...bumper, slot: { ...bumper.slot, voiceOver: { ...take, finalized } } };
  moves.release("alt");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes.map((d) => d.slot.voiceOver)).toEqual([
    { ...take, finalized, range: range(40, 100), offset: 28 },
  ]);
});
it("E sets In, Out and Position to the playhead with T, and Alt+Left steps back", async () => {
  const { world, writes, moves } = desk();
  const place = async () => {
    moves.key(keyAction("e")!);
    await vi.advanceTimersByTimeAsync(500);
  };
  await place();
  moves.key(keyAction("t")!);
  world.frame = 150;
  await place();
  moves.key(keyAction("t")!);
  world.frame = 103;
  await place();
  moves.key(keyAction("arrowleft", { altKey: true })!, "arrowleft");
  moves.release("arrowleft");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes.map((d) => d.slot.voiceOver)).toEqual([
    { ...take, range: range(27, 100), offset: 15 },
    { ...take, range: range(27, 62), offset: 15 },
    { ...take, range: range(27, 62), offset: 3 },
    { ...take, range: range(27, 62), offset: 2 },
  ]);
});
it("reports full and partial clamps at the slot, the recording and the other edge", () => {
  const { moves, messages } = desk();
  moves.pick("Position");
  moves.key("trim-back-five");
  expect(messages).toEqual([]);
  moves.key("trim-back-five");
  expect(moves.draft?.take.offset).toBe(0);
  expect(messages.pop()).toMatch(/slot/i);
  moves.pick("In");
  moves.key("trim-back");
  expect(messages.pop()).toMatch(/slot/i);
  moves.pick("Out");
  for (let i = 0; i < 5; i++) moves.key("trim-forward-five");
  expect(messages.pop()).toMatch(/recording/i);
  for (let i = 0; i < 20; i++) moves.key("trim-back-five");
  expect(messages.pop()).toMatch(/after In/i);
});
it("E at or after Out cannot shorten the take or disturb a pending In", async () => {
  const { moves, world, messages, writes } = desk();
  world.frame = 188;
  moves.key("extend");
  expect(moves.draft).toBeUndefined();
  expect(messages.pop()).toMatch(/before Out/i);
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([]);
  moves.key("trim-forward");
  world.frame++;
  moves.key("extend");
  expect(messages.pop()).toMatch(/before Out/i);
  await vi.advanceTimersByTimeAsync(500);
  expect(writes.map((d) => d.slot.voiceOver?.range)).toEqual([range(21, 100)]);
});
it("E at or before In cannot shorten the take or disturb a pending Out", async () => {
  const { moves, world, messages, writes } = desk();
  moves.pick("Out");
  world.frame = 108;
  moves.key("extend");
  expect(moves.draft).toBeUndefined();
  expect(messages.pop()).toMatch(/after In/i);
  moves.key("trim-back");
  world.frame--;
  moves.key("extend");
  expect(messages.pop()).toMatch(/after In/i);
  await vi.advanceTimersByTimeAsync(500);
  expect(writes.map((d) => d.slot.voiceOver?.range)).toEqual([range(20, 99)]);
});
it("keeps a recorded draft while busy and saves the accumulated move just once", async () => {
  const { moves, world, writes } = desk();
  world.busy = true;
  moves.key("trim-forward");
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual([]);
  const base: VoiceOver = moves.draft!.base.slot.voiceOver;
  expect(base).toEqual(take);
  moves.key("trim-forward");
  world.busy = false;
  await vi.advanceTimersByTimeAsync(500);
  expect(writes.map((d) => d.slot.voiceOver?.range)).toEqual([range(22, 100)]);
  expect(moves.draft).toBeUndefined();
});
it("restores the accepted timing on refusal and never puts an old draft on a retake", async () => {
  const { world, moves, messages, writes } = desk();
  world.refuse = true;
  moves.key("trim-forward");
  await vi.advanceTimersByTimeAsync(500);
  expect(moves.draft).toBeUndefined();
  expect(messages).toEqual(["Stale revision"]);
  expect(world.selected.slot.voiceOver).toEqual(take);
  world.refuse = false;
  moves.key("trim-forward");
  world.selected = segment(bumper.id, 300, {
    voiceOver: voiceOver(media("/other.wav", 250, "audio")),
  });
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toHaveLength(1);
  expect(messages.at(-1)).toMatch(/recording/i);
});

// The save does what the page does: the show changes, then the passes are revised.
it.each([
  ["paused, it stays paused", false],
  ["a loop that runs goes on from the top", true],
])("a move of a voice-over starts nothing to play: %s", async (_, running) => {
  const { hearing, preview, world, video, settle, reach } = await stage();
  world.state = { ...screen, revision: 2 };
  world.selected = bumper;
  hearing.revise(false);
  if (running) {
    hearing.transition(true);
    await settle();
    await reach(150);
  }
  const before = preview.frame();
  vi.useFakeTimers();
  const moves = voiceMoves({
    focus: trimFocus(),
    selected: () => world.selected,
    state: () => world.state,
    frame: preview.frame,
    changed() {},
    notify: (text) => world.notes.push(text),
    async save(d) {
      world.state = { ...world.state, revision: world.state.revision + 1, decisions: [d] };
      world.selected = d;
      hearing.revise(true);
      return d;
    },
  });
  moves.select(bumper);
  moves.pick("Position");
  moves.key("trim-forward-five");
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.selected).toMatchObject({ slot: { voiceOver: { offset: take.offset + 5 } } });
  expect(world.notes).toEqual([]);
  expect(video.paused).toBe(!running);
  expect(preview.rate).toBe(running ? 1 : 0);
  expect(preview.looping).toBe(running);
  expect(preview.frame()).toBe(running ? 52 : before);
});
