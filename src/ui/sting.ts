import { assert } from "../core/assert.ts";
import { MUSIC_HEAD_FRAMES_MIN } from "../core/rules.ts";
import { contains, timecode, type Frame } from "../core/time.ts";
import type { Decision, SegmentDecision } from "../core/types.ts";
import { shotAt, type State } from "./timeline.ts";
import { audition, type defaultRoll } from "./view.ts";

/** Picture wins where a previous bumper's music runs under it. */
function bumperAt({ timeline, decisions }: State, selected: Decision, frame: Frame) {
  const shot = shotAt(timeline, frame);
  const bumper = decisions.find((d) => d.id === shot?.decision);
  if (bumper?.kind === "segment") return bumper;
  if (selected.kind !== "segment") return;
  const playing = timeline.sounds.some(
    (s) =>
      s.decision === selected.id &&
      (s.role === "music" || s.role === "sting") &&
      contains(s.out, frame),
  );
  return playing ? selected : undefined;
}

export function stingAt(state: State, selected: Decision, frame: Frame): SegmentDecision | string {
  const bumper = bumperAt(state, selected, frame);
  if (!bumper) return "Move the playhead into the bumper.";

  const music = state.timeline.sounds.find((s) => s.decision === bumper.id && s.role === "music");
  assert(music?.source.kind === "file", "a bumper starts with the first part of the music");
  const musicHeadFrames = frame - music.out.start;
  const max = music.source.media.frames - music.source.start;
  if (musicHeadFrames < MUSIC_HEAD_FRAMES_MIN)
    return `The sting must land at least ${timecode(MUSIC_HEAD_FRAMES_MIN)} into the bumper.`;
  if (musicHeadFrames > max)
    return `The first part can play for only ${timecode(max)}. Move the sting earlier.`;
  if (musicHeadFrames === bumper.slot.musicHeadFrames)
    return "The sting is already at the playhead.";
  return { ...bumper, slot: { ...bumper.slot, musicHeadFrames } };
}

/** Place on the preview clock, then replay only if the save still owns the edit. */
export async function moveSting(actions: {
  preview: { readonly state: State; frame: () => Frame };
  selected: () => Decision;
  state: () => State;
  busy: () => boolean;
  save: (next: SegmentDecision) => Promise<Decision | undefined>;
  notify: (message: string) => void;
  replay: (segment: SegmentDecision) => void;
}) {
  const selected = actions.selected();
  const next = stingAt(actions.preview.state, selected, actions.preview.frame());
  if (typeof next === "string") return actions.notify(next);
  const accepted = await actions.save(next);
  if (accepted?.kind !== "segment" || actions.busy() || actions.selected().id !== selected.id)
    return;
  if (!actions.state().decisions.includes(accepted)) return;
  actions.notify(`Sting at ${timecode(accepted.slot.musicHeadFrames)} into the bumper.`);
  actions.replay(accepted);
}

/** Even a sting placed past the picture and voice must play on replay. */
export function stingReplay(state: State, segment: SegmentDecision, roll: typeof defaultRoll) {
  const span = audition(state, segment, "around", roll);
  const sting = state.timeline.sounds.find((s) => s.decision === segment.id && s.role === "sting");
  assert(span, "a bumper has a preview span");
  assert(sting, "the sting was placed inside the show");
  return { start: span.start, end: Math.max(span.end, sting.out.end) };
}
