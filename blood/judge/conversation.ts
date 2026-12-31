import { conversation, compact, seconds, snap } from "../../src/assist/conversation.ts";
import { repair, proposalSchema, type Draft } from "../../src/assist/decisions.ts";
import { heardTurns } from "../../src/assist/heard.ts";
import { heardKey } from "../../src/assist/notes.ts";
import { segmentTurns } from "../../src/assist/setup.ts";
import { derive } from "../../src/core/derive.ts";
import type { Episode, Decision } from "../../src/core/types.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, random, real, report } from "./run.ts";
const pick = random(9373625);
compare({ op: "assistProposalSchema" }, () => proposalSchema);
function check(episode: Episode, decisions: readonly Decision[]) {
  const talk = conversation(episode);
  compare({ op: "assistConversation", episode }, () => talk);
  compare({ op: "assistCompact", turns: talk.turns }, () => compact(talk.turns));
  const points = [0, episode.frames, ...Array.from({ length: 50 }, () => pick(episode.frames))];
  compare({ op: "assistBoundaries", talk, points }, () =>
    points.map((at) => [seconds(at), snap(talk, at)]),
  );
  const timeline = derive(episode, decisions);
  const span = { start: pick(20), end: timeline.frames - pick(20) };
  compare({ op: "assistHeard", episode, timeline, span }, () =>
    heardTurns(episode, timeline, span),
  );
  compare({ op: "assistKey", episode, timeline }, () => heardKey(episode, timeline));
  const segmentId = decisions.find((d) => d.kind === "segment")?.id ?? "absent";
  compare({ op: "assistSegment", episode, decisions, segmentId }, () =>
    segmentTurns(episode, decisions, segmentId),
  );
  const moment = () => (pick(episode.frames + 300) - 150) / 24;
  const evidence = () => ({
    turns: pick(12) ? [pick(talk.turns.length + 1)] : [],
    reason: pick(15) ? "say\n\x1b[2K it" : "\t",
  });
  const interval = () => ({ start: moment(), end: moment(), ...evidence() });
  const draft: Draft = {
    coldOpen: [interval(), interval()],
    show: interval(),
    cuts: Array.from({ length: 20 }, () => ({
      ...interval(),
      certainty: pick(2) ? "judgment" : "certain",
    })),
    segments: Array.from({ length: 15 }, () => ({
      at: moment(),
      title: pick(8) ? "A title" : " ",
      ...evidence(),
    })),
  };
  compare({ op: "assistRepair", episode, talk, draft }, () => repair(episode, talk, draft));
}
for (const n of [29, 30, 31]) {
  const { episode, saved } = real(n);
  check(episode, saved.decisions);
}
for (let run = 0; run < 65; run++) {
  const base = s.episodeOf([{ frames: 600 }, { frames: 410 }]);
  const episode = structuredClone(base);
  for (const part of episode.parts) {
    for (const host of ["ian", "josh"] as const) {
      const take = part.takes[host];
      const words = Array.from({ length: pick(80) }, () => {
        const start = pick(part.frames + 20) / 24;
        return {
          start,
          end: start + pick(36) / 24,
          text: ["one ", "two!", "three?", "hé.\t", "🤖"][pick(5)]!,
          confidence: 1,
        };
      });
      Object.assign(take, { words: words.sort((a, b) => a.start - b.start) });
    }
    Object.assign(part, { claps: Array.from({ length: pick(3) }, () => pick(part.frames)) });
  }
  check(episode, [
    s.show(80, 1000),
    s.coldOpen(0, 65),
    s.cut("c", 115, 183, s.cover("josh", "ian", 20)),
    s.mute("m", "josh", 240, 320),
    s.segment("s", 350),
    s.segment("s2", 670),
  ]);
}
report("conversation, heard words and proposal repair");
