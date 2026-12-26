// Goal: what `parseDecisions` and `parseEpisode` let through is what `derive` can rely on,
// and everything else is refused with a reason.
// Method: generated valid sets survive the trip through JSON and derive without an
// assertion failing; one example per rule shows the refusal.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { derive } from "../../src/core/derive.ts";
import { DecisionError, parseDecisions, parseEpisode } from "../../src/core/parse.ts";
import type { Range } from "../../src/core/time.ts";
import type { Decision, Episode, HostId, Media, VoiceOver } from "../../src/core/types.ts";
import {
  aScenario,
  anEpisode,
  art,
  closing,
  coldOpen,
  cover,
  cut,
  episodeOf,
  media,
  picture,
  segment,
  show,
  voiceOver,
} from "./scenario.ts";

const throughJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("parseDecisions", () => {
  test.prop([aScenario])("accepts every valid set, unchanged, and it derives", (given) => {
    const parsed = parseDecisions(throughJson(given.decisions), given.episode);
    expect(parsed).toEqual(given.decisions);
    expect(derive(given.episode, parsed).frames).toBeGreaterThan(0);
  });

  test.prop([aScenario])("what it returns parses to itself", (given) => {
    const parsed = parseDecisions(throughJson(given.decisions), given.episode);
    expect(parseDecisions(throughJson(parsed), given.episode)).toEqual(parsed);
  });

  test.prop([aScenario])(
    "reads a voice-over stored as a bare file as that recording: whole, 8 frames in, not finalized",
    (given) => {
      const slotted = (decision: Decision) =>
        (decision.kind === "segment" || decision.kind === "closing") &&
        decision.slot.voiceOver !== null
          ? { decision, slot: decision.slot, recorded: decision.slot.voiceOver.recorded }
          : null;
      const stored = given.decisions.map((decision) => {
        const found = slotted(decision);
        if (found === null) return decision;
        return { ...decision, slot: { ...found.slot, voiceOver: found.recorded } };
      });
      const expected = given.decisions.map((decision) => {
        const found = slotted(decision);
        if (found === null) return decision;
        const { recorded } = found;
        const range = { start: 0, end: recorded.frames };
        const read: VoiceOver = { recorded, finalized: null, range, offset: 8 };
        return { ...decision, slot: { ...found.slot, voiceOver: read } };
      });
      const parsed = parseDecisions(throughJson(stored), given.episode);
      expect(parsed).toEqual(expected);
      expect(parseDecisions(throughJson(parsed), given.episode)).toEqual(parsed);
    },
  );

  /** One way to break each rule about a voice-over, and the field the refusal names. */
  const breakages: [string, (voice: VoiceOver) => unknown, RegExp][] = [
    [
      "a recording without a frame",
      (voice) => ({ ...voice, recorded: { ...voice.recorded, frames: 0 } }),
      /has a voice-over whose recorded has no frame/,
    ],
    [
      "a recording without sound",
      (voice) => ({ ...voice, recorded: { ...voice.recorded, hasAudio: false } }),
      /has a voice-over whose recorded has no sound/,
    ],
    [
      "a finalized file without sound",
      (voice) => ({ ...voice, finalized: { ...voice.recorded, hasAudio: false } }),
      /has a voice-over whose finalized has no sound/,
    ],
    [
      "a finalized file a frame longer than the recording",
      (voice) => {
        const frames = voice.recorded.frames + 1;
        return { ...voice, finalized: { ...voice.recorded, frames } };
      },
      /has a voice-over whose finalized has \d+ frames, not the \d+ of its recorded/,
    ],
    [
      "a finalized file a frame shorter than the recording",
      (voice) => {
        const frames = voice.recorded.frames - 1;
        return { ...voice, finalized: { ...voice.recorded, frames } };
      },
      /has a voice-over whose finalized has \d+ frames, not the \d+ of its recorded/,
    ],
    [
      "a finalized file that is the recording itself, which podio never bleeped",
      (voice) => ({ ...voice, finalized: { ...voice.recorded } }),
      /has a voice-over whose finalized is the same file as its recorded/,
    ],
    [
      "a finalized file that is missing",
      (voice) => ({ ...voice, finalized: undefined }),
      /slot\.voiceOver\.finalized is not an object/,
    ],
    [
      "an empty range",
      (voice) => ({ ...voice, range: { start: voice.range.start, end: voice.range.start } }),
      /has a voice-over whose range is empty/,
    ],
    [
      "a range a frame past the recording",
      (voice) => {
        const end = voice.recorded.frames + 1;
        return { ...voice, range: { start: voice.range.start, end } };
      },
      /has a voice-over whose range ends at frame \d+, past the \d+ frames of its recorded/,
    ],
    [
      "a range that ends before it starts",
      (voice) => ({ ...voice, range: { start: voice.range.end, end: voice.range.start } }),
      /slot\.voiceOver\.range ends before it starts/,
    ],
    [
      "an offset before the slot",
      (voice) => ({ ...voice, offset: -1 }),
      /slot\.voiceOver\.offset is not a whole number of frames, zero or more/,
    ],
    [
      "an offset that is not whole frames",
      (voice) => ({ ...voice, offset: voice.offset + 0.5 }),
      /slot\.voiceOver\.offset is not a whole number of frames, zero or more/,
    ],
  ];
  test.prop([aScenario, fc.nat(), fc.constantFrom(...breakages)])(
    "refuses a voice-over that breaks one rule, naming the field",
    (given, pick, [_name, broken, message]) => {
      const filled = given.decisions.flatMap((decision, index) =>
        (decision.kind === "segment" || decision.kind === "closing") &&
        decision.slot.voiceOver !== null
          ? [{ index, decision, voice: decision.slot.voiceOver }]
          : [],
      );
      fc.pre(filled.length > 0);
      const { index, decision, voice } = filled[pick % filled.length]!;
      const changed = given.decisions.map((other, at) =>
        at === index
          ? { ...decision, slot: { ...decision.slot, voiceOver: broken(voice) } }
          : other,
      );
      expect(() => parseDecisions(throughJson(changed), given.episode)).toThrow(DecisionError);
      expect(() => parseDecisions(throughJson(changed), given.episode)).toThrow(message);
    },
  );

  const active = [{ start: 0, end: 200 }];
  const whole = episodeOf([{ frames: 1000, shares: [active] }, { frames: 1000 }]);
  // The share stopped recording after 200 frames.
  const first = whole.parts[0]!;
  const shares = first.shares.map((made) => ({ ...made, media: { ...made.media, frames: 200 } }));
  const episode: Episode = { ...whole, parts: [{ ...first, shares }, whole.parts[1]!] };
  const share = (id: string) => {
    return { kind: "share", share: id, preset: "overlay", corner: "bottomRight" } as const;
  };
  const twoUp = { kind: "twoUp" } as const;
  const mute: Media = { ...media("/mute.mp4", 100), hasAudio: false };
  const valid: Decision[] = [
    coldOpen(0, 100),
    show(100, 2000),
    cut("a", 300, 400, cover("josh", "ian")),
    cut("b", 400, 500),
    segment("s", 500),
    picture("p", 100, 200, share("screenshare1")),
    closing(),
  ];

  it("accepts the set the refusals below are made from", () => {
    expect(parseDecisions(throughJson(valid), episode)).toEqual(valid);
  });

  const refusals: [string, Decision[], RegExp][] = [
    ["an empty id", [...valid, cut("", 600, 700)], /no id/],
    ["an id used twice", [...valid, cut("a", 600, 700)], /two decisions have the id "a"/],
    ["no show", valid.slice(0, 1), /no show/],
    ["two shows", [...valid, show(100, 2000, "again")], /more than one show/],
    ["two cold opens", [...valid, coldOpen(0, 50, "again")], /more than one cold open/],
    ["two closings", [...valid, closing({}, "again")], /more than one closing/],
    ["an empty range", [...valid, cut("c", 600, 600)], /cut "c" has an empty range/],
    ["a range past the episode", [show(0, 2001)], /past the end of the episode/],
    ["a cold open inside the show", [show(0, 2000), coldOpen(0, 100)], /overlaps the show/],
    ["a cut across the show's edge", [...valid, cut("c", 50, 150)], /not wholly inside/],
    ["a cut outside both", [show(100, 900), cut("c", 900, 950)], /not wholly inside/],
    ["cuts that overlap", [...valid, cut("c", 350, 450)], /cuts "a" and "c" overlap/],
    ["a segment outside the show", [...valid, segment("t", 2000)], /outside the show/],
    ["a segment at the first frame of a cut", [...valid, segment("t", 300)], /inside a cut/],
    ["two segments at one frame", [...valid, segment("t", 500)], /two segments start at/],
    ["pictures that overlap", [...valid, picture("q", 150, 250, twoUp)], /pictures "p" and "q"/],
    [
      "a share the part does not have",
      [...valid, picture("q", 1100, 1200, share("screenshare1"))],
      /part "pt2" does not have/,
    ],
    [
      "a share across two parts",
      [...valid, picture("q", 900, 1100, share("screenshare1"))],
      /more than one part/,
    ],
    [
      "a music head shorter than the least",
      [...valid, segment("t", 600, { musicHeadFrames: 95 })],
      /fewer than 96/,
    ],
    [
      "a slot video without a frame",
      [...valid, segment("t", 600, { video: media("/empty.mp4", 0) })],
      /video without a frame/,
    ],
    [
      "a slot video without a picture",
      [...valid, segment("t", 600, { video: media("/sound.wav", 100, "audio") })],
      /segment "t" has a video without a picture/,
    ],
    [
      "a voice-over without sound",
      [...valid, segment("t", 600, { voiceOver: voiceOver(mute) })],
      /segment "t" has a voice-over whose recorded has no sound/,
    ],
    [
      "a voice-over whose finalized file has another length than its recording",
      [
        ...valid,
        segment("t", 600, {
          voiceOver: voiceOver(media("/voice.wav", 100, "audio"), {
            finalized: media("/final.wav", 99, "audio"),
          }),
        }),
      ],
      /segment "t" has a voice-over whose finalized has 99 frames, not the 100 of its recorded/,
    ],
    [
      "a voice-over whose Out is past its recording",
      [
        ...valid,
        segment("t", 600, {
          voiceOver: voiceOver(media("/voice.wav", 100, "audio"), {
            range: { start: 0, end: 101 },
          }),
        }),
      ],
      /segment "t" has a voice-over whose range ends at frame 101, past the 100 frames of its recorded/,
    ],
    [
      "a music head that runs past the music",
      [...valid, segment("t", 600, { musicHeadFrames: 5444 })],
      /frame 5451 of the music, which has 5450/,
    ],
    [
      "a slot video whose path is not absolute",
      [...valid, segment("t", 600, { video: media("clip.mp4", 100) })],
      /slot\.video\.path "clip\.mp4" is not an absolute path/,
    ],
    [
      "a slot video whose path has a NUL in it",
      [...valid, segment("t", 600, { video: media("/clip\u0000.mp4", 100) })],
      /slot\.video\.path has a control character at 5/,
    ],
    [
      "a voice-over whose path has a line break in it",
      [...valid, segment("t", 600, { voiceOver: voiceOver(media("/voice\n.wav", 100, "audio")) })],
      /slot\.voiceOver\.recorded\.path has a control character at 6/,
    ],
    [
      "a slot video longer than 24 hours",
      [...valid.slice(0, -1), closing({ video: media("/long.mp4", 2_073_601) })],
      /more than 24 hours of frames/,
    ],
    [
      "a cover leg longer than 24 hours",
      [...valid, cut("c", 600, 700, cover("josh", "ian", 2_073_601))],
      /more than 24 hours of frames/,
    ],
    [
      "a picture of a share past the share's end",
      [...valid, picture("q", 200, 300, share("screenshare1"))],
      /picture "q" shows share "screenshare1" to frame 300, past its 200 frames/,
    ],
    [
      "more than 2000 decisions",
      [...valid, ...Array.from({ length: 1994 }, (_, index) => segment(`n${index}`, 600 + index))],
      /2001 decisions, more than 2000/,
    ],
  ];
  it.each(refusals)("refuses %s", (_name, decisions, message) => {
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(DecisionError);
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(message);
  });

  it("accepts one art decision, with its prompts as written", () => {
    const kept = [...valid, art("  Two plush hosts.\n", "")];
    expect(parseDecisions(throughJson(kept), episode)).toEqual(kept);
  });

  const artRefusals: [string, unknown[], RegExp][] = [
    ["two art decisions", [...valid, art("a"), art("b")], /two decisions have the id "art"/],
    ["an art decision under another id", [...valid, art("a", "b", "art-2")], /art "art-2" .*"art"/],
    ["another decision under the id art", [...valid, cut("art", 600, 700)], /cut "art" .*art/],
    [
      "an art decision without a thumbnail prompt",
      [...valid, { ...art("a"), thumbnailPrompt: undefined }],
      /thumbnailPrompt is not text/,
    ],
    [
      "an art decision whose cover prompt is not text",
      [...valid, { ...art(), coverPrompt: 7 }],
      /coverPrompt is not text/,
    ],
  ];
  it.each(artRefusals)("refuses %s", (_name, decisions, message) => {
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(DecisionError);
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(message);
  });

  it("reads back the still, the model and the length picked for a slot, and refuses another length", () => {
    const picked = { still: "/state/a.png", model: "kling-4-5-preview" };
    for (const seconds of [8, 10, 12] as const) {
      const decisions = [show(0, 2000), segment("s", 10, { ...picked, seconds })];
      expect(parseDecisions(throughJson(decisions), episode)).toEqual(decisions);
    }
    const wrong = segment("s", 10, { ...picked, seconds: 9 as never });
    expect(() => parseDecisions(throughJson([show(0, 2000), wrong]), episode)).toThrow(/seconds/);
  });

  it("refuses a cover leg that is not whole frames, zero or more", () => {
    for (const frames of [-1, 1.5]) {
      const legs = { before: { host: "josh", frames }, after: { host: "ian", frames: 0 } };
      const decisions = [show(0, 2000), { ...cut("c", 300, 400), cover: legs }];
      expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(DecisionError);
      expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(
        /cover\.before\.frames/,
      );
    }
  });

  it("reads a cut stored without its audio as cut where the picture is, for both hosts", () => {
    const { audio, ...stored } = cut("c", 300, 400);
    expect(audio).toEqual({ josh: { in: 0, out: 0 }, ian: { in: 0, out: 0 } });
    const parsed = parseDecisions(throughJson([show(0, 2000), stored]), episode);
    expect(parsed).toEqual([show(0, 2000), { ...stored, audio }]);
  });

  const zero = { in: 0, out: 0 };
  it("accepts a cut's audio at the edge of each rule", () => {
    for (const josh of [
      { in: 100, out: 100 },
      { in: -100, out: -100 },
      { in: -2_073_600, out: 2_073_600 },
    ]) {
      const decisions = [show(0, 2000), cut("c", 300, 400, null, { josh, ian: zero })];
      expect(parseDecisions(throughJson(decisions), episode)).toEqual(decisions);
    }
  });

  // Each for a cut of 100 frames.
  const audioRefusals: [string, unknown, RegExp][] = [
    [
      "an in that is not whole",
      { josh: { in: 1.5, out: 2 }, ian: zero },
      /decisions\[1\]\.audio\.josh\.in is not a whole number/,
    ],
    [
      "an out that is not a number",
      { josh: zero, ian: { in: 0, out: "3" } },
      /audio\.ian\.out is not a whole number/,
    ],
    ["an out that is missing", { josh: { in: 0 }, ian: zero }, /audio\.josh\.out is not a whole/],
    [
      "an in after its out",
      { josh: { in: 3, out: 2 }, ian: zero },
      /audio\.josh\.in is 3, later than its out of 2/,
    ],
    [
      "an in past the cut's own frames",
      { josh: zero, ian: { in: 101, out: 101 } },
      /audio\.ian\.in is 101, past the 100 frames of the cut/,
    ],
    [
      "an out before the cut's own frames",
      { josh: { in: -101, out: -101 }, ian: zero },
      /audio\.josh\.out is -101, before the 100 frames of the cut/,
    ],
    [
      "an offset of more than 24 hours",
      { josh: { in: -2_073_601, out: 0 }, ian: zero },
      /audio\.josh\.in is more than 24 hours/,
    ],
    ["one host only", { josh: zero }, /audio\.ian is not an object/],
    ["nothing in it", null, /decisions\[1\]\.audio is not an object/],
  ];
  it.each(audioRefusals)("refuses a cut's audio with %s", (_name, audio, message) => {
    const decisions = [show(0, 2000), { ...cut("c", 300, 400), audio }];
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(DecisionError);
    expect(() => parseDecisions(throughJson(decisions), episode)).toThrow(message);
  });

  it("refuses what is not a list of decisions, naming the place", () => {
    expect(() => parseDecisions({}, episode)).toThrow(DecisionError);
    expect(() => parseDecisions([{ ...show(0, 10), kind: "fade" }], episode)).toThrow(
      /decisions\[0\]\.kind/,
    );
    expect(() => parseDecisions([{ ...show(0, 10), range: { start: 5 } }], episode)).toThrow(
      /decisions\[0\]\.range\.end/,
    );
    expect(() => parseDecisions([{ ...cut("c", 1, 2), cover: undefined }], episode)).toThrow(
      /decisions\[0\]\.cover/,
    );
  });
});

describe("parseEpisode", () => {
  test.prop([anEpisode])("accepts every generated episode, unchanged", (episode) => {
    expect(parseEpisode(throughJson(episode))).toEqual(episode);
  });

  test.prop([anEpisode, fc.nat(), fc.integer({ min: -5, max: 5 })])(
    "refuses a part that is not as long as its shortest take",
    (given, pick, change) => {
      fc.pre(change !== 0);
      const index = pick % given.parts.length;
      // The offsets and the total agree with the changed length, so only it is wrong.
      const parts = given.parts.map((part, at) => ({
        ...part,
        frames: part.frames + (at === index ? change : 0),
        offset: part.offset + (at > index ? change : 0),
      }));
      const changed = { ...given, parts, frames: given.frames + change };
      expect(() => parseEpisode(throughJson(changed))).toThrow(
        new RegExp(`parts\\[${index}\\]\\.frames is not \\d+, the length of its shortest take`),
      );
    },
  );

  test.prop([anEpisode])(
    "lays the parts end to end, each as long as its shortest take",
    (given) => {
      const parsed = parseEpisode(throughJson(given));
      let offset = 0;
      for (const part of parsed.parts) {
        expect(part.offset).toBe(offset);
        expect(part.frames).toBe(
          Math.min(part.takes.josh.media.frames, part.takes.ian.media.frames),
        );
        offset += part.frames;
      }
      expect(parsed.frames).toBe(offset);
    },
  );

  const episode = episodeOf([
    { frames: 1000, shares: [[{ start: 100, end: 300 }]] },
    { frames: 800 },
  ]);
  const [first, second] = episode.parts as [Episode["parts"][0], Episode["parts"][0]];
  const withAsset = (name: keyof Episode["assets"], change: Partial<Media>): unknown => {
    return {
      ...episode,
      assets: { ...episode.assets, [name]: { ...episode.assets[name], ...change } },
    };
  };
  const withTake = (change: Partial<Media>): unknown => {
    const josh = { ...first.takes.josh, media: { ...first.takes.josh.media, ...change } };
    return { ...episode, parts: [{ ...first, takes: { ...first.takes, josh } }, second] };
  };
  const withShare = (change: object): unknown => {
    return {
      ...episode,
      parts: [{ ...first, shares: [{ ...first.shares[0], ...change }] }, second],
    };
  };
  const withAway = (away: Partial<Record<HostId, Range[]>>): unknown => {
    const josh = { ...first.takes.josh, away: away.josh ?? [] };
    const ian = { ...first.takes.ian, away: away.ian ?? [] };
    return { ...episode, parts: [{ ...first, takes: { josh, ian } }, second] };
  };
  const shareMedia = first.shares[0]!.media;
  const refusals: [string, unknown, RegExp][] = [
    ["what is not an object", [], /episode is not an object/],
    ["no parts", { ...episode, parts: [] }, /episode\.parts is empty/],
    ["a length that is not the sum of the parts", { ...episode, frames: 1799 }, /sum of the parts/],
    [
      "a part that does not start where the last ended",
      { ...episode, parts: [episode.parts[0], { ...episode.parts[1], offset: 999 }] },
      /parts\[1\]\.offset is not 1000/,
    ],
    [
      "two parts with one id",
      { ...episode, parts: [episode.parts[0], { ...episode.parts[1], id: "pt1" }] },
      /two parts with one id/,
    ],
    [
      "a part longer than a take",
      { ...episode, frames: 1010, parts: [{ ...episode.parts[0], frames: 1010 }] },
      /parts\[0\]\.frames is not 1000, the length of its shortest take/,
    ],
    [
      "a part shorter than both takes",
      { ...episode, frames: 1, parts: [{ ...episode.parts[0], frames: 1 }] },
      /parts\[0\]\.frames is not 1000, the length of its shortest take/,
    ],
    [
      "a folder that is not absolute",
      { ...episode, dir: "relative-dir" },
      /episode\.dir .*absolute/,
    ],
    [
      "a folder with a NUL in its path",
      { ...episode, dir: "/episode\u0000" },
      /episode\.dir has a control character at 8/,
    ],
    [
      "a media path with a NUL in it",
      withTake({ path: "/clip\u0000.mp4" }),
      /takes\.josh\.media\.path has a control character at 5/,
    ],
    [
      "a media path with a delete character in it",
      withAsset("closing", { path: "/closing\u007f.mp4" }),
      /assets\.closing\.path has a control character at 8/,
    ],
    [
      "a media path with a control character past ASCII in it",
      withAsset("transitionMusic", { path: "/music\u0085.aif" }),
      /assets\.transitionMusic\.path has a control character at 6/,
    ],
    [
      "a media path that is not absolute",
      withAsset("opening", { path: "op" }),
      /assets\.opening\.path .*absolute/,
    ],
    [
      "more than 16 parts",
      { ...episode, parts: Array.from({ length: 17 }, () => first) },
      /episode\.parts has 17 parts, more than 16/,
    ],
    [
      "a take longer than 24 hours",
      withTake({ frames: 2_073_601 }),
      /takes\.josh\.media\.frames is more than 24 hours of frames/,
    ],
    [
      "a take without a picture",
      withTake({ hasVideo: false }),
      /takes\.josh\.media has no picture/,
    ],
    ["a take without sound", withTake({ hasAudio: false }), /takes\.josh\.media has no sound/],
    [
      "a share without a picture",
      withShare({ media: { ...shareMedia, hasVideo: false } }),
      /shares\[0\]\.media has no picture/,
    ],
    [
      "a share active after its own end",
      withShare({ media: { ...shareMedia, frames: 299 } }),
      /shares\[0\]\.active\[0\] ends at frame 300, past the share's 299 frames/,
    ],
    [
      "an opening without a picture",
      withAsset("opening", { hasVideo: false }),
      /assets\.opening has no picture/,
    ],
    [
      "an opening without sound",
      withAsset("opening", { hasAudio: false }),
      /assets\.opening has no sound/,
    ],
    [
      "an opening shorter than its picture plays",
      withAsset("opening", { frames: 416 }),
      /assets\.opening has 416 frames, fewer than the 417 its picture plays/,
    ],
    [
      "a closing without a picture",
      withAsset("closing", { hasVideo: false }),
      /assets\.closing has no picture/,
    ],
    [
      "a closing without sound",
      withAsset("closing", { hasAudio: false }),
      /assets\.closing has no sound/,
    ],
    ["a closing without a frame", withAsset("closing", { frames: 0 }), /assets\.closing is empty/],
    [
      "transition music without sound",
      withAsset("transitionMusic", { hasAudio: false }),
      /assets\.transitionMusic has no sound/,
    ],
    [
      "transition music that stops before its ending does",
      withAsset("transitionMusic", { frames: 5448 }),
      /assets\.transitionMusic has 5448 frames, fewer than the 5449/,
    ],
    [
      "a take filed under the other host",
      {
        ...episode,
        parts: [
          {
            ...episode.parts[0],
            takes: { ...episode.parts[0]!.takes, ian: episode.parts[0]!.takes.josh },
          },
          episode.parts[1],
        ],
      },
      /takes\.ian\.host is not ian/,
    ],
    [
      "a time away that ends after its take",
      withAway({ josh: [{ start: 10, end: 9999 }] }),
      /takes\.josh\.away\[0\] ends past the take's/,
    ],
    [
      "times away that overlap",
      withAway({ ian: [10, 15].map((start) => ({ start, end: start + 10 })) }),
      /takes\.ian\.away\[1\] starts before the one before it ends/,
    ],
    [
      "both hosts away at once",
      withAway({ josh: [{ start: 10, end: 20 }], ian: [{ start: 19, end: 30 }] }),
      /takes has both hosts away at once/,
    ],
    [
      "a missing asset",
      { ...episode, assets: { ...episode.assets, closing: null } },
      /assets\.closing/,
    ],
  ];
  it.each(refusals)("refuses %s", (_name, value, message) => {
    expect(() => parseEpisode(throughJson(value))).toThrow(message);
  });

  it("accepts the library's own lengths: a 528-frame opening, music measured as 5449", () => {
    const real = {
      ...episode,
      assets: {
        ...episode.assets,
        opening: { ...episode.assets.opening, frames: 528 },
        transitionMusic: { ...episode.assets.transitionMusic, frames: 5449 },
      },
    };
    expect(parseEpisode(throughJson(real))).toEqual(real);
  });
});
