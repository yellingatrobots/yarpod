// Compare the screen with real derived timelines, including overlapping tails and clipped takes.
import { test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { overlaps, range } from "../../src/core/time.ts";
import type { Decision } from "../../src/core/types.ts";
import { filePeaks, levels, tracks } from "../../src/ui/tracks.ts";
import type { State } from "../../src/ui/timeline.ts";
import {
  aScenario,
  closing,
  episodeOf,
  media,
  segment,
  show,
  voiceOver,
} from "../core/scenario.ts";

function screen(decisions: readonly Decision[], episode = episodeOf([{ frames: 800 }])): State {
  return {
    revision: 1,
    episode: { number: episode.number, frames: episode.frames, parts: [] },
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
