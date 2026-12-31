import { deepStrictEqual } from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import {
  appliedProposal,
  correctionsOf,
  readDecisions,
  readState,
  notesOf,
  differences,
  scoreOf,
  scoreLines,
  diffOf,
  lineOps,
  draftLesson,
  replay,
  type EpisodeState,
} from "../../src/assist/learn.ts";
import { conversation } from "../../src/assist/conversation.ts";
import { parseDecisions } from "../../src/core/index.ts";
import type { Episode, Decision } from "../../src/core/types.ts";
import { episode as blank } from "../../test/assist/episode.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, real, report, random, response } from "./run.ts";
import { fakes, normalize } from "./fake-assist.ts";
const pick = random(220935);
function check(proposed: Decision[], accepted: Decision[], episode: Episode) {
  const talk = conversation(episode);
  compare({ op: "assistDifferences", from: proposed, to: accepted, talk }, () =>
    differences(proposed, accepted, talk),
  );
  compare({ op: "assistScore", proposed, accepted }, () => scoreOf(proposed, accepted));
  const score = scoreOf(proposed, accepted);
  compare({ op: "assistScoreLines", score }, () => scoreLines(score));
}
function stateChecks(state: EpisodeState, episode: Episode) {
  compare({ op: "assistNotesOf", state }, () => notesOf(state));
  compare({ op: "assistApplied", state }, () => appliedProposal(state));
  compare({ op: "assistCorrections", state, episode }, () => correctionsOf(state, episode));
}
async function read(dir: string, episode: Episode) {
  for (const [op, fn] of [
    ["assistReadDecisions", readDecisions],
    ["assistReadState", readState],
  ] as const) {
    let expected;
    try {
      expected = { ok: await fn(dir, episode, parseDecisions) };
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      expected = { error: e.constructor.name, message: e.message };
    }
    deepStrictEqual(
      response({ op, dir, episode }),
      JSON.parse(JSON.stringify(expected)),
      `${dir} ${op}`,
    );
  }
}
for (const n of [29, 30, 31]) {
  const { episode, saved } = real(n);
  const dir = join(
    homedir(),
    n === 31 ? "sbox" : "creative",
    "yellingatrobots",
    `ep${n}`,
    "yarpod",
  );
  await read(dir, episode);
  const state = await readState(dir, episode, parseDecisions);
  stateChecks(state, episode);
  const proposed = state.proposals.at(-1)?.decisions ?? saved.decisions;
  check(proposed, saved.decisions, episode);
}
const episode = blank(7200);
for (const host of ["josh", "ian"] as const) {
  const take = episode.parts[0]!.takes[host];
  Object.assign(take, {
    words: Array.from({ length: 300 }, (_, i) => ({
      text: `${host} ${i}`,
      start: i + (host === "ian" ? 0.25 : 0),
      end: i + 0.45,
      confidence: 1,
    })),
  });
}
const make = () => [
  s.show(200 + pick(40), 7100 + pick(75)),
  ...(pick(2) ? [s.coldOpen(pick(40), 125 + pick(60))] : []),
  ...Array.from({ length: pick(8) }, (_, i) => {
    const a = pick(5000);
    return s.cut(pick(2) ? `c-${i}` : `c-${a}`, a, a + 1 + pick(1500));
  }),
  ...Array.from({ length: pick(7) }, (_, i) => ({
    ...s.segment(pick(2) ? `s-${i}` : `m-${pick(5000)}`, pick(7000)),
    title: `title ${pick(3)}`,
  })),
];
for (let run = 0; run < 68; run++) {
  const proposed = make(),
    accepted = make();
  check(proposed, accepted, episode);
  const state = {
    decisions: accepted,
    changes: [{ revision: 1, put: proposed.map((d) => d.id) }],
    proposals: [
      { n: 1, note: "a", decisions: proposed },
      { n: 2, note: "", decisions: accepted },
    ],
    applied: pick(2) ? undefined : pick(4),
  };
  stateChecks(state, episode);
  const lines = () =>
    Array.from(
      { length: pick(60) },
      () => ["A", "B", "!", "", "\t", "no", "word.", "🤖"][pick(8)]!,
    );
  const before = lines(),
    after = lines();
  compare({ op: "assistLineOps", before, after }, () => lineOps(before, after));
  compare(
    { op: "assistDiff", before: before.join("\n"), after: after.join("\n"), name: "test" },
    () => diffOf(before.join("\n"), after.join("\n"), "test"),
  );
}
const huge = Array(2001).fill("x");
compare({ op: "assistLineOps", before: huge, after: huge }, () => lineOps(huge, huge));
const dir = mkdtempSync(resolve("out/oracle-state-"));
try {
  const decisions = [s.show(0, 7200)],
    ops = decisions.map((decision) => ({ op: "put", decision }));
  const events = [
    { type: "episode-started", revision: 0, decisions },
    { type: "proposal-made", n: 1, runner: "claude", note: " one ", decisions },
    { type: "change", revision: 1, ops, proposal: 1 },
    { type: "change", revision: 2, ops, undoes: 1 },
    { type: "change", revision: 3, ops, redoes: 1 },
  ];
  mkdirSync(join(dir, "proposals"));
  writeFileSync(join(dir, "decisions.json"), JSON.stringify({ decisions }));
  writeFileSync(
    join(dir, "proposals", "5.json"),
    JSON.stringify({
      decisions,
      log: { runner: "codex", prompt: { user: "foo\nOwner's note:  note \n" } },
    }),
  );
  for (let k = 0; k <= events.length; k++) {
    writeFileSync(
      join(dir, "events.jsonl"),
      events
        .slice(0, k)
        .map((e) => JSON.stringify(e) + "\n")
        .join("") + '{"type":"partial',
    );
    await read(dir, episode);
  }
  for (const row of [
    "{",
    '{"type":"proposal-applied","proposal":0}',
    '{"type":"change","revision":1,"ops":[{}]}',
    '{"type":"proposal-made"}',
  ]) {
    writeFileSync(join(dir, "events.jsonl"), row + "\n");
    await read(dir, episode);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const fake = fakes();
try {
  const instructions = "Episode 5\n\nKeep the gags.\n";
  const corrections = differences([s.show(0, 7000)], [s.show(0, 5000)], conversation(episode));
  const notes = ["Keep some pauses."];
  for (const addition of [
    "",
    "New thing.\n",
    "Episode 6",
    "ep. #11",
    "1:23:02",
    "ep888",
    "a\x07\nline.",
    "epic 6",
    "do 4:32 here",
  ]) {
    const options = { runner: pick(2) ? ("claude" as const) : ("codex" as const) };
    await fake.check(
      { op: "assistLesson", corrections, notes, instructions, options },
      () => draftLesson(corrections, notes, instructions, options),
      { instructions: { instructions: instructions + addition, reasons: ["", "clear"] } },
    );
  }
  for (const runner of ["claude", "codex"] as const) {
    const options = { runner, standing: instructions };
    const accepted = [s.show(0, 7000)];
    const changed = "Other instructions.";
    const show = { start: 5, end: 290, reason: "start", turns: [1] };
    const initial = { coldOpen: [], show, segments: [], cuts: [] };
    fake.reset({
      coldOpen: initial,
      changed,
      after: { ...initial, show: { ...show, start: 15 } },
      cuts: { cuts: [] },
    });
    const expected = await replay(episode, accepted, changed, options);
    const sent = fake.calls();
    const actual = response({
      op: "assistReplay",
      episode,
      accepted,
      instructions: changed,
      options,
    });
    deepStrictEqual(normalize(actual), { ok: expected });
    const order = (x: { input: string; system?: string }, y: typeof x) =>
      (x.system ?? x.input).localeCompare(y.system ?? y.input);
    deepStrictEqual(fake.calls().slice(sent.length).sort(order), sent.sort(order));
  }
  report(`learn + 26 state reads, ${fake.count()} lessons and 2 replays`);
} finally {
  fake.close();
}
