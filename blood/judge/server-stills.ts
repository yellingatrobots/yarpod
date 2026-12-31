// Exercise the entire stills path in the two public editors. No browser,
// automatic proposal, video or account requests. The only codex is this file.
import { deepStrictEqual, ok } from "node:assert/strict";
import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { segment } from "../../test/server/helpers.ts";
import { pair, startEditor } from "./server-pair.ts";

const { dirs, bin, env } = await pair();
const keys = ["fixture-account-first", "fixture-account-next"];
await writeFile(
  join(bin, "codex"),
  `#!${process.execPath}
import {mkdirSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const home=process.env.CODEX_HOME;
if(process.env.COMFY_CLOUD_API_KEY)throw Error('received a key');
const args=process.argv.slice(2), prompt=args.at(-1), last=args[8];
const tag=/(?:Primary request|Change): (\\w+)/.exec(prompt)?.[1];
if(!tag)throw Error('no prompt');
appendFileSync(home+'/calls',JSON.stringify([tag,args.map(s=>s.replaceAll(args[4],'WORK'))])+'\\n');
const limit=Date.now()+15000;
while(!existsSync(home+'/go-'+tag)){
 if(Date.now()>limit)throw Error('stand-in timed out: '+tag);
 await delay(15);
}
console.log(JSON.stringify({type:'thread.started',thread_id:'thread-'+tag}));
if(tag==='second') {writeFileSync(last,'I cannot make that image.');process.exit(0)}
if(tag==='third') {console.error('test failure: '+process.env.FAKE_WORD);process.exit(2)}
const folder=home+'/generated_images/thread-'+tag;
mkdirSync(folder,{recursive:true});
writeFileSync(folder+'/image',Buffer.from([137,80,78,71,13,10,26,10]));
writeFileSync(last,'A cloud '+process.env.FAKE_WORD);
`,
  { mode: 0o700 },
);

async function until(label: string, done: () => Promise<boolean>) {
  const end = Date.now() + 7000;
  while (!(await done())) {
    ok(Date.now() < end, `timed out waiting for ${label}`);
    await delay(20);
  }
}
async function exercise(i: number) {
  const dir = dirs[i]!;
  const state = join(dir, "yarpod"),
    home = join(dir, "dummy"),
    config = join(dir, "config");
  const secrets = join(config, "sops-nix/secrets");
  await mkdir(secrets, { recursive: true });
  await mkdir(home);
  const options = { ...env, CODEX_HOME: home, XDG_CONFIG_HOME: config, FAKE_WORD: keys[1] };
  const file = (name: string) => join(state, name);
  const log = async () =>
    (await readFile(file("events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  const calls = async () =>
    (await readFile(join(home, "calls"), "utf8"))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  await writeFile(join(home, "calls"), "");
  const go = (tag: string) => writeFile(join(home, `go-${tag}`), "");
  const app = await startEditor(i, dir, options);
  const trace = [];
  try {
    // Configure the dummy secret after startup, then replace it without
    // restarting. The log, live decisions and disk projection must agree.
    for (const [revision, key] of keys.entries()) {
      await writeFile(join(secrets, "comfy.env"), `COMFY_CLOUD_API_KEY=${key}\n`);
      const decision = { ...segment("cloud", 55, "Cloud"), reason: `notes ${key}` };
      const changed = await app.api("decisions", { revision, ops: [{ op: "put", decision }] });
      deepStrictEqual(
        changed.decisions.find((d: { id: string }) => d.id === "cloud").reason,
        "notes <redacted>",
      );
      deepStrictEqual(await app.api("state"), changed);
      for (const name of ["events.jsonl", "decisions.json"])
        ok(!(await readFile(file(name), "utf8")).includes(key), name);
    }
    const request = async (prompt: string, extras = {}) => {
      const { job } = await app.api("slots/cloud/stills", {
        prompt,
        count: 1,
        variety: "low",
        ...extras,
      });
      return job;
    };
    const wait = (job: string, message: string) =>
      until(`${job}: ${message}`, async () => {
        const status = (await app.api("jobs")).find((j: { job: string }) => j.job === job);
        ok(status?.state !== "failed", JSON.stringify(status));
        return (status?.message ?? status?.state) === message;
      });
    const first = await request(`first cloud ${keys[1]}`);
    await wait(first, "1 agent working");
    const second = await request("second cloud");
    await wait(second, "1 agent working");
    const third = await request("third cloud");
    await wait(third, "1 agent waiting for a turn");
    await until("two workers", async () => (await calls()).length === 2);
    deepStrictEqual((await calls()).map(([tag]) => tag).sort(), ["first", "second"]);
    trace.push(await app.api("jobs"), await app.api("stills"));
    await go("first");
    await wait(first, "done");
    await wait(third, "1 agent working");
    const sets = await app.api("stills");
    trace.push(sets);
    const picture = sets.find((s: { job: string }) => s.job === first).candidates[0];
    deepStrictEqual(picture.reply, "A cloud <redacted>");
    await go("second");
    await wait(second, "done");
    await go("third");
    await wait(third, "done");
    await go("alter");
    const altered = await request("alter the light", { from: picture.file });
    await wait(altered, "done");
    const final = await app.api("stills");
    ok(
      final.some(
        (s: { candidates: { refused: string }[] }) =>
          s.candidates[0]?.refused === "I cannot make that image.",
      ),
    );
    ok(JSON.stringify(final).includes("test failure: <redacted>"));
    trace.push(final, await app.api("jobs"));
  } finally {
    await app.close();
  }
  // The writer died after publishing a picture but before recording it. A
  // restart must recover that file and hand only the empty place to codex.
  const template = (await log()).find((e) => e.type === "stills-requested");
  const resume = {
    ...template,
    job: "stills-pending",
    prompt: "resume the cloud",
    count: 2,
    directions: ["", ""],
    dir: "generated/pending",
  };
  await mkdir(file(resume.dir));
  await writeFile(file(`${resume.dir}/cloud_1.png`), "old candidate");
  await appendFile(file("events.jsonl"), JSON.stringify(resume) + "\n");
  await go("resume");
  const resumed = await startEditor(i, dir, options);
  try {
    // A write can be visible on disk before the owner has published it.
    await until("resumed set", async () =>
      (await resumed.api("jobs")).some(
        (j: { job: string; state: string }) => j.job === resume.job && j.state === "done",
      ),
    );
    ok((await log()).some((e) => e.type === "stills-ended" && e.job === resume.job));
    const sets = await resumed.api("stills");
    deepStrictEqual(sets[0].candidates[0].reply, "Found in the set's folder.");
    deepStrictEqual(sets[0].candidates[1].reply, "A cloud <redacted>");
    trace.push(sets, await resumed.api("jobs"));
  } finally {
    await resumed.close();
  }
  const events = await log(),
    invocations = await calls();
  deepStrictEqual(invocations.length, 5);
  const sets = events.filter((e) => e.type === "stills-requested");
  const groups = [];
  for (const set of sets) {
    const entries = events.filter((e) => e.job === set.job);
    const files = [];
    for (const f of (await readdir(file(set.dir))).sort())
      files.push([f, await readFile(file(`${set.dir}/${f}`), "hex")]);
    groups.push({ entries, files });
  }
  let data = JSON.stringify({ trace, groups, calls: invocations.sort() });
  for (const key of keys) ok(!data.includes(key), "key escaped");
  for (const [index, set] of sets.entries())
    data = data.replaceAll(set.job, `JOB${index}`).replaceAll(set.dir, `SET${index}`);
  return JSON.parse(
    data.replaceAll(dir, "$DIR").replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "TIME"),
  );
}
const reference = await exercise(0);
deepStrictEqual(await exercise(1), reference);
console.log(
  "server-stills: two active sets, one waiting, failure, refusal, alteration, five stand-in invocations, key rotation and restart passed",
);
