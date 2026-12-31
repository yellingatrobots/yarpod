import { deepStrictEqual, ok } from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { claude, codex, pi } from "../../src/assist/runners.ts";
import { object, checkAnswer, checkSchema, type Schema } from "../../src/assist/schema.ts";
import { plainText, line, modelField } from "../../src/assist/text.ts";
import { compare, random, real, report, response } from "./run.ts";
const pick = random(220);
const bits = [
  "A",
  "é",
  "\u200d",
  "\t",
  " ",
  "\u0007",
  "⚡",
  "🤖",
  "\u001b[2K",
  "\u001b]8;;hidden\x07",
  "\r",
  "\n",
  "\u202e",
  "\u2028",
  "\u00ad",
  "\u2060",
  "\u{e0049}",
];
for (let i = 0; i < 80; i++) {
  const text =
    Array.from({ length: pick(60) }, () => bits[pick(bits.length)]).join("") +
    (i % 5 === 0 ? "🤖".repeat(256) : "");
  compare({ op: "assistPlain", text }, () => plainText(text));
  compare({ op: "assistLine", text }, () => line(text));
  const key = ["text", "instructions", "reason"][pick(3)]!;
  compare({ op: "assistField", key, value: text }, () => modelField(key, text));
  const schema = object({
    value: {
      type: "array",
      items: object({ n: { type: "integer" }, name: { type: "string", enum: ["foo", "bar"] } }),
    },
  });
  const leaf = {
    n: pick(4) ? pick(50) : 0.7,
    name: pick(4) ? "bar" : "bad",
    ...(pick(6) ? {} : { bad: 42 }),
  };
  const value = pick(6) ? { value: [leaf] } : {};
  compare({ op: "assistCheck", value, schema }, () => {
    checkAnswer(value, schema);
    return null;
  });
}
for (const schema of [
  { type: "integer", minimum: 5 },
  { type: "object", properties: { x: { type: "string" } }, required: [] },
  { type: "array", items: { type: "string", maxLength: 3 } },
  object({ ok: { type: "boolean" } }),
] as Schema[]) {
  compare({ op: "assistSchema", schema }, () => {
    checkSchema(schema);
    return null;
  });
}
for (const n of [29, 30, 31]) {
  const { episode } = real(n);
  const text = episode.parts[0].takes.josh.words.map((w: { text: string }) => w.text).join(" ");
  compare({ op: "assistPlain", text }, () => plainText(text));
  compare({ op: "assistLine", text }, () => line(text));
}
const root = mkdtempSync(resolve(realpathSync("out"), "fake-runners-"));
const path = process.env.PATH,
  tmp = process.env.TMPDIR;
const log = join(root, "request.json");
const schema = object({ ok: { type: "boolean" }, text: { type: "string" } });
try {
  // Only this directory is on PATH, even on a failed setup. All three are local fakes.
  process.env.PATH = root;
  process.env.TMPDIR = root;
  for (const name of ["claude", "codex", "pi"] as const) {
    writeFileSync(
      join(root, name),
      `#!${process.execPath}
const fs=process.getBuiltinModule('fs');const args=process.argv.slice(2), cwd=process.cwd();
const after=k=>args[args.indexOf(k)+1];const read=k=>args.includes(k)?fs.readFileSync(after(k),'utf8'):undefined;
const input=fs.readFileSync(0,'utf8');fs.writeFileSync(${JSON.stringify(log)},JSON.stringify({input,args:args.map(a=>a.replace(cwd,'<cwd>')),system:read('--system-prompt-file')??read('--system-prompt'),schema:read('--output-schema')}));
if(input.endsWith('exit')){console.error('failed');process.exit(7)}
if(input.endsWith('timeout')){console.error('waiting');setTimeout(()=>{},5000)}else{
const answer={ok:!input.endsWith('no'),text:'hello\\r\\nworld 🤖'};
if(input.endsWith('bad')) answer.ok=1;
if('${name}'==='claude')console.log(JSON.stringify({structured_output:answer,modelUsage:{'actual':{}}}));
else if('${name}'==='codex'){console.error('model: actual');fs.writeFileSync(after('-o'),JSON.stringify(answer))}
else console.log(JSON.stringify(answer));}
`,
      { mode: 0o700 },
    );
    for (const prompt of [
      "say 'hi' $(x)",
      "no",
      "transcript\n".repeat(30000),
      "bad",
      "exit",
      "timeout",
    ]) {
      const request = {
        system: "Test only",
        model: "fake",
        effort: "high",
        schema,
        prompt,
        deadlineMs: prompt === "timeout" ? 400 : 5000,
      };
      let expected;
      try {
        const { elapsedMs, ...result } = await { claude, codex, pi }[name](request);
        ok(elapsedMs >= 0);
        expected = { ok: result };
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        expected = { error: "Error", message: e.message };
      }
      const original = readFileSync(log, "utf8");
      writeFileSync(log, "");
      const actual = response({ op: "assistRun", name, request });
      if (actual.ok) {
        ok(actual.ok.elapsedMs >= 0);
        delete actual.ok.elapsedMs;
      }
      deepStrictEqual(
        actual,
        expected,
        `${name} ${prompt.slice(0, 20)}: ${JSON.stringify(actual).slice(0, 300)}`,
      );
      deepStrictEqual(JSON.parse(readFileSync(log, "utf8")), JSON.parse(original));
    }
  }
  // Programs can exit before reading a large transcript or fill one pipe
  // before draining the other. Compare diagnostics and verify cleanup.
  let failures = 0;
  for (const [deadlineMs, body] of [
    [-1, "process.exit(1)"],
    [0, "process.exit(1)"],
    [1.5, "process.exit(1)"],
    [2 ** 31, "process.exit(1)"],
    [5000, "console.error('without reading stdin');process.exitCode=9"],
    [5000, "console.log('bad JSON');console.error('last line')"],
    [
      5000,
      "console.error('a'.repeat(250000)+'TAIL');process.getBuiltinModule('fs').readFileSync(0);process.exitCode=11",
    ],
    [5000, "process.getBuiltinModule('fs').readFileSync(0);console.log('x'.repeat(4300000))"],
  ] as const) {
    writeFileSync(join(root, "pi"), `#!${process.execPath}\n${body}\n`, { mode: 0o700 });
    const request = {
      system: "Test only",
      model: "fake",
      schema,
      prompt: "transcript\n".repeat(80000),
      deadlineMs,
    };
    const expected = await pi(request).then(
      () => {
        throw new Error("expected fake failure");
      },
      (e: Error) => ({ error: "Error", message: e.message }),
    );
    const actual = response({ op: "assistRun", name: "pi", request });
    deepStrictEqual(
      actual,
      expected,
      `deadline ${deadlineMs}: ${JSON.stringify(actual).slice(0, 120)}`,
    );
    failures++;
  }
  deepStrictEqual(readdirSync(root).sort(), ["claude", "codex", "pi", "request.json"]);
  report(
    `text, schema + 18 fake runner replies and invocations, ${failures} deadline/pipe failures`,
  );
} finally {
  process.env.PATH = path;
  if (tmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = tmp;
  rmSync(root, { recursive: true, force: true });
}
