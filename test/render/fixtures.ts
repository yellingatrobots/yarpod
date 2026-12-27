import { join } from "node:path";
import { range, type Range } from "../../src/core/time.ts";
import type {
  Corner,
  Episode,
  HostId,
  Media,
  SharePreset,
  Take,
  Timeline,
} from "../../src/core/types.ts";

function take(host: HostId, path: string, frames: number): Take {
  return {
    host,
    media: { path, frames, width: 1280, height: 720, hasAudio: true, hasVideo: true },
    words: [],
    bleeps: [],
    away: [],
  };
}

function assets(library: string) {
  const hd = { width: 1920, height: 1080, hasAudio: true, hasVideo: true };
  return {
    opening: { ...hd, path: join(library, "opening_sequence.mp4"), frames: 528 },
    codingOpening: {
      ...hd,
      path: join(library, "hackers_opening_sequence.mp4"),
      width: 1280,
      height: 720,
      frames: 940,
    },
    closing: { ...hd, path: join(library, "closing_credits.mp4"), frames: 295 },
    transitionMusic: {
      path: join(library, "MX/31 70S COP SHOW/POOR BUT HONEST s.AIF"),
      frames: 5449,
      width: 0,
      height: 0,
      hasAudio: true,
      hasVideo: false,
    },
  };
}

export function prepared({ dir, library }: { dir: string; library: string }): Episode {
  return {
    number: 29,
    dir,
    frames: 85941,
    assets: assets(library),
    parts: [
      {
        id: "recording",
        offset: 0,
        frames: 85941,
        claps: [],
        shares: [],
        takes: {
          josh: take("josh", join(dir, "josh_prepped.mov"), 85944),
          ian: take("ian", join(dir, "ian_prepped.mov"), 85941),
        },
      },
    ],
  };
}

export function insert(library: string): Media {
  return {
    path: join(library, "ASSETS/episode28/BUMPERS/crab_fired_compute.mp4"),
    frames: 193,
    width: 1280,
    height: 720,
    hasVideo: true,
    hasAudio: false,
  };
}

export function edit(episode: Episode, clip: Media): Timeline {
  const { opening, transitionMusic } = episode.assets;
  const part = "recording";
  const decision = null;
  const pair = { kind: "twoUp" } as const;
  function mics(out: Range, start: number) {
    return (["josh", "ian"] as const).map((host) => ({
      out,
      source: { kind: "host", part, host, start } as const,
      gainDb: 0,
      role: "host" as const,
      decision,
    }));
  }
  return {
    frames: 720,
    markers: [],
    shots: [
      { out: range(0, 48), decision, source: { kind: "hosts", part, start: 14400, layout: pair } },
      {
        out: range(48, 96),
        decision,
        source: { kind: "hosts", part, start: 15601, layout: { kind: "single", host: "ian" } },
      },
      { out: range(96, 513), decision, source: { kind: "clip", media: opening, start: 0 } },
      {
        out: range(513, 624),
        decision,
        source: { kind: "hosts", part, start: 15649, layout: pair },
      },
      { out: range(624, 672), decision, source: { kind: "clip", media: clip, start: 7 } },
      { out: range(672, 720), decision, source: { kind: "black" } },
    ],
    sounds: [
      ...mics(range(0, 48), 14400),
      ...mics(range(48, 96), 15601),
      // Only 528 complete audio frames: the stock rule's 529th is tested as an overrun.
      {
        out: range(96, 624),
        source: { kind: "file", media: opening, start: 0 },
        gainDb: 0,
        role: "opening",
        decision,
      },
      ...mics(range(513, 624), 15649),
      {
        out: range(624, 720),
        source: { kind: "file", media: transitionMusic, start: 7 },
        gainDb: -10,
        role: "music",
        decision,
      },
    ],
  };
}

export function raw(library: string): Episode {
  const dir = join(library, "ep30/pt1");
  return {
    number: 30,
    dir,
    frames: 24938,
    assets: assets(library),
    parts: [
      {
        id: "pt1",
        offset: 0,
        frames: 24938,
        claps: [],
        shares: [
          {
            id: "terminal",
            active: [range(17472, 20896)],
            media: {
              path: join(dir, "screenshare2.mp4"),
              width: 1920,
              height: 970,
              frames: 20896,
              hasAudio: false,
              hasVideo: true,
            },
          },
        ],
        takes: {
          josh: take("josh", join(dir, "josh.mp4"), 24938),
          ian: take("ian", join(dir, "foz.mp4"), 24939),
        },
      },
    ],
  };
}

export function share(
  preset: SharePreset,
  corner: Corner = "bottomRight",
  start = 740 * 24,
): Timeline {
  return {
    frames: 48,
    markers: [],
    sounds: [],
    shots: [
      {
        out: range(0, 48),
        decision: null,
        source: {
          kind: "hosts",
          part: "pt1",
          start,
          layout: { kind: "share", share: "terminal", preset, corner },
        },
      },
    ],
  };
}

/** Episode 30 as prepared for the editor, with the share that starts mid-take at frame 21195. */
export function preparedShare({ dir, library }: { dir: string; library: string }): Episode {
  return {
    number: 30,
    dir,
    frames: 24936,
    assets: assets(library),
    parts: [
      {
        id: "pt1",
        offset: 0,
        frames: 24936,
        claps: [],
        shares: [
          {
            id: "screenshare1",
            active: [range(21195, 24936)],
            media: {
              path: join(library, "ep30/pt1/screenshare1.mp4"),
              width: 1920,
              height: 970,
              frames: 24936,
              hasAudio: false,
              hasVideo: true,
            },
          },
        ],
        takes: {
          josh: take("josh", join(dir, "josh_prepped.mov"), 24936),
          ian: take("ian", join(dir, "ian_prepped.mov"), 24936),
        },
      },
    ],
  };
}

/** Two-up until `change` frames in, then the share over the same take with no cut. */
export function shareStarts(start: number, change: number, share = "screenshare1"): Timeline {
  const part = "pt1";
  return {
    frames: 48,
    markers: [],
    sounds: [],
    shots: [
      {
        out: range(0, change),
        decision: null,
        source: { kind: "hosts", part, start, layout: { kind: "twoUp" } },
      },
      {
        out: range(change, 48),
        decision: null,
        source: {
          kind: "hosts",
          part,
          start: start + change,
          layout: { kind: "share", share, preset: "overlay", corner: "bottomRight" },
        },
      },
    ],
  };
}
