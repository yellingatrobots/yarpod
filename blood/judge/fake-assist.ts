import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { response } from "./run.ts";

// Keep all model commands, including unexpected ones, off the user's PATH.
// A fake speaks the tool's protocol. It knows nothing of the prompts: the
// test compares those, the schema, and every argument with TypeScript's.
export function installStandins(root: string) {
  const log = join(root, "request.jsonl"),
    replies = join(root, "replies.json");
  for (const name of ["claude", "codex"]) {
    writeFileSync(
      join(root, name),
      `#!${process.execPath}
const fs=process.getBuiltinModule('fs');const args=process.argv.slice(2), cwd=process.cwd();
const after=k=>args[args.indexOf(k)+1];const read=k=>args.includes(k)?fs.readFileSync(after(k),'utf8'):undefined;
const input=fs.readFileSync(0,'utf8'), schema=read('--output-schema')??after('--json-schema'), system=read('--system-prompt-file');
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({name:'${name}',input,args:args.map(a=>a.replace(cwd,'<cwd>')),system,schema})+'\\n');
const options=JSON.parse(fs.readFileSync(${JSON.stringify(replies)},'utf8'));
const fields=JSON.parse(schema).properties;
const key=options.notes&&fields.opening?'notes':Object.keys(fields)[0];
const answer=key==='coldOpen'&&options.changed&&(system??input).startsWith(options.changed)?options.after:options[key];
if(answer===undefined)throw new Error('Unexpected request: '+key);
if('${name}'==='claude')console.log(JSON.stringify({structured_output:answer,modelUsage:{'actual':{}}}));
else{console.error('model: actual');fs.writeFileSync(after('-o'),JSON.stringify(answer))}
`,
      { mode: 0o700 },
    );
  }
  const reset = (answers: object) => {
    writeFileSync(log, "");
    writeFileSync(replies, JSON.stringify(answers));
  };
  const calls = () =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((s) => JSON.parse(s));
  return { reset, calls };
}
export function fakes() {
  // process.cwd() in the stand-in resolves the archive's out symlink.
  const root = mkdtempSync(resolve(realpathSync("out"), "fake-assist-"));
  const path = process.env.PATH,
    tmp = process.env.TMPDIR;
  const { reset, calls } = installStandins(root);
  process.env.PATH = root;
  process.env.TMPDIR = root;
  let count = 0;
  async function check(request: object, oracle: () => Promise<unknown>, answers: object) {
    reset(answers);
    let expected;
    try {
      expected = { ok: await oracle() };
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      expected = { error: e.constructor.name, message: e.message };
    }
    const before = calls();
    reset(answers);
    const actual = response(request);
    try {
      deepStrictEqual(normalize(actual), normalize(expected));
      deepStrictEqual(calls(), before);
      count++;
    } catch (e) {
      console.error(`assist case ${count + 1}: ${JSON.stringify(request).slice(0, 125)}`);
      throw e;
    }
  }
  return {
    root,
    check,
    reset,
    calls,
    count: () => count,
    close() {
      process.env.PATH = path;
      if (tmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = tmp;
      rmSync(root, { recursive: true, force: true });
    },
  };
}
export function normalize(value: unknown) {
  return JSON.parse(
    JSON.stringify(value, (k, v) => {
      if (k !== "elapsedMs") return v;
      ok(Number.isInteger(v) && v >= 0);
      return 0;
    }),
  );
}
