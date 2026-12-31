import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { propose, setupFor, writeNotes, enhance } from "../../src/assist/index.ts";
import { setEdges } from "../../src/assist/edges.ts";
import { conversation } from "../../src/assist/conversation.ts";
import { parseDecisions } from "../../src/core/index.ts";
import { episode as blank } from "../../test/assist/episode.ts";
import { show, segment, cut, mute } from "../../test/core/scenario.ts";
import { real, random } from "./run.ts";
import { fakes } from "./fake-assist.ts";
const pick = random(82312);
const fake = fakes();
const still = join(fake.root, "a $ file.png");
writeFileSync(still, "stand-in");
try {
  const evidence = { reason: "start\nagain", turns: [1] };
  const draft = {
    show: { start: -0.1, end: 100.05, ...evidence },
    coldOpen: [],
    segments: [{ ...evidence, at: 1, title: "Break" }],
    cuts: [{ ...evidence, start: 30.25, end: 40.55, certainty: "certain" as const }],
  };
  const edges = [
    { cut: 1, start: 31.2, end: 40, reason: "move" },
    { cut: 1, start: 32, end: 41, reason: "duplicate" },
  ];
  const answers = {
    coldOpen: draft,
    cuts: { cuts: edges },
    topic: { topic: "Topic\nA", bullets: ["one", "two", "three"] },
    text: {
      text: "Summary.\n\nTwo.",
      opening: "Hello",
      segments: ["Topic"],
      others: [
        { line: 3, title: "Hello" },
        { line: 0, title: "nowhere" },
      ],
    },
  };
  for (const n of [29, 30, 31]) {
    const {
      episode,
      saved: { decisions },
    } = real(n);
    const options = {
      runner: n === 30 ? ("codex" as const) : ("claude" as const),
      note: "Keep it.\nNo argv.",
    };
    await fake.check(
      { op: "assistPropose", episode, options, validate: true },
      () => propose(episode, { ...options, parseDecisions }),
      answers,
    );
    const segments = decisions.filter((d: { kind: string }) => d.kind === "segment");
    const segmentId = segments[0]?.id ?? "absent";
    await fake.check(
      { op: "assistSetup", episode, decisions, segmentId, options },
      () => setupFor(episode, decisions, segmentId, options),
      answers,
    );
    await fake.check(
      { op: "assistNotes", episode, decisions, options },
      () => writeNotes(episode, decisions, options),
      {
        ...answers,
        text: {
          ...answers.text,
          segments: segments.map((_: unknown, i: number) => (i % 2 ? "" : "Named")),
        },
      },
    );
  }
  for (let i = 0; i < 18; i++) {
    const episode = blank();
    const part = episode.parts[0]!;
    for (const host of ["ian", "josh"] as const) {
      const take = part.takes[host];
      const words = Array.from({ length: pick(220) }, () => {
        const start = pick(2400) / 24;
        return {
          text: ["a", "word.", "hi!", "?", "🤖"][pick(5)]!,
          start,
          end: start + pick(24) / 24,
          confidence: 1,
        };
      });
      Object.assign(take, { words: words.sort((a, b) => a.start - b.start) });
    }
    Object.assign(part, { claps: [pick(2400), pick(2400)] });
    const runner = i % 2 ? ("claude" as const) : ("codex" as const);
    const options = {
      runner,
      note: i % 3 ? "a note" : "",
      instructions: i % 4 ? undefined : "other\n",
    };
    const talk = conversation(episode);
    const varied = {
      ...draft,
      cuts: Array.from({ length: pick(4) }, () => ({
        ...draft.cuts[0]!,
        start: pick(1000) / 10 + 0.05,
        end: pick(1000) / 10 + 0.25,
      })),
    };
    await fake.check(
      { op: "assistEdges", talk, draft: varied, runner },
      () => setEdges(talk, varied, runner),
      answers,
    );
    await fake.check({ op: "assistPropose", episode, options }, () => propose(episode, options), {
      ...answers,
      coldOpen: varied,
    });
    const decisions = [
      show(0, 2400),
      segment("s", 100),
      cut("c", 450, 790),
      mute("m", "ian", 0, 300),
    ];
    await fake.check(
      { op: "assistSetup", episode, decisions, segmentId: "s", options },
      () => setupFor(episode, decisions, "s", options),
      answers,
    );
    await fake.check(
      { op: "assistNotes", episode, decisions, options },
      () => writeNotes(episode, decisions, options),
      answers,
    );
    const text = `  Owner ${pick(100)}\n\ntext  `,
      target = pick(2) ? ("still" as const) : ("video" as const),
      enhancement = { runner, still, seconds: pick(24) };
    await fake.check(
      { op: "assistEnhance", text, target, options: enhancement },
      () => enhance(text, target, enhancement),
      { text: { text: " wide \n\n shot " } },
    );
  }
  console.log(`assist: ${fake.count()} replies and complete fake invocations passed`);
} finally {
  fake.close();
}
