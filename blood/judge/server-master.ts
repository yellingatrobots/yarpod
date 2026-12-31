// The public HTTP server with a real multi-batch render and a stand-in for
// podio master. The assembler waits for a listener to see progress: reporting
// every update together after the whole show has rendered is not equivalent.
import { deepStrictEqual, ok } from "node:assert/strict";
import { appendFile, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pair, startEditor } from "./server-pair.ts";

const { bin, dirs, env } = await pair({ fullStock: true });
const ff = join(bin, "real-ffmpeg"),
  podio = join(bin, "podio");
await rename(join(bin, "ffmpeg"), ff);
await writeFile(
  join(bin, "ffmpeg"),
  `#!${process.execPath}
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const args=process.argv.slice(2);
if(args.includes('concat')){
 const deadline=Date.now()+5000;
 while(!existsSync(process.env.EPISODE+'/progress')) {
  if(Date.now()>=deadline)throw Error('no live progress before final assembly');
  await delay(25);
 }
}
const result=spawnSync(${JSON.stringify(ff)},args,{stdio:'inherit',timeout:45000});
if(result.error)throw result.error;
process.exitCode=result.status??1;
`,
  { mode: 0o700 },
);
await writeFile(
  podio,
  `#!${process.execPath}
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const args=process.argv.slice(2);
writeFileSync(process.env.EPISODE+'/invocation',JSON.stringify(args));
if(process.env.MODE==='long') {console.error('not the tail: '+('é🪐'.repeat(800))+' no PCM audio  ');process.exit(3);}
if(process.env.MODE==='term')process.kill(process.pid,'SIGTERM');
if(process.env.MODE==='master')execFileSync(${JSON.stringify(ff)},['-v','error','-nostdin','-i',args[1],'-c:v','copy','-c:a','aac',args[3]],{timeout:15000});
`,
  { mode: 0o700 },
);
function start(i: number, mode: string) {
  const dir = dirs[i]!;
  return startEditor(i, dir, { ...env, EPISODE: dir, MODE: mode });
}
const relative = "final/episode-72-revision-0.mov";
async function failures(i: number) {
  const dir = dirs[i]!,
    state = join(dir, "yarpod");
  await mkdir(join(state, "final"), { recursive: true });
  await writeFile(join(state, relative), "already rendered");
  const replies = [];
  for (const mode of ["long", "term", "no-file", "missing"]) {
    const job = `render-${mode}`;
    for (const event of [
      { type: "render-requested", revision: 0, master: true },
      { type: "render-made", mov: relative },
    ])
      await appendFile(
        join(state, "events.jsonl"),
        JSON.stringify({ time: "2026-12-01T00:00:00.000Z", job, ...event }) + "\n",
      );
    if (mode === "missing") await rename(podio, podio + ".off");
    const app = await start(i, mode);
    try {
      const limit = Date.now() + 5000;
      while (true) {
        const found = (await app.api("jobs")).find((j: { job: string }) => j.job === job);
        if (found?.state === "failed") {
          ok(found.message.includes("but it was not mastered: podio master"), found.message);
          replies.push({ ...found, message: found.message.replaceAll(dir, "$DIR") });
          break;
        }
        ok(Date.now() < limit && found?.state === "running", JSON.stringify(found));
        await delay(30);
      }
    } finally {
      await app.close();
      if (mode === "missing") await rename(podio + ".off", podio);
    }
  }
  deepStrictEqual(await readFile(join(state, relative), "utf8"), "already rendered");
  return replies;
}
async function render(i: number) {
  const dir = dirs[i]!;
  const app = await start(i, "master");
  try {
    const events = await fetch(app.url + "api/events", { signal: AbortSignal.timeout(65000) });
    deepStrictEqual(events.status, 200);
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    const trace: unknown[] = [];
    async function next() {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await reader.read();
        ok(!done, "event stream closed");
        buffer += value;
      }
      const stop = buffer.indexOf("\n\n");
      ok(buffer.startsWith("data: "));
      const event = JSON.parse(buffer.slice(6, stop));
      buffer = buffer.slice(stop + 2);
      trace.push(event);
      return event;
    }
    deepStrictEqual(await next(), { type: "state", revision: 0 });
    const previous = await app.api("jobs");
    deepStrictEqual(
      previous.map((e: { state: string }) => e.state),
      Array(4).fill("failed"),
    );
    const ids: string[] = [];
    async function run(route: string, body: object) {
      const { job } = await app.api(route, body);
      ids.push(job);
      const end = Date.now() + 60000;
      while (Date.now() < end) {
        const event = await next();
        deepStrictEqual(event.job, job);
        ok(event.state !== "failed", event.message);
        if (event.state === "done") return event.result;
        if (event.progress > 0 && event.progress < 1)
          await writeFile(join(dir, "progress"), String(event.progress));
      }
      throw Error(`${job} did not end`);
    }
    const result = await run("render", { master: true });
    const { mov, mastered, final } = result;
    deepStrictEqual(JSON.parse(await readFile(join(dir, "invocation"), "utf8")), [
      "master",
      mov,
      "--out",
      mastered,
    ]);
    ok((await stat(mov)).size > 100000 && (await stat(mastered)).size > 100000);
    deepStrictEqual(
      (await stat(mastered)).ino,
      (await stat(final)).ino,
      "published name should be a hard link on this file system",
    );
    ok(!(await readdir(dir)).some((s) => s.endsWith(".partial")));
    const name = join(env.YELLING_AT_ROBOTS_LIBRARY, "FINAL_CUTS");
    for (const was of ["copied", "there"]) {
      const saved = await run("save", {});
      deepStrictEqual(
        saved.files.map((f: { was: string }) => f.was),
        [was],
      );
      deepStrictEqual(await readFile(saved.files[0].file), await readFile(mastered));
    }
    await reader.cancel();
    await rename(name, join(dir, "library-copy"));
    const log = (await readFile(join(dir, "yarpod/events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .map(({ time, ...rest }) => rest);
    deepStrictEqual(
      previous.map((e: { message: string }) => e.message),
      log.filter((e) => e.error).map((e) => e.error),
    );
    let raw = JSON.stringify({ previous, trace, log }).replaceAll(dir, "$DIR");
    for (const [index, id] of ids.entries()) raw = raw.replaceAll(id, `$JOB${index}`);
    return JSON.parse(raw);
  } finally {
    await app.close();
  }
}
const oracle = await failures(0);
const candidate = await failures(1);
deepStrictEqual(candidate, oracle);
const left = await render(0);
const right = await render(1);
deepStrictEqual(right, left);
console.log(
  `server-master: 4 interrupted master failures, live render progress, ${left.trace.length} SSE messages, hard-linked master and two Saves passed`,
);
