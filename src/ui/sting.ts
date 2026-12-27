import { assert } from "../core/assert.ts";
import { MUSIC_HEAD_FRAMES_MIN } from "../core/rules.ts";
import { contains, timecode, type Frame } from "../core/time.ts";
import type { Decision, SegmentDecision } from "../core/types.ts";
import { shotAt, type State } from "./timeline.ts";
import { bursts } from "./trim.ts";
import { forgetTyped, positionBox, showPosition, takeTyped } from "./typed.ts";
import { icon } from "./view.ts";

/** Whether a bumper's own music is heard at a frame: it can run on under what follows. */
function playsAt({ timeline }: State, bumper: SegmentDecision, frame: Frame) {
  return timeline.sounds.some(
    (s) =>
      s.decision === bumper.id &&
      (s.role === "music" || s.role === "sting") &&
      contains(s.out, frame),
  );
}

/** Picture wins where a previous bumper's music runs under it. */
function bumperAt(state: State, selected: Decision, frame: Frame) {
  const shot = shotAt(state.timeline, frame);
  const bumper = state.decisions.find((d) => d.id === shot?.decision);
  if (bumper?.kind === "segment") return bumper;
  if (selected.kind !== "segment") return;
  return playsAt(state, selected, frame) ? selected : undefined;
}

/** The first part of a bumper's music, and the most of it that the file has; none without a bumper. */
function firstPart({ timeline }: State, bumper: SegmentDecision) {
  const music = timeline.sounds.find((s) => s.decision === bumper.id && s.role === "music");
  if (!music) return;
  assert(music.source.kind === "file", "a bumper starts with the first part of the music");
  return { start: music.out.start, max: music.source.media.frames - music.source.start };
}

/** Why the sting cannot be this many frames into its bumper, or null when it can. */
function refusal(frames: Frame, max: Frame) {
  if (frames < MUSIC_HEAD_FRAMES_MIN)
    return `The sting must land at least ${timecode(MUSIC_HEAD_FRAMES_MIN)} into the bumper.`;
  if (frames > max)
    return `The first part can play for only ${timecode(max)}. Move the sting earlier.`;
  return null;
}

const withSting = (bumper: SegmentDecision, musicHeadFrames: Frame): SegmentDecision => ({
  ...bumper,
  slot: { ...bumper.slot, musicHeadFrames },
});

export function stingAt(state: State, selected: Decision, frame: Frame): SegmentDecision | string {
  const bumper = bumperAt(state, selected, frame);
  if (!bumper) return "Move the playhead into the bumper.";

  const music = firstPart(state, bumper);
  assert(music, "a bumper has music");
  const frames = frame - music.start;
  const why = refusal(frames, music.max);
  if (why !== null) return why;
  if (frames === bumper.slot.musicHeadFrames) return "The sting is already at the playhead.";
  return withSting(bumper, frames);
}

/**
 * Put the sting at the playhead, on the preview clock. It plays nothing. It says where the
 * sting is only if the save still owns the edit: no recording began meanwhile, the
 * selection is the same, and no newer revision replaced what was saved.
 */
export async function moveSting(actions: {
  preview: { readonly state: State; frame: () => Frame };
  selected: () => Decision;
  state: () => State;
  busy: () => boolean;
  save: (next: SegmentDecision) => Promise<Decision | undefined>;
  notify: (message: string) => void;
}) {
  const selected = actions.selected();
  const next = stingAt(actions.preview.state, selected, actions.preview.frame());
  if (typeof next === "string") return actions.notify(next);
  const accepted = await actions.save(next);
  if (accepted?.kind !== "segment" || actions.busy() || actions.selected().id !== selected.id)
    return;
  if (!actions.state().decisions.includes(accepted)) return;
  actions.notify(`Sting at ${timecode(accepted.slot.musicHeadFrames)} into the bumper.`);
}

interface StingEdits {
  preview: { readonly state: State; frame: () => Frame };
  selected: () => Decision;
  state: () => State;
  busy: () => boolean;
  save: (next: SegmentDecision) => Promise<SegmentDecision | "busy" | undefined>;
  notify: (message: string) => void;
}

/** The selected bumper's sting, moved from its row: steps, a typed position, or the playhead. */
export function stingMoves(actions: StingEdits & { changed: () => void }) {
  const batch = bursts<SegmentDecision, { base: SegmentDecision; frames: Frame }>({
    ...actions,
    async save({ base, frames }) {
      const now = actions.state().decisions.find((d) => d.id === base.id);
      if (now?.kind !== "segment")
        throw Error("The segment was removed. The sting's move was given up.");
      if (now.slot.musicHeadFrames !== base.slot.musicHeadFrames)
        throw Error("The sting was moved meanwhile. This move was given up.");
      if (now.slot.musicHeadFrames === frames) return;
      return actions.save(withSting(now, frames));
    },
  });
  /** Where the sting is, with a move that is not saved yet. */
  function frames(bumper: SegmentDecision) {
    const { draft } = batch;
    return draft?.base.id === bumper.id ? draft.frames : bumper.slot.musicHeadFrames;
  }
  function to(bumper: SegmentDecision, next: Frame) {
    if (actions.busy()) return actions.notify("Finish the recording before moving the sting.");
    const { draft } = batch;
    if (draft && draft.base.id !== bumper.id)
      return actions.notify("Still saving the previous sting.");
    const why = refusal(next, firstPart(actions.state(), bumper)?.max ?? Infinity);
    if (why !== null) return actions.notify(why);
    if (next !== frames(bumper)) batch.set({ base: draft?.base ?? bumper, frames: next });
  }
  /** At the playhead, which has to be in this bumper: another one's is not moved from here. */
  function place(bumper: SegmentDecision) {
    const { state } = actions.preview;
    const at = actions.preview.frame();
    const music = firstPart(state, bumper);
    if (!music) return actions.notify("This segment has no bumper in the show yet.");
    if (shotAt(state.timeline, at)?.decision !== bumper.id && !playsAt(state, bumper, at))
      return actions.notify("Move the playhead into this bumper.");
    if (at - music.start === frames(bumper))
      return actions.notify("The sting is already at the playhead.");
    to(bumper, at - music.start);
  }
  return {
    to,
    place,
    frames,
    drain: batch.drain,
    pending: () => batch.draft !== undefined,
  };
}

/** The sting's row, with the other timings of a segment. */
export function stingRow(frames: Frame) {
  const step = (delta: number, text: string, title: string) =>
    `<button data-delta="${delta}" title="${title}" aria-label="Sting ${title}">${text}</button>`;
  return `<div class="sting-timing"><div class="timing" data-field="sting"><span>Sting</span>
    ${step(-5, "−5", "Five frames earlier")}${step(-1, icon("left"), "One frame earlier")}
    ${positionBox("sting", "Sting, from the start of the bumper", "clock", frames)}
    ${step(1, icon("right"), "One frame later")}${step(5, "+5", "Five frames later")}
    <button class="here" title="Put the sting at the playhead (H)">${icon("pin")}Place at timeline</button></div></div>`;
}

export function stingTiming(actions: StingEdits & { seek: (out: Frame) => void }) {
  const moves = stingMoves({ ...actions, changed: draw });
  function draw() {
    const d = actions.selected();
    const row = document.querySelector<HTMLElement>('[data-field="sting"]');
    if (d.kind !== "segment" || !row) return;
    const now = moves.frames(d);
    showPosition(row.querySelector<HTMLInputElement>(".tc")!, now);
    row.classList.toggle("pending", now !== d.slot.musicHeadFrames);
  }
  return {
    draw,
    /** A click in the row: a step, the playhead, or its box, which goes to the sting. */
    button(control: HTMLElement) {
      const d = actions.selected();
      if (d.kind !== "segment") return;
      if (control.dataset.delta) moves.to(d, moves.frames(d) + Number(control.dataset.delta));
      else if (control.classList.contains("here")) moves.place(d);
      else {
        const music = firstPart(actions.state(), d);
        if (music) actions.seek(music.start + moves.frames(d));
      }
    },
    typed(input: HTMLInputElement) {
      const d = actions.selected();
      if (d.kind !== "segment") return forgetTyped(input);
      const to = takeTyped(input, moves.frames(d), actions.notify);
      if (to !== null) moves.to(d, to);
      draw();
    },
    drain: moves.drain,
    pending: moves.pending,
  };
}
