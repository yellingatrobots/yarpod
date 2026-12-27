// Compare the screen with real derived timelines, including overlapping tails and clipped takes.
import { test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { derive } from "../../src/core/derive.ts";
import { overlaps, range } from "../../src/core/time.ts";
import { HOSTS, type Decision, type HostId } from "../../src/core/types.ts";
import { audioMarks, filePeaks, levels, tracks } from "../../src/ui/tracks.ts";
import { shotStart, type State } from "../../src/ui/timeline.ts";
import { audioFrame } from "../../src/ui/view.ts";
import { visible, waveHeights } from "../../src/ui/waves.ts";
import { fit } from "../../src/ui/zoom.ts";
import {
  aScenario,
  closing,
  cut,
  episodeOf,
  media,
  segment,
  show,
  voiceOver,
} from "../core/scenario.ts";

function screen(decisions: readonly Decision[], episode = episodeOf([{ frames: 800 }])): State {
  return {
    revision: 1,
    undo: {},
    episode: {
      number: episode.number,
      frames: episode.frames,
      parts: episode.parts.map((part) => ({
        ...part,
        shares: part.shares.map((share) => ({ ...share, width: 1280, height: 720 })),
        bleeps: [],
      })),
    },
    decisions: [...decisions],
    timeline: derive(episode, decisions),
  };
}

test.prop([aScenario])(
  "every picture frame appears on exactly the tracks in its layout, with its decision",
  ({ episode, decisions }) => {
    const state = screen(decisions, episode);
    const result = tracks(state);
    const { frames, shots } = state.timeline;
    // Compare per-frame identities rather than reproducing the block builder's routing.
    const expected = Array<string>(frames).fill("");
    const actual = Array<string>(frames).fill("");
    for (const { source, out, decision } of shots) {
      let cameras = "";
      if (source.kind === "clip") cameras = "C";
      if (source.kind === "hosts") {
        const layout = source.layout;
        if (layout.kind === "single") cameras = layout.host === "josh" ? "J" : "I";
        else cameras = layout.kind === "share" ? "JIS" : "JI";
      }
      const identity = cameras
        .split("")
        .map((camera) => camera + decision)
        .join("");
      expected.fill(identity, out.start, out.end);
    }
    for (const [key, camera] of [
      ["joshCamera", "J"],
      ["ianCamera", "I"],
      ["share", "S"],
      ["video", "C"],
    ] as const) {
      for (const { out, decision } of result[key]) {
        for (let frame = out.start; frame < out.end; frame++) actual[frame] += camera + decision;
      }
    }
    expect(actual).toEqual(expected);
  },
);

test.prop([aScenario])(
  "each block has its original decision, extent and overlaps only",
  ({ episode, decisions }) => {
    const state = screen(decisions, episode);
    const { shots, sounds } = state.timeline;
    const result = tracks(state);
    const originals = {
      josh: sounds.filter((s) => s.source.kind === "host" && s.source.host === "josh"),
      ian: sounds.filter((s) => s.source.kind === "host" && s.source.host === "ian"),
      video: shots.filter((s) => s.source.kind === "clip"),
      music: sounds.filter((s) => ["music", "sting", "opening", "closing"].includes(s.role)),
      voice: sounds.filter((s) => s.role === "voiceOver"),
    };
    for (const key of ["video", "josh", "ian", "music", "voice"] as const) {
      const blocks = result[key];
      const expected = originals[key];
      expect(blocks.map(({ out, decision }) => ({ out, decision }))).toEqual(
        expected.map(({ out, decision }) => ({ out, decision })),
      );
      for (const [i, a] of blocks.entries()) {
        for (const [j, b] of blocks.slice(0, i).entries()) {
          if (overlaps(a.out, b.out)) {
            expect(overlaps(expected[i]!.out, expected[j]!.out)).toBe(true);
            expect(a.row).not.toBe(b.row);
          }
        }
      }
    }
  },
);

test.prop([aScenario])(
  "at zero both waveforms follow the picture on every frame, with no audio marks",
  ({ episode, decisions }) => {
    const state = screen(
      decisions.map((d) => (d.kind === "cut" ? { ...d, audio: defaultCutAudio() } : d)),
      episode,
    );
    const { frames, shots } = state.timeline;
    const picture = new Int32Array(frames).fill(-1);
    for (const shot of shots) {
      const start = shotStart(state, shot);
      if (start === null) continue;
      for (let i = shot.out.start; i < shot.out.end; i++) picture[i] = start + i - shot.out.start;
    }
    const blocks = tracks(state);
    for (const host of HOSTS) {
      const heard = new Int32Array(frames).fill(-1);
      for (const { source, out } of visible(state, fit(frames), blocks[host])) {
        for (let i = out.start; i < out.end; i++) heard[i] = source + i - out.start;
      }
      expect(heard).toEqual(picture);
      expect(audioMarks(state, host, blocks[host])).toEqual([]);
    }
  },
);

function atJoin(state: State, host: HostId) {
  const join = state.timeline.markers.find((m) => m.kind === "cut")!.out;
  const blocks = tracks(state)[host];
  const parts = visible(state, { left: join - 20, span: 40 }, blocks);
  return {
    heard: parts.map(({ source, out }) => [out.start - join, out.end - join, source]),
    marks: audioMarks(state, host, blocks).map(({ edge, at }) => [edge, at - join]),
  };
}

it("leaves just Ian's track empty for twelve frames after the join and marks both ends", () => {
  const audio = { ...defaultCutAudio(), ian: { in: 0, out: 12 } };
  const state = screen([show(0, 800), cut("c", 100, 200, null, audio)]);
  expect(atJoin(state, "ian")).toEqual({
    heard: [
      [-20, 0, 80],
      [12, 20, 212],
    ],
    marks: [
      ["in", 0],
      ["out", 12],
    ],
  });
  expect(atJoin(state, "josh")).toEqual({
    heard: [
      [-20, 0, 80],
      [0, 20, 200],
    ],
    marks: [],
  });
});

it("draws a flat microphone but leaves absent audio blank, with coarse or detailed peaks", () => {
  const audio = { ...defaultCutAudio(), ian: { in: 0, out: 12 } };
  const state = screen([show(0, 800), cut("c", 100, 200, null, audio)]);
  const join = state.timeline.markers.find((m) => m.kind === "cut")!.out;
  const view = { left: join - 2, span: 16 };
  const levels = Array<number>(800).fill(0);
  levels[212] = 0.75;
  const hosts = { josh: levels, ian: levels };
  const peaks = { framesPerPeak: 1, hosts };
  const detailed = { peaksPerFrame: 1, hosts };
  for (const tiles of [new Map<number, typeof detailed>(), new Map([[0, detailed]])]) {
    for (const host of HOSTS) {
      const parts = visible(state, view, tracks(state)[host]);
      const bars = waveHeights(parts, { view, width: 16, height: 40 }, { host, peaks, tiles });
      const expected = new Float32Array(16).fill(1);
      if (host === "ian") expected.fill(0, 2, 14);
      expected[14] = 15;
      expect(bars).toEqual(expected);
    }
  }
});

it("draws the removed audio in sync across a part boundary, including coincident edges", () => {
  const audio = { josh: { in: 6, out: 6 }, ian: { in: -12, out: -5 } };
  const state = screen(
    [show(0, 800), cut("c", 100, 200, null, audio)],
    episodeOf([{ frames: 102 }, { frames: 698 }]),
  );
  expect(atJoin(state, "josh")).toEqual({
    heard: [
      [-20, 0, 80],
      [0, 2, 100],
      [2, 6, 102],
      [6, 20, 206],
    ],
    marks: [
      ["in", 6],
      ["out", 6],
    ],
  });
  expect(atJoin(state, "ian")).toEqual({
    heard: [
      [-20, -12, 80],
      [-5, 0, 195],
      [0, 20, 200],
    ],
    marks: [
      ["in", -12],
      ["out", -5],
    ],
  });
});

it("marks only the outside edges of touching cuts, where audio actually plays over and after a bumper", () => {
  const audio = { ...defaultCutAudio(), josh: { in: 5, out: 10 } };
  const state = screen([
    show(0, 800),
    cut("z", 100, 130, null, audio),
    cut("a", 130, 200, null, audio),
    segment("s", 200, { video: media("/clip.mp4", 90) }),
  ]);
  // He runs on over the first 5 frames of the bumper, and comes in 10 frames after its 90.
  expect(atJoin(state, "josh").marks).toEqual([
    ["in", 5],
    ["out", 100],
  ]);
});

it("a cut up to the closing has no bumper or returning host", () => {
  const end = cut("end", 700, 800, null, { ...defaultCutAudio(), ian: { in: -5, out: 0 } });
  const state = screen([show(0, 800), end, closing()]);
  expect(audioFrame(state, end, "out")).toBe(audioFrame(state, end, "in"));
  expect(atJoin(state, "ian").marks).toEqual([["in", -5]]);
});

const recorded = media("/take.wav", 100, "audio");
const finalized = media("/bleeped.wav", 100, "audio");
const take = voiceOver(recorded, { range: range(24, 96) });
const bumper = segment("First", 100, { video: media("/clip.mp4", 120), voiceOver: take });
it("names the stock clips, bumper and both versions of a take, even when the closing cuts off the end", () => {
  const last = closing({ voiceOver: { ...take, offset: 290, finalized } });
  const result = tracks(screen([show(0, 800), bumper, last]));
  expect(result.video.map((b) => b.label)).toEqual(["Opening", "First", "Closing"]);
  expect(result.voice[0]!.label).toMatch(/In 00:01:00.*Out 00:04:00.*Not finalized/);
  expect(result.voice[1]!.label).toMatch(/In 00:01:00.*Out 00:04:00.*Finalized/);
  expect(result.voice[1]!.source?.media).toEqual(finalized);
  expect(tracks(screen([show(0, 800)])).video.at(-1)?.label).toBe("Closing");
});
it("samples the visible part from the sound's own file offset and takes the maximum at low zoom", () => {
  const block = tracks(screen([show(0, 800), bumper])).voice[0]!;
  const peaks = Array.from({ length: 100 }, (_, i) => i / 100);
  const view = { left: block.out.start + 2, span: 8 };
  expect(levels(block, { framesPerPeak: 1, peaks }, view, 4)).toEqual([0.27, 0.29, 0.31, 0.33]);
  expect(levels(block, { framesPerPeak: 2, peaks }, view, 4)).toEqual([0.13, 0.14, 0.15, 0.16]);
});

it("shares a file request, reports an outage once and retries on each later draw until success", async () => {
  const messages: string[] = [];
  const file = { framesPerPeak: 1, peaks: [0.8] };
  let requests = 0;
  const cache = filePeaks(
    (message) => messages.push(message),
    async () => {
      if (++requests < 3) throw Error("Missing sound");
      return file;
    },
  );
  const draw = () => Promise.all([cache.read("music"), cache.read("music")]);
  expect(await draw()).toEqual([undefined, undefined]);
  expect(await draw()).toEqual([undefined, undefined]);
  expect(await draw()).toEqual([file, file]);
  expect(await draw()).toEqual([file, file]);
  expect(requests).toBe(3);
  expect(messages).toEqual(["File sound: Missing sound"]);
});
