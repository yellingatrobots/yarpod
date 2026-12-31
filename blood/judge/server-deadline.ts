// The socket's idle request timeout is shorter than Enhance's two-minute
// worker budget. Wait through it on both CLIs, without a model or network.
import { deepStrictEqual, ok } from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pair, startEditor } from "./server-pair.ts";
const { bin, dirs, env } = await pair();
const expected = { text: "The slow answer." };
for (const name of ["codex", "claude"]) {
  await writeFile(
    join(bin, name),
    `#!${process.execPath}
import { readFileSync, writeFileSync } from 'node:fs';
const args=process.argv.slice(2);
if(!readFileSync(0,'utf8').includes('wait here')) throw Error('unexpected request');
if(process.env.COMFY_CLOUD_API_KEY)throw Error('unexpected key');
const reply=${JSON.stringify(expected)};
setTimeout(()=>{
 if('${name}'==='codex')writeFileSync(args[args.indexOf('-o')+1],JSON.stringify(reply));
 else console.log(JSON.stringify({structured_output:reply,modelUsage:{actual:{}}}));
},31000);
`,
    { mode: 0o700 },
  );
}
const apps: Awaited<ReturnType<typeof startEditor>>[] = [];
try {
  for (const i of [0, 1]) apps.push(await startEditor(i, dirs[i]!, env));
  const outcomes = await Promise.allSettled(
    apps.map(async (app, i) => {
      const start = performance.now();
      const res = await fetch(app.url + "api/enhance", {
        method: "POST",
        body: JSON.stringify({ target: "still", text: "wait here" }),
        signal: AbortSignal.timeout(45000),
      });
      const answer = await res.json();
      deepStrictEqual(res.status, 200, JSON.stringify(answer));
      deepStrictEqual(answer, expected);
      ok(performance.now() - start >= 31000, "stand-in did not wait");
      const log = await readFile(join(dirs[i]!, "yarpod/events.jsonl"), "utf8");
      const { time, ...event } = JSON.parse(log.trim().split("\n").at(-1)!);
      deepStrictEqual(new Date(time).toISOString(), time);
      deepStrictEqual(event.type, "enhanced");
      return { answer, event };
    }),
  );
  for (const result of outcomes) if (result.status === "rejected") throw result.reason;
  deepStrictEqual(outcomes[1], outcomes[0]);
  console.log(
    "server-deadline: both 31 s Enhance replies arrived with the matching event already in the log",
  );
} finally {
  await Promise.all(apps.map((app) => app.close()));
}
