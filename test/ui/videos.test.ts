// Goal: every video of a slot is in one series, whatever made it, and the one in the show is marked.
import { expect, it } from "vitest";
import { takesOf, videoTiles, type Videos } from "../../src/ui/videos.ts";

const at = (minute: number) => `2026-12-16T12:0${minute}:00.000Z`;
const asked = { slot: "s", still: "/a.png", prompt: 'A "wave".', seconds: 8 as const };
const media = (path: string) => ({
  path,
  frames: 192,
  width: 1280,
  height: 720,
  hasVideo: true,
  hasAudio: false,
});
const made: Videos = {
  videos: [
    {
      ...asked,
      job: "v3",
      model: "veo",
      time: at(5),
      state: "running",
      outcome: null,
      file: "/early.mp4",
    },
    {
      ...asked,
      job: "v2",
      model: "kling",
      time: at(4),
      state: "done",
      outcome: { failed: "<no slot>" },
      file: "/two.mp4",
    },
    {
      ...asked,
      job: "v1",
      model: "kling",
      time: at(1),
      state: "done",
      outcome: { file: "/one.mp4", credits: 1 },
    },
    {
      ...asked,
      job: "v0",
      model: "kling",
      time: at(0),
      state: "done",
      outcome: { refused: "<No>" },
      file: null,
    },
  ],
  bakeoffs: [
    {
      ...asked,
      job: "b1",
      time: at(3),
      state: "done",
      models: ["wan", "veo"],
      results: [
        { model: "veo", seconds: 60, media: media("/veo.mp4") },
        { model: "wan", seconds: 60, failed: "broke" },
      ],
    },
  ],
};
const takes = takesOf(made, Date.parse(at(6)));

it("has them all, the newest first, with those that gave none or are being made", () => {
  expect(takes.map(({ job, model, file }) => [job, model, file])).toEqual([
    ["v3", "veo", null],
    ["v2", "kling", "/two.mp4"],
    ["b1", "wan", null],
    ["b1", "veo", "/veo.mp4"],
    ["v1", "kling", "/one.mp4"],
    ["v0", "kling", null],
  ]);
});

it("offers each to play and to pick, and marks the one in the show", () => {
  const tiles = videoTiles(takes, "/veo.mp4", (id) => id.toUpperCase());
  expect(tiles[0]).toMatch(/VEO · 8s.*making… .*1:00/s);
  expect(tiles[1]).toContain('data-job="v2" aria-pressed="false"><b>Pick 5</b>');
  expect(tiles[2]).toContain("Failed: broke");
  // A bake-off's job does not say which of its videos.
  expect(tiles[3]).toContain(
    'data-job="b1" data-model="veo" aria-pressed="true"><b>In the show</b>',
  );
  expect(tiles[4]).toMatch(/data-large .*poster="[^"]*a\.png"/s);
  expect(tiles[5]).toContain("Refused: &lt;No&gt;");
});
