import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { main, saveProposal, table } from "../../src/assist/main.ts";
import { acceptDraft, saveDraft } from "../../src/assist/drafts.ts";
import { episode as blank } from "../../test/assist/episode.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, invoke, random, real, report, response } from "./run.ts";
import { fakes, normalize } from "./fake-assist.ts";
const pick = random(66292);
for (const n of [29, 30, 31]) {
  const { saved } = real(n);
  compare({ op: "assistTable", decisions: saved.decisions }, () => table(saved.decisions));
}
const fake = fakes();
const dir = join(fake.root, "ep88");
const source = { ...blank(), dir };
Object.assign(source.parts[0]!.takes.josh, {
  words: [{ text: "Hello!", start: 3, end: 4, confidence: 1 }],
});
const dependencies = {
  loadEpisode: async (folder: string) => {
    equal(folder, dir);
    return source;
  },
};
const state = join(dir, "yarpod");
const instructionsPath = join(fake.root, "proposer.md");
const base = "Welcome\n";
const review = { base, draft: "Welcome\nTwo.\n" };
const draft = {
  show: { start: 0, end: 90, turns: [1], reason: "Hello" },
  coldOpen: [],
  segments: [],
  cuts: [],
};
const answers = {
  coldOpen: draft,
  topic: { topic: "Approach", bullets: ["one", "two", "three"] },
  instructions: { instructions: review.draft, reasons: ["Reason"] },
  text: { text: "Enhanced" },
};
function call(args: string[]) {
  return { op: "assistMain", args, instructionsPath, episodes: [source, source], validate: false };
}
async function oracle(fn: () => Promise<unknown>) {
  try {
    return { ok: (await fn()) ?? null };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    return { error: e.constructor.name, message: e.message };
  }
}
try {
  mkdirSync(state, { recursive: true });
  writeFileSync(instructionsPath, base);
  const decisions = [s.show(0, 2400), s.segment("s", 1)];
  writeFileSync(join(state, "decisions.json"), JSON.stringify({ decisions }));
  writeFileSync(
    join(state, "events.jsonl"),
    JSON.stringify({
      type: "change",
      revision: 1,
      ops: decisions.map((decision) => ({ op: "put", decision })),
    }) + "\n",
  );
  for (const args of [
    [],
    ["propose", dir, "--runner", "other"],
    ["learn", "--accept"],
    ["learn", "--accept", "-x"],
    ["setup"],
    ["enhance", "other", "x"],
    ["enhance", "still", "wide"],
    ["enhance", "video", "--runner=claude", "--", "--wide"],
    ["enhance", "video", "x", "--replay", "no"],
    ["setup", dir, "s"],
    ["setup", dir, "missing"],
    ["learn", dir, "--note", "no"],
    ["propose", dir, "--wrong"],
  ]) {
    await fake.check(call(args), () => main(args, dependencies, instructionsPath), answers);
  }
  const args = ["propose", dir, "--note", "a note", "--runner", "codex"];
  fake.reset(answers);
  const expected = await main(args, dependencies, instructionsPath);
  const props = join(state, "proposals");
  const path = join(props, "1.json");
  const old = readFileSync(path, "utf8");
  const proposal = JSON.parse(old);
  renameSync(path, join(fake.root, "first.json"));
  equal(invoke(call(args)), expected);
  equal(statSync(path).mode & 0o777, 0o600);
  deepStrictEqual(normalize(JSON.parse(readFileSync(path, "utf8"))), normalize(proposal));
  const second = await saveProposal(dir, proposal);
  const bytes = readFileSync(second);
  renameSync(second, join(fake.root, "second.json"));
  equal(invoke({ op: "assistSaveProposal", dir, proposal }), second);
  deepStrictEqual(readFileSync(second), bytes);
  for (let i = 0; i < 30; i++) {
    const review = { base, draft: ` #${pick(10)} \n ${"é🤖\n".repeat(pick(128))}` };
    const folder = join(fake.root, "drafts");
    const reference = await saveDraft(folder, review);
    const path = invoke<string>({ op: "assistSaveDraft", dir: folder, review });
    ok(path !== reference && dirname(path).startsWith(join(folder, "cli-")));
    for (const extension of ["", ".json"]) {
      deepStrictEqual(readFileSync(path + extension), readFileSync(reference + extension));
      equal(statSync(path + extension).mode & 0o777, 0o600);
    }
    equal(statSync(dirname(path)).mode & 0o777, 0o700);
    const target = join(fake.root, "target");
    const current = i % 4 === 0 ? "changed" : base;
    writeFileSync(target, current);
    if (i % 4 === 1) writeFileSync(path, "changed");
    if (i % 4 === 2) writeFileSync(path + ".json", "{}");
    const expected = await oracle(() => acceptDraft({ path, target }));
    const installed = readFileSync(target);
    writeFileSync(target, current);
    deepStrictEqual(response({ op: "assistAcceptDraft", path, target }), expected);
    deepStrictEqual(readFileSync(target), installed);
    ok(!existsSync(target + ".accept"));
  }
  // An existing stage belongs to another acceptance. Never clean it up,
  // even when both base and reviewed bytes are valid for this run.
  const locked = join(fake.root, "locked");
  const pending = await saveDraft(join(fake.root, "drafts"), review);
  writeFileSync(locked, base);
  writeFileSync(locked + ".accept", "another run");
  const busy = await oracle(() => acceptDraft({ path: pending, target: locked }));
  deepStrictEqual(response({ op: "assistAcceptDraft", path: pending, target: locked }), busy);
  equal(readFileSync(locked + ".accept", "utf8"), "another run");
  equal(readFileSync(locked, "utf8"), base);
  const learn = ["learn", dir, "--replay", dir];
  fake.reset(answers);
  const shown = await main(learn, dependencies, instructionsPath);
  const native = invoke<string>(call(learn));
  const normalizeDraft = (text: string) => text.replace(/^Draft: (.+)$/m, "Draft: <path>");
  equal(normalizeDraft(native), normalizeDraft(shown));
  const draftFile = /^Draft: (.+)$/m.exec(native)?.[1];
  ok(draftFile);
  equal(readFileSync(draftFile, "utf8"), review.draft);
  fake.reset({});
  const accept = ["learn", "--accept", draftFile];
  equal(invoke(call(accept)), `Wrote ${instructionsPath}`);
  equal(readFileSync(instructionsPath, "utf8"), review.draft);
  deepStrictEqual(fake.calls(), []);
  fake.reset(answers);
  const cmd = ["enhance", "still", "hello", "--runner", "codex"];
  const cli = (argv: string[]) =>
    execFileSync(resolve("out/yarpod"), argv, { encoding: "utf8", timeout: 10000 });
  equal(cli(["assist", ...cmd]), (await main(cmd)) + "\n");
  // Run a relocated binary with no source tree. Then create a private
  // standing document alongside the copy and install a reviewed lesson.
  const checkout = join(fake.root, "copy");
  const binary = join(checkout, "blood/out/yarpod");
  mkdirSync(dirname(binary), { recursive: true });
  copyFileSync(resolve("out/yarpod"), binary);
  const standing = join(checkout, "blood/assets/instructions/proposer.md");
  function proposeWithCopy() {
    const input = JSON.stringify({ op: "assistPropose", episode: source, options: {} });
    const reply = JSON.parse(execFileSync(binary, [], { input, encoding: "utf8", timeout: 10000 }));
    ok(reply.ok, JSON.stringify(reply));
    return reply.ok.log.prompt.system;
  }
  equal(proposeWithCopy(), readFileSync("../src/assist/instructions/proposer.md", "utf8"));
  mkdirSync(dirname(standing), { recursive: true });
  writeFileSync(standing, base);
  equal(proposeWithCopy(), base);
  fake.reset({});
  equal(
    execFileSync(binary, ["assist", "learn", "--accept", pending], {
      encoding: "utf8",
      timeout: 10000,
    }),
    `Wrote ${standing}\n`,
  );
  deepStrictEqual(fake.calls(), []);
  fake.reset(answers);
  equal(proposeWithCopy(), review.draft);
  report(`CLI + ${fake.count()} commands, numbered proposals, 30 draft reviews and Learn/accept`);
} finally {
  fake.close();
}
