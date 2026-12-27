// Goal: a drag over a host's sound mutes what is heard there. Method: from the frames of the
// drag to ops, then derive again and look at which output frames are silent.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { applyOps } from "../../src/core/events.ts";
import { lengthOf, range } from "../../src/core/time.ts";
import type { CutDecision, Decision } from "../../src/core/types.ts";
import { heardIn, mutedBands, muteOps } from "../../src/ui/mutes.ts";
import { chunkKey, type State } from "../../src/ui/timeline.ts";
import { audition, nameOf, ordered } from "../../src/ui/view.ts";
import { upcoming } from "../../src/ui/watch.ts";
import { cut, episodeOf, media, mute, segment, show } from "../core/scenario.ts";

const episode = episodeOf([{ frames: 1200 }]);
function screen(decisions: readonly Decision[]): State {
  return {
    revision: 1,
    undo: {},
    episode: {
      number: 1,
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
    decisions: [...decisions],
    timeline: derive(episode, decisions),
  };
}
const removed: CutDecision = {
  ...cut("skip", 300, 400),
  // Ian runs on over the join, with what the cut removed.
  audio: { josh: { in: 0, out: 0 }, ian: { in: 20, out: 20 } },
};
const plain = screen([
  show(0, 1200),
  removed,
  segment("topic", 700, { video: media("/bumper.mp4", 100) }),
]);
let made = 0;
const newId = () => `m${(made += 1)}`;
const muted = (state: State, host: "josh" | "ian", from: number, to: number) => {
  const ops = muteOps(state.decisions, host, heardIn(state, host, range(from, to)), newId);
  return screen(applyOps(state.decisions, ops) as Decision[]);
};

test.prop([
  fc.constantFrom("josh" as const, "ian" as const),
  fc.integer({ min: 417, max: 1600 }),
  fc.integer({ min: 1, max: 200 }),
])(
  "a drag silences each frame it went over where he is heard, and none beside it",
  (host, from, length) => {
    const to = Math.min(plain.timeline.frames, from + length);
    const after = muted(plain, host, from, to);
    const heard = plain.timeline.sounds.filter(
      ({ source }) => source.kind === "host" && source.host === host,
    );
    const silent = new Set<number>();
    for (const { out } of mutedBands(after, host))
      for (let frame = out.start; frame < out.end; frame += 1) silent.add(frame);
    for (let frame = from; frame < to; frame += 1)
      expect(silent.has(frame)).toBe(
        heard.some(({ out }) => out.start <= frame && frame < out.end),
      );
    expect(silent.has(from - 1)).toBe(false);
    expect(silent.has(to)).toBe(false);
    expect(after.timeline.frames).toBe(plain.timeline.frames);
  },
);

it("over a bumper, where the hosts are silent, there is nothing to mute", () => {
  const video = plain.timeline.shots.find(({ decision }) => decision === "topic")!;
  expect(heardIn(plain, "josh", video.out)).toEqual([]);
  expect(muteOps(plain.decisions, "josh", [], newId)).toEqual([]);
});

it("a drag on from a mute makes it longer, and the other host's stays", () => {
  const first = muted(muted(plain, "josh", 500, 510), "ian", 500, 510);
  const joshOnly = first.decisions.filter((d) => d.kind === "mute" && d.host === "josh");
  expect(joshOnly).toHaveLength(1);
  const ops = muteOps(
    first.decisions,
    "josh",
    heardIn(first, "josh", range(508, 530)),
    () => "new",
  );
  const after = screen(applyOps(first.decisions, ops) as Decision[]);
  expect(mutedBands(after, "josh")).toEqual([{ id: "new", out: range(500, 530) }]);
  expect(mutedBands(after, "ian")).toEqual(mutedBands(first, "ian"));
});

it("asks for the sound of the chunks it is in again, and for no picture", () => {
  const after = muted(plain, "josh", 500, 510);
  for (let n = 0; n * 48 < plain.timeline.frames; n += 1) {
    const changed = n === Math.floor(500 / 48);
    const keys = [plain, after].map(({ timeline }) => chunkKey(timeline, "audio", n));
    expect(keys[0] !== keys[1]).toBe(changed);
    expect(chunkKey(after.timeline, "video", n)).toBe(chunkKey(plain.timeline, "video", n));
  }
});

it("is in the list only while it is selected, and is never announced", () => {
  const breath = mute("breath", "ian", 100, 112);
  const state = screen([...plain.decisions, breath]);
  expect(ordered(state).map(({ id }) => id)).toEqual(["show", "skip", "topic"]);
  expect(ordered(state, breath).map(({ id }) => id)).toEqual(["show", "breath", "skip", "topic"]);
  expect(upcoming(state, 420).next?.id).toBe("skip");
  expect(nameOf(breath)).toBe("Ian muted");
  expect(lengthOf(audition(state, breath)!)).toBe(48 + 12 + 48);
});
