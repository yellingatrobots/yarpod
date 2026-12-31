import * as fc from "fast-check";
import * as c from "../../src/core/index.ts";
import * as d from "../../src/core/derive.ts";
import type { Decision, Episode } from "../../src/core/types.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, report, real, random } from "./run.ts";

const pick = random(123456);
function check(episode: Episode, decisions: readonly Decision[]) {
  const normalized = JSON.parse(JSON.stringify(decisions));
  compare({ op: "derive", episode, decisions: normalized }, () => d.derive(episode, normalized));
}
function projections(episode: Episode, decisions: readonly Decision[]) {
  const timeline = d.derive(episode, decisions);
  const mute = s.mute("add", "josh", 35, 80);
  const window = { start: pick(100), end: timeline.frames - pick(100) };
  compare({ op: "ranges", episode, decisions, mute, window }, () => ({
    joined: c.joinedMute(decisions, mute),
    muted: c.mutedRanges(decisions, "josh"),
    audible: timeline.sounds.map((sound) => c.audibleRanges(sound, window)),
    layouts: d.recordedLayouts(episode),
    cuts: d.segmentCuts(decisions),
  }));
}
for (const { episode, shuffled } of fc.sample(s.aShuffledScenario, { numRuns: 220, seed: 32361 }))
  check(episode, shuffled);
for (const { episode, mutated } of fc.sample(s.aMutatedScenario, { numRuns: 32, seed: 7635 }))
  check(episode, mutated);
const base = s.episodeOf([
  {
    frames: 600,
    shares: [
      [
        { start: 60, end: 290 },
        { start: 300, end: 398 },
      ],
      [
        { start: 100, end: 195 },
        { start: 202, end: 320 },
      ],
    ],
  },
  { frames: 410 },
]);
for (let run = 0; run < 100; run++) {
  const left = pick(130);
  const first = base.parts[0]!;
  const josh = { ...first.takes.josh, away: [{ start: left, end: left + 50 }] };
  const episode = {
    ...base,
    parts: [{ ...first, takes: { ...first.takes, josh } }, ...base.parts.slice(1)],
  };
  const audio = () => ({ in: pick(41) - 20, out: pick(41) - 20 });
  const cut = (id: string, a: number, b: number) =>
    s.cut(
      id,
      a,
      b,
      { ...s.cover(pick(2) ? "ian" : "josh", "josh", pick(110)), offset: pick(101) - 50 },
      { josh: s.fitCutAudio(audio(), b - a), ian: s.fitCutAudio(audio(), b - a) },
    );
  const stop = pick(2) ? 170 : 190;
  const ds: Decision[] = [
    s.show(30, 1000),
    s.coldOpen(0, 30),
    cut("a", 5, 18),
    cut("b", 65, 117),
    cut("c", 117, 170),
    cut("d", 570, 610),
    {
      ...s.segment("s", 220, { video: pick(2) ? s.media("/v", pick(70) + 1) : null }),
      stop,
      audio: { josh: audio(), ian: audio() },
    },
    s.segment("s2", 610, { video: s.media("/next", 60) }),
    {
      ...s.picture("p", 134, 270, { kind: "single", host: "josh" }),
      covers: pick(2) ? true : undefined,
    },
    s.mute("🎙", "josh", 80, 120),
    s.mute("\ue000", "josh", 120, 160),
    s.mute("z", "josh", 130, 240),
    s.mute("m", "ian", 0, 380),
    ...Array.from({ length: 6 }, (_, i) => s.mute(`m${i}`, "josh", pick(125), 125 + pick(30))),
    s.closing({ video: s.media("/v", 10) }),
  ];
  check(episode, ds);
  projections(episode, ds);
}
for (const n of [29, 30, 31]) {
  const { episode, text, saved } = real(n);
  check(episode, saved.decisions);
  projections(episode, saved.decisions);
  compare({ op: "timeline", episode, text }, () => {
    const e = c.parseEpisode(episode);
    const p = c.projectDecisions(c.readEvents(text).events, c.defaultDecisions(e))!;
    const decisions = c.parseDecisions(p.decisions, e);
    return { revision: p.revision, decisions, timeline: d.derive(e, decisions) };
  });
}
report("derive");
