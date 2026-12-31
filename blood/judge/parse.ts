import * as fc from "fast-check";
import { deepStrictEqual } from "node:assert/strict";
import * as c from "../../src/core/index.ts";
import * as d from "../../src/core/defaults.ts";
import * as v from "../../src/core/voice.ts";
import * as t from "../../src/core/time.ts";
import * as rules from "../../src/core/rules.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, report, real, random } from "./run.ts";

const pick = random(0x24);
for (let i = 0; i < 128; i++) {
  const a = pick(10000),
    b = pick(10000);
  const r = { start: a, end: a + pick(5000) },
    other = { start: b, end: b + pick(5000) };
  const seconds = pick(100000) / 48;
  const recorded = s.media("/a", 1 + pick(300), "audio");
  const speech = { start: (pick(100) - 10) / 10, end: pick(150) / 10 };
  const voice = {
    ...v.wholeVoiceOver(recorded),
    finalized: i % 2 ? { ...recorded, path: "/b" } : null,
  };
  const audio = { in: pick(400) - 200, out: pick(400) - 200 };
  const n = pick(16);
  compare({ op: "basics", r, other, seconds, voice, speech, audio, n }, () => ({
    length: t.lengthOf(r),
    empty: t.isEmpty(r),
    contains: t.contains(r, b),
    overlaps: t.overlaps(r, other),
    intersection: t.intersect(r, other),
    timecode: t.timecode(a),
    frame: t.secondsToFrame(seconds),
    seconds: t.frameToSeconds(a),
    videoSeconds: rules.videoSecondsOf(n) ?? null,
    speech: v.speechRange(recorded, speech),
    whole: v.wholeVoiceOver(recorded),
    same: v.sameTiming(voice, v.wholeVoiceOver(recorded)),
    file: v.voiceOverFile(voice),
    audio: c.cutAudioInside(audio, n),
  }));
}
const ep = s.episodeOf([{ frames: 600, shares: [[{ start: 0, end: 230 }]] }, { frames: 700 }]);
compare({ op: "defaults", episode: ep }, () => ({
  decisions: d.defaultDecisions(ep),
  art: d.emptyArt(),
  notes: d.emptyNotes(),
  opening: d.defaultOpening("opening"),
  slot: d.emptySlot(),
  audio: d.defaultCutAudio(),
}));
function check(episode: unknown, decisions: unknown) {
  const wire = JSON.parse(JSON.stringify({ episode, decisions }));
  compare({ op: "parse", ...wire }, () => {
    const e = c.parseEpisode(wire.episode);
    return { episode: e, decisions: c.parseDecisions(wire.decisions, e) };
  });
}
for (const { episode, decisions, mutated } of fc.sample(s.aMutatedScenario, {
  numRuns: 160,
  seed: 1234,
})) {
  check(episode, decisions);
  check(episode, mutated);
}
const basic = s.show(30, 1200);
const segment = s.segment("s", 100, {
  video: s.media("/v", 190),
  voiceOver: s.voiceOver(s.media("/a", 210, "audio")),
});
const full = [
  basic,
  s.coldOpen(0, 30),
  s.cut("c", 40, 90, s.cover("josh", "ian")),
  segment,
  s.picture("p", 45, 93, {
    kind: "share",
    share: "screenshare1",
    preset: "overlay",
    corner: "topLeft",
    view: { zoom: 1, x: 0.5, y: 0.5 },
  }),
  s.mute("m", "josh", 10, 42),
  s.opening("coding", "  🎬📽️ ça  "),
  d.emptyArt(),
  { ...d.emptyNotes(), chapters: [{ segment: "s", title: "Début", at: 100 }] },
  s.closing(),
];
check(ep, full);
// Whole numbers without a frame limit must round-trip like JS Number,
// including JSON exponents too large to represent as machine integers.
for (const whole of [0, -1, 0.125, 1e19, 1e20, 1e21, 1e300, Number.MAX_VALUE]) {
  check({ ...ep, number: whole }, full);
  const resized = structuredClone(ep);
  Object.assign(resized.assets.opening, { width: whole, height: whole });
  check(resized, full);
}
for (const zoom of [0.09, 8.1])
  check(ep, [
    basic,
    s.picture("bad", 45, 93, {
      kind: "share",
      share: "screenshare1",
      preset: "overlay",
      corner: "topLeft",
      view: { zoom, x: 0.5, y: 0.5 },
    }),
  ]);
for (const ds of [
  [],
  [basic, basic],
  [basic, s.coldOpen(1, 32)],
  [basic, s.cut("c", 0, 60)],
  [basic, segment, { ...segment, id: "x" }],
  [basic, segment, s.cut("c", 83, 120)],
  [basic, { ...segment, stop: 3 }],
  [basic, { ...segment, stop: 106 }],
  [basic, { ...segment, stop: 30 }, s.cut("c", 88, 95)],
  [basic, { ...segment, stop: 30 }, s.segment("s2", 73)],
  [basic, s.opening("show", "🎬".repeat(41))],
  [
    basic,
    {
      ...segment,
      stop: undefined,
      audio: undefined,
      slot: { ...segment.slot, voiceOver: s.media("/a", 60, "audio"), model: undefined },
    },
  ],
  Array(2001).fill(basic),
])
  check(ep, ds);
for (let i = 0; i < 320; i++) {
  const test = structuredClone({ episode: ep, decisions: full });
  let value: object = i % 2 ? test.episode : test.decisions;
  for (let n = 0; n < 8; n++) {
    const pairs: [string, unknown][] = Object.entries(value);
    if (!pairs.length) break;
    const [key, next] = pairs[pick(pairs.length)]!;
    if (next === null || typeof next !== "object" || !pick(5)) {
      Reflect.set(
        value,
        key,
        [null, undefined, [], true, "", -1, 0, 4.2, {}, "/🎬\x7f", 2_073_601][pick(11)],
      );
      break;
    }
    value = next;
  }
  check(test.episode, test.decisions);
}
for (const n of [29, 30, 31]) {
  const { episode, text, saved } = real(n);
  check(episode, saved.decisions);
  const replay = () => {
    const e = c.parseEpisode(episode);
    const p = c.projectDecisions(c.readEvents(text).events, c.defaultDecisions(e))!;
    return { revision: p.revision, decisions: c.parseDecisions(p.decisions, e) };
  };
  deepStrictEqual(replay(), saved);
  compare({ op: "replay", episode, text }, replay);
}
// Optional systematic pass: change exactly one field, at every depth, in
// six valid episodes. Keep this separate from the quick random checks: on
// native each comparison launches a new process.
if (process.argv.includes("--sweep")) {
  const replacements = [
    null,
    undefined,
    -1,
    0,
    1.3,
    1e15,
    1e300,
    {},
    [],
    true,
    "",
    "A",
    "bad\u007f",
    "🎧",
  ];
  for (const { episode, decisions } of fc.sample(s.aScenario, { numRuns: 6, seed: 812 })) {
    const pair = JSON.parse(JSON.stringify({ episode, decisions }));
    function sweep(value: object) {
      for (const [key, original] of Object.entries(value)) {
        if (original !== null && typeof original === "object") sweep(original);
        for (const next of replacements) {
          if (next === undefined && Array.isArray(value)) continue;
          if (next === undefined) Reflect.deleteProperty(value, key);
          else Reflect.set(value, key, next);
          check(pair.episode, pair.decisions);
          Reflect.set(value, key, original);
        }
      }
    }
    sweep(pair);
  }
}
report("parse");
