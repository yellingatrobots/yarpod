// Goal: only what plays in the range affects the command and cache identity.
// Method: move and trim the same edit, then inspect the generated FFmpeg graphs.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { range, type Range } from "../../src/core/time.ts";
import type { ChunkRequest, ShotSource, Timeline } from "../../src/core/types.ts";
import { cacheKey, planChunk, planStill, type Plan } from "../../src/render/plan.ts";
import { edit, insert, prepared, raw, share, shareStarts } from "./fixtures.ts";

const episode = prepared({ dir: "/takes", library: "/library" });
const timeline = edit(episode, insert("/library"));
const request: ChunkRequest = { kind: "video", quality: "preview", range: range(0, 48) };

function key(plan: Plan, stamp = { size: 10n, mtimeNs: 123n }) {
  return cacheKey(plan, new Map(plan.paths.map((path) => [path, stamp])));
}

function command(kind: ChunkRequest["kind"], span: Range) {
  return planChunk(episode, timeline, { ...request, kind, range: span }).args.join(" ");
}

const offset = fc.integer({ min: 1, max: 10000 });
const start = fc.integer({ min: 0, max: timeline.frames - 48 });

test.prop([start, offset])(
  "unrelated edits can move a chunk without invalidating either stream",
  (at, shift) => {
    const move = (out: Range) => range(out.start + shift, out.end + shift);
    const changed: Timeline = {
      frames: timeline.frames + shift,
      markers: [{ out: at + shift, decision: "unrelated", kind: "show" }],
      shots: [
        { out: range(0, shift), decision: null, source: { kind: "black" } },
        ...timeline.shots.map((shot) => ({ ...shot, decision: "renamed", out: move(shot.out) })),
      ],
      sounds: [
        {
          out: range(0, shift),
          gainDb: 0,
          source: { kind: "file", media: episode.assets.closing, start: 0 },
          role: "closing",
          decision: null,
        },
        ...timeline.sounds.map((sound) => ({ ...sound, out: move(sound.out) })),
      ],
    };
    for (const kind of ["video", "audio"] as const) {
      const before = { ...request, kind, range: range(at, at + 48) };
      const after = { ...before, range: move(before.range) };
      expect(key(planChunk(episode, changed, after))).toBe(
        key(planChunk(episode, timeline, before)),
      );
    }
  },
);

test.prop([fc.integer({ min: 1, max: 46 })])(
  "splitting a continuous shot across decisions changes neither arguments nor key",
  (split) => {
    for (const source of [
      { kind: "hosts", part: "recording", start: 17, layout: { kind: "twoUp" } },
      { kind: "clip", media: episode.assets.opening, start: 9 },
      { kind: "black" },
    ] as const) {
      const whole = { ...timeline, shots: [{ source, out: request.range, decision: null }] };
      const shots = [0, split, split + 1].map((at, i) => ({
        decision: `split-${i}`,
        out: range(at, [split, split + 1, 48][i]!),
        source:
          source.kind === "black"
            ? source
            : { ...structuredClone(source), start: source.start + at },
      }));
      const original = planChunk(episode, whole, request);
      const divided = planChunk(episode, { ...timeline, shots }, request);
      expect(divided.args).toEqual(original.args);
      expect(key(divided)).toBe(key(original));
    }
  },
);

it("retains an actual cut or layout change between adjacent shots", () => {
  const first = { kind: "hosts", part: "recording", start: 0, layout: { kind: "twoUp" } } as const;
  const cut = (source: ShotSource) =>
    planChunk(
      episode,
      {
        ...timeline,
        shots: [
          { out: range(0, 24), source: first, decision: null },
          { out: range(24, 48), source, decision: null },
        ],
      },
      request,
    );
  expect(cut({ ...first, start: 25 }).args.join(" ")).toContain("concat=n=2");
  expect(
    cut({ ...first, start: 24, layout: { kind: "single", host: "josh" } }).args.join(" "),
  ).toContain("concat=n=2");
});

test.prop([offset])("a change to the requested source time invalidates both streams", (shift) => {
  const changed: Timeline = {
    ...timeline,
    shots: timeline.shots.map(({ source, ...shot }) => ({
      ...shot,
      source: source.kind === "hosts" ? { ...source, start: source.start + shift } : source,
    })),
    sounds: timeline.sounds.map(({ source, ...sound }) => ({
      ...sound,
      source: { ...source, start: source.start + shift },
    })),
  };
  for (const kind of ["video", "audio"] as const) {
    const chunk = { ...request, kind };
    expect(key(planChunk(episode, changed, chunk))).not.toBe(
      key(planChunk(episode, timeline, chunk)),
    );
  }
});

it("uses only the clipped portion, even when the shot and sound start earlier", () => {
  for (const kind of ["video", "audio"] as const) {
    const chunk = { ...request, kind, range: range(115, 150) };
    const source = { start: 19, media: episode.assets.opening };
    const trimmed: Timeline = {
      ...timeline,
      shots: [{ decision: null, out: chunk.range, source: { ...source, kind: "clip" } }],
      sounds: [
        {
          gainDb: 0,
          out: chunk.range,
          source: { ...source, kind: "file" },
          role: "opening",
          decision: null,
        },
      ],
    };
    expect(key(planChunk(episode, trimmed, chunk))).toBe(key(planChunk(episode, timeline, chunk)));
  }
});

it("keys only the relevant stream, all input stamps, path, quality and still size", () => {
  const changed = {
    ...timeline,
    sounds: timeline.sounds.map((sound) => ({ ...sound, gainDb: -8 })),
  };
  for (const kind of ["video", "audio"] as const) {
    const chunk = { ...request, kind };
    const plan = planChunk(episode, timeline, chunk);
    expect(key(plan) === key(planChunk(episode, changed, chunk))).toBe(kind === "video");
    expect(key(plan)).not.toBe(key(planChunk(episode, timeline, { ...chunk, quality: "final" })));
    expect(key(plan)).not.toBe(
      key(planChunk(prepared({ dir: "/elsewhere", library: "/library" }), timeline, chunk)),
    );
    expect(key(plan)).not.toBe(key(plan, { size: 11n, mtimeNs: 123n }));
    expect(key(plan)).not.toBe(key(plan, { size: 10n, mtimeNs: 124n }));
    expect(() => cacheKey(plan, new Map())).toThrow(/missing file stamp/);
  }
  expect(key(planStill(episode, timeline, 0, 320))).not.toBe(
    key(planStill(episode, timeline, 0, 640)),
  );
});

it("seeks just the cameras in view, concatenates shots and encodes from a keyframe", () => {
  const pair = command("video", range(0, 48));
  expect(pair).toContain("-ss 599.875");
  expect(pair).toContain("trim=start_frame=3:end_frame=51");
  expect(pair.match(/crop=640:720:320:0/g)).toHaveLength(2);
  expect(pair).toContain("hstack");
  expect(pair).toContain("-preset veryfast -crf 23 -g 48 -bf 0");
  expect(pair).toContain("-movflags +frag_keyframe+empty_moov+default_base_moof -f mp4");
  const single = command("video", range(48, 96));
  expect(single).not.toContain("josh");
  expect(single).toContain("ian_prepped.mov");
  expect(single).not.toContain("hstack");
  const split = command("video", range(671, 673));
  expect(split).toContain("crab_fired_compute.mp4");
  expect(split).toContain("color=black:s=1280x720:r=24,trim=end_frame=1");
  expect(split).toContain("concat=n=2:v=1:a=0");
  expect(split).toContain("-frames:v 2");
  const final = planChunk(episode, timeline, { ...request, quality: "final" });
  expect(final.args.join(" ")).toContain("-preset medium -crf 18");
});

it("seeks PCM only; aligns primed decoders to timestamps and checks each last sample separately", () => {
  const chunk = { ...request, kind: "audio" } as const;
  const pcm = new Set([episode.parts[0]!.takes.josh.media.path]);
  const args = planChunk(episode, timeline, chunk, pcm).args;
  expect(args.filter((arg) => arg === "-ss")).toHaveLength(1);
  expect(args.join(" ")).toContain("-ss 599.5");
  expect(args.join(" ")).toContain("async=1:first_pts=0");
  expect(args.join(" ").match(/atrim=start_sample=95999,/g)).toHaveLength(2);
  expect(args.join(" ")).toContain("-f null -");
});

it("sums both mics, the opening overhang and delayed music at their gains", () => {
  const mix = command("audio", range(622, 630));
  expect(mix).toContain("anullsrc=r=48000:cl=stereo,atrim=end_sample=16000");
  expect(mix).toContain("opening_sequence.mp4");
  expect(mix).toContain("josh_prepped.mov");
  expect(mix).toContain("ian_prepped.mov");
  expect(mix).toContain("POOR BUT HONEST s.AIF");
  expect(mix).toContain("pan=stereo|FL=FL+FC|FR=FR+FC");
  expect(mix).toContain("atrim=start_sample=14000:end_sample=26000");
  expect(mix).toContain("volume=-10dB,adelay=4000S:all=1");
  expect(mix).toContain("amix=inputs=5:duration=first:normalize=0");
  expect(mix).toContain("-c:a flac -sample_fmt s16 -bits_per_raw_sample 16 -frame_size 4000");
  expect(mix).not.toContain("crab_fired_compute.mp4");
  expect(command("audio", range(624, 630))).not.toContain("opening_sequence.mp4");
});

it("covers the screen without padding and places both hosts in each corner", () => {
  const episode = raw("/library");
  for (const [corner, x, y] of [
    ["topLeft", 24, 24],
    ["topRight", 936, 24],
    ["bottomLeft", 24, 516],
    ["bottomRight", 936, 516],
  ] as const) {
    const graph = planChunk(episode, share("overlay", corner), request).args.join(" ");
    expect(graph).toContain("force_original_aspect_ratio=increase");
    expect(graph).toContain("crop=1280:720,drawbox");
    expect(graph).not.toContain("pad=");
    expect(graph).toContain(`drawbox=x=${x - 2}:y=${y - 2}:w=324:h=184:color=0x101014:t=2`);
    expect(graph).toContain(`overlay=${x}:${y}`);
    expect(graph).toContain(`overlay=${x + 160}:${y}`);
  }
  expect(key(planChunk(episode, share("loupe"), request))).toBe(
    key(planChunk(episode, share("overlay"), request)),
  );
  expect(key(planChunk(episode, share("rail"), request))).not.toBe(
    key(planChunk(episode, share("shelf"), request)),
  );
});

it("uses measured solo rectangles with an audio-only second take", () => {
  const episode = raw("/library");
  const part = episode.parts[0]!;
  const ian = part.takes.ian;
  const solo = {
    ...episode,
    parts: [
      {
        ...part,
        takes: { ...part.takes, ian: { ...ian, media: { ...ian.media, hasVideo: false } } },
      },
    ],
  };
  const graph = (preset: "rail" | "shelf" | "overlay") =>
    planChunk(solo, share(preset), request).args.join(" ");
  expect(graph("overlay")).not.toContain("foz.mp4");
  expect(graph("overlay")).toContain("overlay=1096:516");
  for (const preset of ["rail", "shelf"] as const) {
    for (const input of [episode, solo]) {
      const args = planChunk(input, share(preset), request).args.join(" ");
      expect(args).toContain("force_original_aspect_ratio=decrease");
      expect(args).toContain("force_divisible_by=2:reset_sar=1,pad=1280:720");
    }
  }
  expect(graph("rail")).toContain("overlay=982:192");
  expect(graph("shelf")).toContain("overlay=0:248");
});

it("rejects empty or invalid requests and gaps in picture", () => {
  expect(() => planChunk(episode, timeline, { ...request, range: range(1, 1) })).toThrow(/empty/);
  expect(() => planChunk(episode, timeline, { ...request, range: range(719, 721) })).toThrow(
    /past end/,
  );
  expect(() => planChunk(episode, { ...timeline, shots: [] }, request)).toThrow(/picture ends/);
  expect(() => planStill(episode, timeline, 720, 1)).toThrow(/past end/);
  expect(() => planStill(episode, timeline, 0, 0)).toThrow(/width/);
});

/** The files a plan opens, in input order. */
function opened(plan: Plan): string[] {
  return plan.args.flatMap((arg, i) => (arg === "-i" ? [plan.args[i + 1]!] : []));
}

/**
 * Fails unless every pad of the graph is connected: each input stream and
 * each filter output is read exactly once, by a filter or by `-map`.
 */
function checkPads(plan: Plan) {
  const graph = plan.args[plan.args.indexOf("-filter_complex") + 1]!;
  const labels = /\[[^\]]+\]/g;
  const written: string[] = [];
  const read: string[] = plan.args.filter((_, i) => plan.args[i - 1] === "-map");
  for (const chain of graph.split(";")) {
    const heads = /^(?:\[[^\]]+\])*/.exec(chain)![0];
    const tails = /(?:\[[^\]]+\])*$/.exec(chain)![0];
    expect(tails).not.toBe("");
    expect(chain.slice(heads.length, chain.length - tails.length)).not.toMatch(/[[\]]/);
    read.push(...(heads.match(labels) ?? []));
    written.push(...tails.match(labels)!);
  }
  const streams = opened(plan).map((_, i) => new RegExp(`^\\[${i}:[va]:0\\]$`));
  expect(new Set(written).size).toBe(written.length);
  expect(read.filter((label) => !/^\[\d+:/.test(label)).toSorted()).toEqual(written.toSorted());
  for (const stream of streams) expect(read.filter((label) => stream.test(label))).toHaveLength(1);
  expect(read.filter((label) => /^\[\d+:/.test(label))).toHaveLength(streams.length);
}

it("never lets ffmpeg rebuild the graph when a picture input changes its frame properties", () => {
  const plan = planChunk(raw("/library"), shareStarts(21166, 29, "terminal"), request);
  expect(opened(plan)).toHaveLength(5);
  const args = plan.args.join(" ");
  expect(args.match(/-threads 3 -reinit_filter 0 -ss \S+ -t \S+ -i /g)).toHaveLength(5);
  checkPads(plan);
  const sound = planChunk(episode, timeline, { ...request, kind: "audio" });
  expect(sound.args).not.toContain("-reinit_filter");
  checkPads(sound);
});

const shotKind = fc.constantFrom(
  "twoUp",
  "josh",
  "ian",
  "overlay",
  "rail",
  "shelf",
  "clip",
  "black",
);
const legs = fc.array(
  fc.record({
    kind: shotKind,
    frames: fc.integer({ min: 1, max: 60 }),
    // Mostly close to where the last shot stopped, sometimes far away.
    jump: fc.oneof(fc.integer({ min: -200, max: 200 }), fc.integer({ min: 1000, max: 5000 })),
  }),
  { minLength: 1, maxLength: 8 },
);

test.prop([legs, fc.nat(), fc.nat(), fc.constantFrom("video", "audio")])(
  "connects every pad, and guards every picture input against a rebuilt graph",
  (shots, from, length, kind) => {
    const episode = raw("/library");
    const part = episode.parts[0]!;
    const files = {
      josh: part.takes.josh.media.path,
      ian: part.takes.ian.media.path,
      share: part.shares[0]!.media.path,
      clip: episode.assets.opening.path,
    };
    const reads: { path: string; out: Range; start: number }[] = [];
    const cuts: Timeline["shots"][number][] = [];
    const sounds: Timeline["sounds"][number][] = [];
    let total = 0;
    let source = 8000;
    for (const { kind: shot, frames, jump } of shots) {
      const out = range(total, total + frames);
      source = Math.max(0, source + jump);
      const start = shot === "clip" ? source % 400 : source;
      const hosts = (layout: Extract<ShotSource, { kind: "hosts" }>["layout"]) =>
        ({ kind: "hosts", part: "pt1", start, layout }) as const;
      const read = (...paths: string[]) =>
        reads.push(...paths.map((path) => ({ path, out, start })));
      if (shot === "black") cuts.push({ out, decision: null, source: { kind: "black" } });
      else if (shot === "clip") {
        read(files.clip);
        cuts.push({
          out,
          decision: null,
          source: { kind: "clip", media: episode.assets.opening, start },
        });
      } else if (shot === "twoUp") {
        read(files.josh, files.ian);
        cuts.push({ out, decision: null, source: hosts({ kind: "twoUp" }) });
      } else if (shot === "josh" || shot === "ian") {
        read(files[shot]);
        cuts.push({ out, decision: null, source: hosts({ kind: "single", host: shot }) });
      } else {
        read(files.share, files.josh, files.ian);
        const layout = {
          kind: "share",
          share: "terminal",
          preset: shot,
          corner: "topLeft",
        } as const;
        cuts.push({ out, decision: null, source: hosts(layout) });
      }
      source += frames;
      total = out.end;
      sounds.push({
        out,
        gainDb: 0,
        source: { kind: "host", part: "pt1", host: "josh", start: source },
        role: "host",
        decision: null,
      });
    }
    const built: Timeline = { frames: total, markers: [], sounds, shots: cuts };
    const first = from % built.frames;
    const asked = range(first, first + 1 + (length % (built.frames - first)));
    const plan = planChunk(episode, built, { kind, quality: "preview", range: asked });
    checkPads(plan);
    if (kind === "audio") return;
    // One input per file that a shot in the request shows, each of them guarded.
    const shown = reads.filter(({ out }) => out.start < asked.end && asked.start < out.end);
    for (const path of Object.values(files)) {
      expect(opened(plan).includes(path)).toBe(shown.some((read) => read.path === path));
    }
    const guards = plan.args.filter(
      (arg, i) => arg === "-reinit_filter" && plan.args[i + 1] === "0",
    );
    expect(guards).toHaveLength(opened(plan).length);
  },
);
