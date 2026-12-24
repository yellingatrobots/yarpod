// Exercise the six edges through a burst, checking each draft and the single accepted decision.
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { derive } from "../../src/core/derive.ts";
import { FRAMES_MAX, parseDecisions } from "../../src/core/parse.ts";
import { range } from "../../src/core/time.ts";
import type { CutDecision, Decision, Episode } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import { heardTiming } from "../../src/ui/cut-audio.ts";
import { inspector } from "../../src/ui/inspector.ts";
import { gather } from "../../src/ui/trim.ts";
import { description } from "../../src/ui/view.ts";
import { aScenario, closing, cut, episodeOf, media, segment, show } from "../core/scenario.ts";

const episode = episodeOf([{ frames: 500 }]);
const original = cut("join", 100, 120);
const both = { josh: { in: -21, out: -18 }, ian: { in: 16, out: 23 } };
function screen(decisions: Decision[], recording: Episode = episode): State {
  return {
    revision: 1,
    undo: {},
    episode: {
      number: recording.number,
      frames: recording.frames,
      parts: recording.parts.map((part) => ({ ...part, shares: [...part.shares], bleeps: [] })),
    },
    decisions,
    timeline: derive(recording, decisions),
  };
}
function desk(initial = original, others?: Decision[], recording?: Episode) {
  let current = initial;
  const saves: CutDecision[] = [];
  const notes: string[] = [];
  const moves = gather({
    state: () => screen([current, ...(others ?? [show(0, 500)])], recording),
    changed() {},
    notify: (message) => notes.push(message),
    async save(base, range, audio) {
      const next = { ...base, range, audio };
      saves.push(next);
      current = next;
      return next;
    },
  });
  return { moves, saves, notes, replace: (next: CutDecision) => (current = next) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const audioEdge = fc.constantFrom("josh-in", "josh-out", "ian-in", "ian-out");
const distance = fc.integer({ min: -2 * FRAMES_MAX, max: 2 * FRAMES_MAX });
const edit = fc.oneof(
  fc.record({ edge: audioEdge, by: distance }),
  fc.record({ edge: audioEdge, to: distance }),
  fc.record({ edge: fc.constant("start"), to: fc.integer({ min: 0, max: 109 }) }),
  fc.record({ edge: fc.constant("end"), to: fc.integer({ min: 110, max: 500 }) }),
);

test.prop([fc.array(edit, { minLength: 1, maxLength: 60 })])(
  "every draft parses, a host move leaves the other alone and reset keeps the picture",
  (edits) => {
    const base = { ...original, audio: both };
    const { moves } = desk(base);
    let last = base;
    for (const move of edits) {
      moves.move(base, move);
      const next = moves.draft ?? base;
      const cut = { ...base, range: next.range, audio: next.audio };
      expect(parseDecisions([show(0, 500), cut], episode)[1]).toEqual(cut);
      if (move.edge.startsWith("josh")) expect(cut.audio.ian).toEqual(last.audio.ian);
      if (move.edge.startsWith("ian")) expect(cut.audio.josh).toEqual(last.audio.josh);
      last = cut;
    }
    moves.reset(base);
    expect(moves.draft?.audio).toEqual(defaultCutAudio());
    expect(moves.draft?.range).toEqual(last.range);
  },
);

it("saves twelve frames once on release even across the repeat delay", async () => {
  const { moves, saves } = desk();
  for (const by of [5, 5, 1, 1]) {
    moves.move(original, { edge: "ian-out", by, held: "arrowright" });
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(saves).toEqual([]);
  expect(moves.draft?.audio.ian).toEqual({ in: 0, out: 12 });
  moves.release("arrowright");
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([{ ...original, audio: { ...original.audio, ian: { in: 0, out: 12 } } }]);
  expect(moves.draft).toBeUndefined();
});

it("stops at the other edge or the length and reports each limit, even without a change", async () => {
  const { moves, notes, saves } = desk();
  moves.move(original, { edge: "ian-in", by: 1 });
  expect(notes.pop()).toMatch(/Ian.*Stop.*Start/);
  expect(moves.draft).toBeUndefined();
  moves.move(original, { edge: "ian-out", to: 24 });
  moves.move(original, { edge: "ian-in", by: 25 });
  expect(notes.pop()).toMatch(/Ian.*20/);
  moves.move(original, { edge: "josh-in", to: -22 });
  moves.move(original, { edge: "josh-out", by: -30 });
  expect(notes.pop()).toMatch(/Josh.*20/);
  moves.move(original, { edge: "ian-out", by: -5 });
  expect(notes.pop()).toMatch(/Ian.*Start.*Stop/);
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio).toEqual({ josh: { in: -22, out: -20 }, ian: { in: 20, out: 20 } });
});

test.prop([fc.constantFrom("start", "end"), fc.integer({ min: 1, max: 15 })])(
  "a picture overshoot and back in one burst leaves no audio change or save",
  async (edge, frames) => {
    const base = { ...original, audio: both };
    const { moves, saves, notes } = desk(base);
    const by = edge === "start" ? 20 - frames : frames - 20;
    moves.move(base, { edge, by, held: "arrowright" });
    expect(moves.draft?.audio.ian.in).toBe(frames);
    expect(moves.draft?.audio.josh.out).toBe(-frames);
    moves.move(base, { edge, by: -by, held: "arrowleft" });
    expect(moves.draft?.audio).toEqual(both);
    moves.release();
    await vi.advanceTimersByTimeAsync(500);
    expect(saves).toEqual([]);
    expect(notes).toEqual([]);
  },
);

it("fits the last explicit audio edit to the final picture, not an intermediate length", async () => {
  const base = { ...original, audio: both };
  const { moves, saves } = desk(base);
  moves.move(base, { edge: "ian-in", by: 3 });
  moves.move(base, { edge: "start", by: 14 });
  moves.move(base, { edge: "josh-out", by: 1 });
  moves.move(base, { edge: "start", by: -12 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([
    {
      ...base,
      range: range(102, 120),
      audio: { josh: { in: -21, out: -5 }, ian: { in: 18, out: 23 } },
    },
  ]);
});

test.prop([aScenario])(
  "the displayed offsets reproduce the same sounds at each single-cut join",
  ({ episode, decisions }) => {
    const state = screen([...decisions], episode);
    const joins = state.timeline.markers.filter((m) => m.kind === "cut");
    for (const join of joins) {
      if (joins.some((other) => other !== join && other.out === join.out)) continue;
      const fitted = decisions.map((d) =>
        d.kind === "cut" && d.id === join.decision ? { ...d, ...heardTiming(state, d) } : d,
      );
      expect(derive(episode, fitted).sounds).toEqual(state.timeline.sounds);
    }
  },
);

test.prop([fc.integer({ min: 1, max: 70 }), fc.integer({ min: 0, max: 90 })])(
  "stops where one more frame no longer changes the host's sound between two cuts",
  async (gap, early) => {
    const next = cut("next", 120 + gap, 200, null, {
      ...original.audio,
      ian: { in: -early, out: 0 },
    });
    const others = [show(0, 500), next];
    const { moves, saves, notes } = desk(original, others);
    moves.move(original, { edge: "ian-out", to: 500 });
    await vi.advanceTimersByTimeAsync(500);
    const heard = (out: number) =>
      derive(episode, [
        ...others,
        {
          ...original,
          audio: { ...original.audio, ian: { in: 0, out } },
        },
      ]).sounds;
    const out = saves[0]?.audio.ian.out ?? 0;
    expect(heard(out)).toEqual(heard(500));
    if (out > 0) expect(heard(out - 1)).not.toEqual(heard(out));
    expect(notes.pop()).toMatch(/Ian.*Start.*heard/);
  },
);

it("stops at the show and the next part, then steps straight back", async () => {
  const { moves, saves, notes } = desk(
    original,
    [show(97, 500)],
    episodeOf([{ frames: 127 }, { frames: 373 }]),
  );
  moves.move(original, { edge: "josh-in", to: -400 });
  moves.move(original, { edge: "ian-out", by: 500 });
  expect(moves.draft?.audio).toEqual({ josh: { in: -3, out: 0 }, ian: { in: 0, out: 7 } });
  expect(notes).toEqual([
    expect.stringMatching(/Josh.*Stop.*−3/),
    expect.stringMatching(/Ian.*Start.*\+7/),
  ]);
  moves.move(original, { edge: "ian-out", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian.out).toBe(6);
});

it("shows and steps from what plays, not a stored excess", async () => {
  const base = { ...original, audio: { ...original.audio, ian: { in: 0, out: 500 } } };
  const others = [show(0, 130)];
  const html = inspector(screen([...others, base]), base);
  expect(html).toContain('value="+10"');
  expect(html).not.toContain('value="+500"');
  const { moves, saves } = desk(base, others);
  moves.move(base, { edge: "ian-out", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian.out).toBe(9);
});

it("an unheard run-on at a bumper does not block a step back from the displayed Start", async () => {
  const base = { ...original, audio: { ...original.audio, ian: { in: 10, out: 10 } } };
  const bumper = segment("bumper", 120, { video: media("/clip.mp4", 24) });
  const { moves, saves } = desk(base, [show(0, 500), bumper]);
  moves.move(base, { edge: "ian-out", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian).toEqual({ in: 0, out: 9 });
});

it("a step during a picture overshoot keeps that host's other edge", async () => {
  const base = { ...original, audio: both };
  const { moves, saves } = desk(base);
  moves.move(base, { edge: "start", by: 14 });
  moves.move(base, { edge: "ian-out", by: 1 });
  moves.move(base, { edge: "start", by: -14 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian).toEqual({ in: 16, out: 24 });
});

it("fits a gathered audio move to the remaining sound after the final picture move", async () => {
  const { moves, saves, notes } = desk();
  moves.move(original, { edge: "ian-out", by: 12 });
  moves.move(original, { edge: "end", to: 497 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian.out).toBe(3);
  expect(notes.pop()).toMatch(/heard/);
});

it("moving Stop during a temporary loss of room does not overwrite the requested Start", async () => {
  const base = { ...original, audio: { ...original.audio, ian: { in: 0, out: 12 } } };
  const { moves, saves } = desk(base);
  moves.move(base, { edge: "end", to: 497 });
  moves.move(base, { edge: "ian-in", by: -1 });
  moves.move(base, { edge: "end", to: 120 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian).toEqual({ in: -1, out: 12 });
});

it("a run-on from the saved cut cannot mask the sound before a new picture Stop", async () => {
  const base = { ...original, audio: { ...original.audio, ian: { in: 5, out: 5 } } };
  const { moves, saves } = desk(base);
  moves.move(base, { edge: "start", by: 10 });
  moves.move(base, { edge: "ian-in", to: -80 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian.in).toBe(-80);
});

it("rejects both inside edges of touching cuts without saving", async () => {
  const second = cut("second", 120, 140);
  const firstDesk = desk(original, [show(0, 500), second]);
  const secondDesk = desk(second, [show(0, 500), original]);
  firstDesk.moves.move(original, { edge: "ian-out", by: 5 });
  secondDesk.moves.move(second, { edge: "josh-in", by: -1 });
  await vi.advanceTimersByTimeAsync(500);
  expect(firstDesk.saves).toEqual([]);
  expect(secondDesk.saves).toEqual([]);
  expect(firstDesk.notes.pop()).toMatch(/Ian.*Start.*touch/);
  expect(secondDesk.notes.pop()).toMatch(/Josh.*Stop.*touch/);
});

it("the two outside edges of touching cuts can meet over the returning picture", async () => {
  const second = cut("second", 120, 140, null, { ...original.audio, ian: { in: 0, out: 4 } });
  const { moves, saves } = desk(original, [show(0, 500), second]);
  moves.move(original, { edge: "ian-in", by: 5 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio.ian.in).toBe(4);
  const timeline = derive(episode, [show(0, 500), saves[0]!, second]);
  expect(
    timeline.sounds.some(
      ({ source, out }) =>
        source.kind === "host" &&
        source.host === "ian" &&
        source.start === 100 &&
        out.end - out.start === 4,
    ),
  ).toBe(true);
});

it("does not save a new audio offset on an edge the final picture made internal", async () => {
  const { moves, saves, notes } = desk(original, [show(0, 500), cut("second", 130, 140)]);
  moves.move(original, { edge: "ian-out", by: 5 });
  moves.move(original, { edge: "end", to: 130 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([{ ...original, range: range(100, 130) }]);
  expect(notes.pop()).toMatch(/heard/);
});

it("cannot run on or come in early across a bumper at Start", async () => {
  const bumper = segment("bumper", 120, { video: media("/clip.mp4", 24) });
  const audio = { josh: { in: -10, out: 0 }, ian: { in: 0, out: 10 } };
  const base = { ...original, audio };
  const { moves, saves, notes } = desk(base, [show(0, 500), bumper]);
  moves.move(base, { edge: "ian-in", by: 5 });
  moves.move(base, { edge: "josh-out", by: -5 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([]);
  expect(notes).toHaveLength(2);
});

it("pulls both hosts in with a shorter picture in the same save", async () => {
  const base = { ...original, audio: both };
  const { moves, saves, notes } = desk(base);
  moves.move(base, { edge: "end", to: 111 });
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([
    {
      ...base,
      range: range(100, 111),
      audio: { josh: { in: -21, out: -11 }, ian: { in: 11, out: 23 } },
    },
  ]);
  expect(notes.join(" ")).toMatch(/audio.*shorter/i);
});

it("keeps another host's newer change while the key is held", async () => {
  const { moves, saves, replace } = desk();
  moves.move(original, { edge: "ian-out", by: 3, held: "arrowright" });
  replace({ ...original, audio: { ...original.audio, josh: both.josh } });
  moves.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(saves[0]?.audio).toEqual({ josh: both.josh, ian: { in: 0, out: 3 } });
});

it("does not overwrite a newer edit to the same host", async () => {
  const { moves, saves, replace, notes } = desk();
  moves.move(original, { edge: "ian-out", by: 3, held: "arrowright" });
  replace({ ...original, audio: { ...original.audio, ian: both.ian } });
  moves.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([]);
  expect(notes).toEqual(["Ian audio changed while trimming. The move was given up."]);
  expect(moves.draft).toBeUndefined();
});

it("fits the draft again when another revision shortens the cut", async () => {
  const { moves, saves, replace, notes } = desk();
  moves.move(original, { edge: "josh-in", to: -20 });
  moves.move(original, { edge: "josh-out", to: -18 });
  const shorter = { ...original, range: range(114, 120) };
  replace(shorter);
  await vi.advanceTimersByTimeAsync(500);
  expect(saves).toEqual([{ ...shorter, audio: { ...original.audio, josh: { in: -20, out: -6 } } }]);
  expect(notes.join(" ")).toMatch(/audio.*shorter/i);
});

it("resets both hosts together even if the previous audio edit is still saving", async () => {
  let current = { ...original, audio: both };
  const writes: CutDecision["audio"][] = [];
  const moves = gather({
    state: () => screen([show(0, 500), current]),
    changed() {},
    notify: (message) => {
      throw Error(message);
    },
    async save(base, range, audio) {
      writes.push(audio);
      await new Promise<void>((done) => setTimeout(done, 500));
      current = { ...base, range, audio };
      return current;
    },
  });
  moves.move(current, { edge: "ian-in", by: 1 });
  await vi.advanceTimersByTimeAsync(250);
  moves.reset(current);
  await vi.advanceTimersByTimeAsync(1500);
  expect(writes).toEqual([{ ...both, ian: { in: 17, out: 23 } }, defaultCutAudio()]);
  expect(current).toEqual(original);
});

it("discards a refused audio move and reports the reason", async () => {
  const notes: string[] = [];
  const moves = gather({
    state: () => screen([show(0, 500), original]),
    changed() {},
    notify: (message) => notes.push(message),
    async save() {
      throw Error("No longer current");
    },
  });
  moves.move(original, { edge: "josh-in", by: -5 });
  expect(moves.draft?.audio.josh.in).toBe(-5);
  await vi.advanceTimersByTimeAsync(500);
  expect(notes).toEqual(["No longer current"]);
  expect(moves.draft).toBeUndefined();
});

it("shows signed frames, steppers, direct picks and reset in the shared inspector", () => {
  const base = { ...original, audio: both };
  const html = inspector(screen([show(0, 500), base]), base);
  for (const [label, key, text] of [
    ["Josh audio · Stop", "3", "−21"],
    ["Ian audio · Start", "6", "+23"],
  ]) {
    expect(html).toContain(`<kbd>${key}</kbd>${label}`);
    expect(html).toContain(`value="${text}"`);
    expect(html).toContain(`aria-label="${label} One frame earlier"`);
    expect(html).toContain(`aria-label="${label} Five frames later"`);
    expect(html).toContain(`aria-label="Set ${label} to playhead"`);
  }
  expect(html).toContain('data-act="reset-audio"');
  expect(html).toContain(">Put audio back at the cut</button>");
  expect(html).not.toContain("<kbd>0</kbd>");
});

it("names only hosts with audio edits in the decision list", () => {
  expect(description(original)).not.toContain("audio");
  const one = description({ ...original, audio: { ...original.audio, ian: both.ian } });
  expect(one).toContain("Ian audio");
  expect(one).not.toContain("Josh audio");
  const two = description({ ...original, audio: both });
  expect(two).toContain("Josh audio");
  expect(two).toContain("Ian audio");
});

it("has no sting for the closing, which has the show's own sound", () => {
  const end = closing();
  const bumper = segment("s", 100);
  const state = screen([show(0, 500), bumper, end]);
  expect(inspector(state, bumper)).toContain('name="musicHeadFrames"');
  expect(inspector(state, end)).not.toContain("musicHeadFrames");
  expect(inspector(state, end)).toContain('id="motionPrompt"');
});
