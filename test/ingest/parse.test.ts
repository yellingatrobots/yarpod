// Goal: what other programs report is read correctly: ffprobe's JSON, podio's files, blackdetect's log.
// Method: the reports as those programs wrote them for ep29 and ep30, cut down; no disk.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { audioDelayFramesOf, bleepsOfManifest, wordsOfTranscript } from "../../src/ingest/podio.ts";
import { mediaOfProbe } from "../../src/ingest/probe.ts";
import { activeRangesOf } from "../../src/ingest/shares.ts";

const video = (rate: string, frames: string) => ({
  codec_type: "video",
  width: 1280,
  height: 720,
  r_frame_rate: rate,
  avg_frame_rate: rate,
  nb_frames: frames,
  duration: "3581.000000",
});
/** A sound stream as ffprobe reports one of `samples` samples at 48 kHz. */
const sound = (samples: number) => ({
  codec_type: "audio",
  sample_rate: "48000",
  r_frame_rate: "0/0",
  time_base: "1/48000",
  duration_ts: samples,
  duration: (samples / 48000).toFixed(6),
});
// Josh's prepared take of ep29, as ffprobe reports its sound.
const audio = sound(171884352);

describe("mediaOfProbe", () => {
  it("makes a take as long as it has both picture and sound for", () => {
    // The sound here is 3580.924 s, which is 85942.176 frames: two frames short of the picture.
    expect(mediaOfProbe("/a.mov", { streams: [video("24/1", "85944"), audio] }, "take")).toEqual({
      path: "/a.mov",
      frames: 85942,
      width: 1280,
      height: 720,
      hasVideo: true,
      hasAudio: true,
    });
    // Sound that outlasts the picture does not lengthen it, and a silent file is its picture.
    expect(mediaOfProbe("/b.mov", { streams: [video("24/1", "100"), audio] }, "take").frames).toBe(
      100,
    );
    expect(mediaOfProbe("/c.mp4", { streams: [video("24/1", "100")] }, "take").frames).toBe(100);
  });

  it("measures the real takes as ffprobe reports them", () => {
    const frames = (pictureFrames: string, samples: number) =>
      mediaOfProbe("/t", { streams: [video("24/1", pictureFrames), sound(samples)] }, "take")
        .frames;
    // ep29 prepared: Josh, Ian. ep30 part 1 raw: Josh, Foz.
    expect(frames("85944", 171884352)).toBe(85942);
    expect(frames("85941", 171882000)).toBe(85941);
    expect(frames("24938", 49875984)).toBe(24937);
    expect(frames("24939", 49878000)).toBe(24939);
  });

  it("counts the sound's frames exactly, not from ffprobe's rounded seconds", () => {
    // 52,000 samples at 48 kHz are 26 frames to the sample; "1.083333" s times 24 is 25.999992.
    const exact = sound(52000);
    expect(exact.duration).toBe("1.083333");
    expect(mediaOfProbe("/t.mp4", { streams: [video("24/1", "30"), exact] }, "take").frames).toBe(
      26,
    );
    expect(mediaOfProbe("/s.wav", { streams: [exact] }, "asset").frames).toBe(26);
    // One sample short of a frame is not that frame.
    expect(
      mediaOfProbe("/t.mp4", { streams: [video("24/1", "30"), sound(51999)] }, "take").frames,
    ).toBe(25);
    // Another time base: 26 frames are 97,500 ticks of 1/90000 s.
    const ticks = { ...exact, time_base: "1/90000", duration_ts: 97500 };
    expect(mediaOfProbe("/t.mp4", { streams: [video("24/1", "30"), ticks] }, "take").frames).toBe(
      26,
    );
  });

  test.prop([
    fc.integer({ min: 0, max: 2 ** 40 }),
    fc.constantFrom([1, 48000], [1, 44100], [1, 90000], [1, 14112000], [1001, 24000]),
  ])("a take's sound covers every frame it counts and not the next", (ticks, [num, den]) => {
    const stream = { ...sound(0), time_base: `${num}/${den}`, duration_ts: ticks };
    const picture = video("24/1", String(Number.MAX_SAFE_INTEGER));
    const frames = BigInt(mediaOfProbe("/t.mp4", { streams: [picture, stream] }, "take").frames);
    // frames / 24 <= ticks * num / den < (frames + 1) / 24, in whole numbers.
    const length = BigInt(ticks) * BigInt(num) * 24n;
    expect(frames * BigInt(den) <= length).toBe(true);
    expect(length < (frames + 1n) * BigInt(den)).toBe(true);
  });

  it("refuses a take whose sound has no exact length", () => {
    const rounded = { codec_type: "audio", duration: "3580.924000" };
    expect(() =>
      mediaOfProbe("/a.mov", { streams: [video("24/1", "85944"), rounded] }, "take"),
    ).toThrow(/\/a\.mov: its sound has no exact length/);
    const noBase = { ...sound(48000), time_base: "1/0" };
    expect(() =>
      mediaOfProbe("/a.mov", { streams: [video("24/1", "85944"), noBase] }, "take"),
    ).toThrow(/\/a\.mov: its sound has no exact length/);
  });

  it("makes a screen share, or a clip, as long as its picture whatever its sound", () => {
    // Ten seconds of picture with one second of sound.
    const streams = [video("24/1", "240"), sound(48000)];
    expect(mediaOfProbe("/screenshare1.mp4", { streams }, "share").frames).toBe(240);
    expect(mediaOfProbe("/clip.mp4", { streams }, "asset").frames).toBe(240);
    expect(mediaOfProbe("/josh.mp4", { streams }, "take").frames).toBe(24);
  });

  it("refuses a picture that is not 24 fps constant, naming the file", () => {
    const film = { streams: [video("24000/1001", "528")] };
    for (const role of ["take", "share"] as const) {
      expect(() => mediaOfProbe("/opening.mp4", film, role)).toThrow(
        /\/opening\.mp4.*not 24 fps constant.*24000\/1001/,
      );
    }
    const variable = { streams: [{ ...video("24/1", "100"), avg_frame_rate: "2997/125" }] };
    expect(() => mediaOfProbe("/v.mp4", variable, "take")).toThrow(/\/v\.mp4.*not 24 fps/);
    expect(mediaOfProbe("/opening.mp4", film, "asset").frames).toBe(528);
  });

  it("measures sound alone in frames, rounded down", () => {
    // The transition music, as ffprobe reports it: 5449.6 frames.
    expect(mediaOfProbe("/music.aif", { streams: [sound(10899200)] }, "asset")).toEqual({
      path: "/music.aif",
      frames: 5449,
      width: 0,
      height: 0,
      hasVideo: false,
      hasAudio: true,
    });
    // A container that gives the stream no length: the file's seconds are all there is.
    const loose = { streams: [{ codec_type: "audio" }], format: { duration: "227.066667" } };
    expect(mediaOfProbe("/music.mka", loose, "asset").frames).toBe(5449);
  });

  it("does not take cover art for a picture", () => {
    const art = { ...video("90000/1", "1"), disposition: { attached_pic: 1 } };
    const media = mediaOfProbe("/song.mp3", { streams: [art, sound(72000)] }, "asset");
    expect(media.hasVideo).toBe(false);
    expect(media.frames).toBe(36);
  });

  it("refuses what it cannot measure", () => {
    expect(() => mediaOfProbe("/x", {}, "asset")).toThrow(/\/x: ffprobe reported no streams/);
    expect(() => mediaOfProbe("/x", { streams: [] }, "asset")).toThrow(/neither picture nor sound/);
    const noCount = { streams: [{ ...video("24/1", "N/A") }] };
    expect(() => mediaOfProbe("/x", noCount, "take")).toThrow(/no frame count/);
  });
});

describe("podio's files", () => {
  const analysis = '[josh]\nsource = "josh.wav"\naudio_delay_frames = 4\ndelivered_lufs = -16.1\n';

  it("reads the take's audio delay", () => {
    expect(audioDelayFramesOf(analysis, "a.toml")).toBe(4);
    expect(audioDelayFramesOf("audio_delay_frames = -2\n", "a.toml")).toBe(-2);
    expect(() => audioDelayFramesOf("[josh]\n", "a.toml")).toThrow(/a\.toml.*found 0/);
    expect(() => audioDelayFramesOf("audio_delay_frames = 1.5\n", "a.toml")).toThrow(
      /whole number/,
    );
  });

  const transcript = {
    version: 1,
    words: [
      { text: "Nope.", start: 0.031, end: 0.111, confidence: 0.5 },
      { text: "Hey,", start: 1.933, end: 2.1, confidence: 0.9 },
    ],
  };

  it("moves words later by the delay, a twenty-fourth of a second per frame", () => {
    const words = wordsOfTranscript(transcript, 4, "t.json");
    expect(words.map((word) => word.text)).toEqual(["Nope.", "Hey,"]);
    expect(words[1]!.start).toBeCloseTo(1.933 + 4 / 24, 9);
    expect(words[1]!.end).toBeCloseTo(2.1 + 4 / 24, 9);
    expect(wordsOfTranscript(transcript, 0, "t.json")[1]).toEqual(transcript.words[1]);
  });

  it("drops what a negative delay moves before the start, and holds the rest at zero", () => {
    const words = wordsOfTranscript(transcript, -3, "t.json");
    expect(words.map((word) => word.text)).toEqual(["Hey,"]);
    const straddling = wordsOfTranscript(transcript, -2, "t.json");
    expect(straddling[0]!.start).toBe(0);
    expect(straddling[0]!.end).toBeCloseTo(0.111 - 2 / 24, 9);
  });

  it("moves bleeps the same way and keeps the term", () => {
    const manifest = { version: 1, spans: [{ start: 15.767, end: 15.987, term: "fuck" }] };
    const [bleep] = bleepsOfManifest(manifest, 4, "m.json");
    expect(bleep!.term).toBe("fuck");
    expect(bleep!.start).toBeCloseTo(15.767 + 4 / 24, 9);
    expect(bleep!.end).toBeCloseTo(15.987 + 4 / 24, 9);
  });

  it("refuses files that are not podio's", () => {
    expect(() => wordsOfTranscript({ version: 2, words: [] }, 0, "t.json")).toThrow(/t\.json/);
    expect(() => wordsOfTranscript({ version: 1 }, 0, "t.json")).toThrow(/no words/);
    const untimed = { version: 1, words: [{ text: "hi", start: "0", end: 1, confidence: 1 }] };
    expect(() => wordsOfTranscript(untimed, 0, "t.json")).toThrow(/word 0/);
    const backwards = { version: 1, spans: [{ start: 2, end: 1, term: "x" }] };
    expect(() => bleepsOfManifest(backwards, 0, "m.json")).toThrow(/span 0/);
  });
});

describe("activeRangesOf", () => {
  const line = (start: number, end: number) =>
    `[Parsed_blackdetect_0 @ 0x7fffe40029d0] black_start:${start} black_end:${end} black_duration:${end - start}\n`;

  it("is everything when nothing is black", () => {
    expect(activeRangesOf("Input #0, mov\n", 1777)).toEqual([{ start: 0, end: 1777 }]);
  });

  it("starts where the black ends", () => {
    expect(activeRangesOf(line(0, 728), 20896)).toEqual([{ start: 17472, end: 20896 }]);
    expect(activeRangesOf(line(0, 883.125), 24913)).toEqual([{ start: 21195, end: 24913 }]);
  });

  it("leaves out black in the middle and at the end, in any order", () => {
    expect(activeRangesOf(line(50, 100) + line(10, 20) + line(0, 1), 2400)).toEqual([
      { start: 24, end: 240 },
      { start: 480, end: 1200 },
    ]);
  });

  it("is nothing when the share is black throughout", () => {
    expect(activeRangesOf(line(0, 100.5), 2400)).toEqual([]);
    // Black up to the end is reported to end at the last frame, not after it.
    expect(activeRangesOf(line(1, 47 / 24), 48)).toEqual([{ start: 0, end: 24 }]);
  });
});
