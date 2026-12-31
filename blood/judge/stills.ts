import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, readdir, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  scaffold,
  codexArguments,
  codexInstructions,
  isRefusal,
  STILL_KINDS,
  generateStills,
  type StillsRequest,
} from "../../src/generate/stills.ts";
import { stillDirections } from "../../src/generate/variety.ts";
import { VARIETY_PARTS, drawnFrom, VARIETY_OFF, entryName } from "../../src/core/variety.ts";
import { compare, random, report } from "./run.ts";
const pick = random(105);
for (let i = 0; i < 100; i++) {
  const kind = STILL_KINDS[pick(4)]!;
  const references = ["/a/foz_bear.png", "/é/Dr. Robot.jpg", "a/miXeD-name.webp"].slice(0, pick(4));
  const request = {
    kind,
    prompt: pick(12) ? "  a cloud 😍\n quite big " : " ",
    references,
    title: pick(2) ? " Show! " : "",
    direction: pick(2) ? "from above" : "",
    alters: pick(3) ? undefined : "/a/previous.png",
  };
  compare({ op: "generatePrompt", request }, () => {
    const sent = scaffold(request);
    const instructions = codexInstructions(sent, references);
    return { sent, instructions, args: codexArguments(instructions, "/work", "/last.md") };
  });
  const variety = { ...VARIETY_OFF };
  for (const part of VARIETY_PARTS) {
    const entries = drawnFrom(part, kind === "cover");
    variety[part] = ["off", "random", entryName(entries[pick(entries.length)]!)][pick(3)]!;
  }
  const req = {
    kind,
    count: pick(6) + 1,
    variety,
    firstAsWritten: !!pick(2),
    earlier: drawnFrom("film", kind === "cover").slice(0, pick(12)),
  };
  const seed = pick(65536);
  compare({ op: "generateDirections", request: req, seed }, () => {
    const r = random(seed);
    return stillDirections({ ...req, random: () => r(100000) / 100000 });
  });
}
for (const words of [
  "I cannot create it",
  "A nice scene",
  "They were rejected.",
  "moderation",
  "content policy",
  "I can’t depict a house",
  "not permitted here",
  "Sure!",
  "I have to decline to do that.",
  "I cannot. Create it!",
])
  compare({ op: "generateRefusal", words }, () => isRefusal(words));
const home = await mkdtemp(resolve("../node_modules/.blood-stills-"));
const codex = join(home, "standin.cjs");
await writeFile(
  codex,
  `#!${process.execPath}
const fs=require('node:fs'),path=require('node:path');
const a=process.argv.slice(2);
const dir=a[4],last=a[8],prompt=a[9];
if(process.env.COMFY_CLOUD_API_KEY)throw Error('key reached child');
const id=prompt.match(/version, .*?: (\\w+)/)?.[1]??'default';
fs.writeFileSync(path.join(process.env.CODEX_HOME,id+'.json'),JSON.stringify(a.map(x=>x.replaceAll(dir,'WORK'))));
if(id==='hang')setTimeout(()=>{},5000);
else if(id==='crash'){console.error('crash');process.exit(4)}
else if(id==='empty')console.log('no events');
else {
console.log('not json');console.log(JSON.stringify({type:'thread.started',thread_id:id}));
const reply={refusal:'I will not make that.',missing:'IMAGE_GEN_UNAVAILABLE',other:'no picture'}[id];
fs.writeFileSync(last,reply??'a test-key-123 scene');
if(!reply){const out=path.join(process.env.CODEX_HOME,'generated_images',id);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'result'),Buffer.from(id==='jpg'?[255,216,255]:[137,80,78,71,13,10,26,10]));}
}
`,
  { mode: 0o700 },
);
const ref = join(home, "ref.png");
await writeFile(ref, "fake");
const loop = join(home, "loop.png");
await symlink(loop, loop);
let count = 0;
for (const dirs of [
  ["jpg", "refusal", "third"],
  ["empty", "missing", "other", "crash"],
  ["hang"],
  ["first", "second", "third"],
  ["collision"],
  ["loop"],
  [],
]) {
  const name = `test${count++}`;
  const deadlineMs = dirs.includes("hang") ? 300 : 3000;
  async function run(side: string) {
    const codexHome = join(home, name, side),
      outDir = join(codexHome, "out");
    await mkdir(codexHome, { recursive: true });
    if (dirs[0] === "collision") {
      await mkdir(outDir);
      await writeFile(join(outDir, `${name}_1.png`), "kept");
    }
    const environment = {
      CODEX_HOME: codexHome,
      PATH: "/dev/null",
      TMPDIR: home,
      COMFY_CLOUD_API_KEY: "test-key-123",
    };
    const request: StillsRequest = {
      name,
      outDir,
      count: dirs.length,
      kind: "cover",
      directions: dirs,
      prompt: "clouds",
      references: [dirs[0] === "loop" ? loop : ref],
      only: dirs[0] === "first" ? [2, 0] : undefined,
    };
    let answer: unknown;
    if (side === "old") {
      try {
        answer = {
          ok: await generateStills(request, { codex, codexHome, environment, deadlineMs }),
        };
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        answer = { error: e.constructor.name, message: e.message };
      }
    } else {
      const p = spawnSync(resolve("out/yarpod"), [], {
        input: JSON.stringify({ op: "generateStills", request, codex, deadlineMs }),
        env: environment,
        timeout: 10000,
      });
      deepStrictEqual(p.status, 0, p.stderr.toString());
      answer = JSON.parse(p.stdout.toString());
    }
    const data = [];
    for (const f of await readdir(codexHome, { recursive: true })) {
      if (f.endsWith(".json") || f.startsWith("out/"))
        data.push([f, await readFile(join(codexHome, f), "base64")]);
    }
    ok(!JSON.stringify(answer).includes("test-key-123"));
    return [
      JSON.stringify(answer)
        .replaceAll(codexHome, "HOME")
        .replace(/\.[0-9a-f]{12}\.part'/g, ".RANDOM.part'"),
      data.sort(),
    ];
  }
  const expected = await run("old");
  deepStrictEqual(await run("new"), expected);
}
report(`stills + ${count} fake sets and their invocations`);
