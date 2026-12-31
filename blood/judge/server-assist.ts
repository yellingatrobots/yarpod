// Exercise both public servers with their actual assist modules. A private
// PATH contains only the two JSON stand-ins, fake podio, node and media tools.
// Dismiss the lesson: never ask either server to edit the standing source.
import { deepStrictEqual, ok } from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fakePrep, pair, startEditor } from "./server-pair.ts";
import { installStandins } from "./fake-assist.ts";

const { bin, dirs, env } = await pair();
const fake = installStandins(bin);
await fakePrep(bin);
const standing = await readFile("../src/assist/instructions/proposer.md", "utf8");
const changed = "Watch the first pause before choosing an edit.";
const evidence = { turns: [1], reason: "Hello" };
const draft = {
  show: { start: 0, end: 5, ...evidence },
  coldOpen: [],
  segments: [{ at: 0.5, title: "A robot", ...evidence }],
  cuts: [],
};
const answers = {
  coldOpen: draft,
  topic: { topic: "A machine", bullets: ["one", "two", "three"] },
  text: { text: "A clean shot of the machine." },
  notes: {
    text: "A short conversation.",
    opening: "Hello",
    segments: ["The subject"],
    others: [],
  },
  instructions: { instructions: `${changed}\n${standing}`, reasons: ["Try a different start."] },
  changed,
  after: { ...draft, segments: [] },
};
const rows = async (dir: string) =>
  (await readFile(join(dir, "yarpod/events.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
async function exercise(i: number) {
  const dir = dirs[i]!;
  fake.reset(answers);
  const trace: unknown[] = [];
  const ids = new Map<string, string>();
  const start = () => startEditor(i, dir, env, { withStandins: true });
  let app = await start();
  async function ended(kind: string, id?: string) {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      const job = (await app.api("jobs")).find(
        (e: { kind: string; job: string }) => e.kind === kind && (!id || e.job === id),
      );
      if (job && job.state !== "running") {
        deepStrictEqual(job.state, "done", JSON.stringify(job));
        ids.set(job.job, `${kind}-#${ids.size}`);
        trace.push(job);
        return job;
      }
      await delay(20);
    }
    throw Error(`timed out waiting for ${id ?? kind}`);
  }
  try {
    const initial = await ended("starting-point");
    deepStrictEqual(initial.result, { proposal: 1, applied: true });
    const state = await app.api("state");
    trace.push(state);
    const item = state.decisions.find((d: { kind: string }) => d.kind === "segment");
    ok(item, "initial proposal lost its segment");
    const setup = `setup/${encodeURIComponent(item.id)}`;
    trace.push(await app.api(setup), await app.api(setup), await app.api("setups"));
    for (const text of ["\u00a0", "\uFEFF \u3000", "\u2003\u2029", "🎥".repeat(10000) + "x"]) {
      trace.push(await app.api("enhance", { target: "still", text }, 400));
    }
    trace.push(await app.api("enhance", { target: "still", text: "a machine" }));
    trace.push(await app.api("enhance", { target: "video", seconds: 8, text: "a slow pan" }));
    await ended("notes", (await app.api("notes/write", {})).job);
    trace.push(await app.api("notes"));
    await ended(
      "starting-point",
      (await app.api("starting-point", { note: "Start on the first pause.", runner: "codex" })).job,
    );
    trace.push(await app.api("proposals"), await app.api("proposals/2"));
    const revision = (await app.api("state")).revision;
    trace.push(await app.api("proposals/2/apply", { revision }));
    const lesson = await ended("learn", (await app.api("learn", { replay: true })).job);
    deepStrictEqual(lesson.result.lesson, "1");
    ok(lesson.result.replay.before.length && lesson.result.replay.after.length);
    trace.push(await app.api("learn"));
    await app.close();
    app = await start();
    trace.push(
      await app.api("learn"),
      await app.api("jobs"),
      await app.api("state"),
      await app.api(setup),
    );
    trace.push(await app.api("learn/dismiss", { job: lesson.job }));
    deepStrictEqual(await app.api("learn"), { job: null });
    const events = await rows(dir);
    const files: Record<string, unknown> = {};
    for (const name of [
      "proposals",
      "lessons",
      "lessons/1.md",
      "lessons/1.json",
      "proposals/1.json",
      "proposals/2.json",
    ]) {
      const info = await stat(join(dir, "yarpod", name));
      deepStrictEqual(info.mode & 0o777, info.isDirectory() ? 0o700 : 0o600, `private ${name}`);
    }
    const bytes: Record<string, string[]> = {};
    for (const name of [
      "events.jsonl",
      "proposals/1.json",
      "proposals/2.json",
      "lessons/1.json",
      "lessons/1.md",
      "decisions.json",
    ]) {
      const text = await readFile(join(dir, "yarpod", name), "utf8");
      if (name.endsWith(".json")) files[name] = JSON.parse(text);
      bytes[name] = text
        .replace(/("(?:time|createdAt)": ?)"[0-9T:.Z-]+"/g, '$1"$TIME"')
        .replace(/(?<="elapsedMs": ?)\d+/g, "0")
        .split("\n");
    }
    const calls = fake.calls();
    // The two replay calls run concurrently; compare them as a pair, not by
    // which child the OS scheduled first. Every other call is ordered.
    deepStrictEqual(calls.length, 9);
    const replay = calls.splice(-2);
    ok(replay.every((c) => JSON.parse(c.schema).properties.coldOpen));
    replay.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    calls.push(...replay);
    let data = JSON.stringify({ trace, events, files, calls, bytes }, (key, value) => {
      if (key === "time" || key === "createdAt") {
        deepStrictEqual(new Date(value).toISOString(), value);
        return "$TIME";
      }
      if (key === "elapsedMs") {
        ok(Number.isInteger(value) && value >= 0);
        return 0;
      }
      return value;
    });
    for (const [id, label] of ids) data = data.replaceAll(id, label);
    return JSON.parse(data.replaceAll(dir, "$DIR"));
  } finally {
    await app.close();
  }
}
const expected = await exercise(0);
const actual = await exercise(1);
for (const key of ["calls", "trace", "events", "files"]) {
  deepStrictEqual(Object.keys(actual[key]), Object.keys(expected[key]), key);
  for (const name of Object.keys(expected[key]))
    try {
      deepStrictEqual(actual[key][name], expected[key][name]);
    } catch (e) {
      console.error(`${key} ${name}`);
      throw e;
    }
}
for (const name of Object.keys(expected.bytes)) {
  const lines = expected.bytes[name];
  for (const [number, line] of lines.entries())
    deepStrictEqual(actual.bytes[name][number], line, `${name} line ${number + 1}`);
  deepStrictEqual(actual.bytes[name].length, lines.length);
}
deepStrictEqual(await readFile("../src/assist/instructions/proposer.md", "utf8"), standing);
console.log(
  `server-assist: automatic proposal, setup cache, two Enhances, notes, apply, Learn replay, restart and dismissal, ${actual.calls.length} stand-in calls and ${actual.events.length} log entries passed`,
);
