// Exercise the actual microphone worker, not the HTTP harness's voice mock.
// A stand-in speaks podio's pipe protocol. Only ffprobe sees the test WAV.
import { deepStrictEqual, ok } from "node:assert/strict";
import { readFile, rename, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { segment } from "../../test/server/helpers.ts";
import { pair, startEditor } from "./server-pair.ts";

const { bin, dirs, tmp, env, ff } = await pair();
const podio = join(bin, "podio");
ff("-f", "lavfi", "-i", "anullsrc=r=48000:d=1", join(tmp, "raw.wav"));
await writeFile(
  podio,
  `#!${process.execPath}
import {existsSync,appendFileSync,copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const args=process.argv.slice(2), [what,path]=args, dir=process.env.EPISODE;
const {mode,value}=JSON.parse(readFileSync(dir+'/script','utf8'));
appendFileSync(dir+'/invocations',JSON.stringify(args)+'\\n');
if(mode==='wait'){
 writeFileSync(dir+'/began','');
 const end=Date.now()+2500;
 while(!existsSync(dir+'/release')){if(Date.now()>end)process.exit(52);await delay(10)}
}
if(what==='bumper'&&!mode.startsWith('early')){
 const quit=await new Promise(r=>process.stdin.once('data',r));
 if(quit.toString()!=='q\\n')process.exit(56);
 process.stdin.destroy();
}
if(mode==='signal'||mode==='early-signal')process.kill(process.pid,'SIGTERM');
else if(mode==='failure'||mode==='early-failure'){writeFileSync(2,value);process.exit(2)}
else if(mode==='missing'||mode==='early')process.exit(0);
else if(what==='bumper'){
 if(mode==='broken')writeFileSync(path,'bad wave');
 else copyFileSync(join(process.env.HOME,'raw.wav'),path);
}else if(what==='prep'){
 const stem=basename(path,'.wav'), kept=join(args[args.indexOf('--keep-temp')+1],stem);
 mkdirSync(kept,{recursive:true});
 copyFileSync(path,path.slice(0,-4)+'_prepped.wav');
 if(mode!=='no-manifest')writeFileSync(join(kept,stem+'_manifest.json'),value);
}else process.stdout.write(value);
`,
  { mode: 0o700 },
);

async function run(i: number) {
  const dir = dirs[i]!,
    app = await startEditor(i, dir, { ...env, EPISODE: dir });
  const { api } = app;
  const base = "slots/mic/voice-over/";
  const script = (mode: string, value = "") =>
    writeFile(join(dir, "script"), JSON.stringify({ mode, value }));
  const responses: unknown[] = [];
  const log = join(dir, "yarpod/events.jsonl");
  const entries = async () =>
    (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  async function ended(job: string, expected = "failed") {
    const end = Date.now() + 6000;
    while (Date.now() < end) {
      const found = (await api("jobs")).find((j: { job: string }) => j.job === job);
      if (found?.state !== "running") {
        deepStrictEqual(found?.state, expected, JSON.stringify(found));
        deepStrictEqual(new Date(found.time).toISOString(), found.time);
        responses.push({ ...found, time: "$TIME" });
        return;
      }
      await delay(20);
    }
    throw Error(`${job} never ended`);
  }
  try {
    await api("decisions", {
      revision: 0,
      ops: [{ op: "put", decision: segment("mic", 55, "Robot") }],
    });
    // A hung devices process may not hold up state reads. Release it only
    // after a second HTTP request completes; the child fails on a timeout.
    await script("wait", "* 01  Left\n");
    const pending = api("devices").then(
      (v) => ({ v }),
      (e) => ({ e }),
    );
    const deadline = Date.now() + 3500;
    while (!(await stat(join(dir, "began")).catch(() => false))) {
      ok(Date.now() < deadline, "podio did not start");
      await delay(15);
    }
    deepStrictEqual((await api("state")).revision, 1);
    await writeFile(join(dir, "release"), "");
    deepStrictEqual(
      await pending,
      { v: [{ id: "01", name: "Left" }] },
      "device scan blocked the editor",
    );
    await script(
      "reply",
      [
        "*  1  Line  in  ",
        "  2  🪐",
        "*\t3  Mic",
        " 4   skip",
        " 5  \tno",
        " 6  CR\r",
        " 7  A\tB",
        " 0123456789  Large id",
        " 8  é\u2028next",
        "no device",
      ].join("\n"),
    );
    responses.push(await api("devices"));
    const long = "lost prefix: " + "é🪐".repeat(800) + " no PCM audio  ";
    for (const mode of ["failure", "signal", "absent"]) {
      await script(mode, long);
      if (mode === "absent") await rename(podio, podio + ".off");
      try {
        responses.push(await api("devices", undefined, 500));
        if (mode === "absent") await ended((await api(base + "start", {})).job);
      } finally {
        if (mode === "absent") await rename(podio + ".off", podio);
      }
    }
    for (const mode of [
      "early-signal",
      "early-failure",
      "early",
      "failure",
      "signal",
      "broken",
      "missing",
      "ok",
    ]) {
      await script(mode, long);
      const { job } = await api(base + "start", { device: "🎙️ Test" });
      if (!mode.startsWith("early")) {
        const answer = await api(base + "stop", {}, mode === "ok" ? 200 : 500);
        responses.push(answer.error ?? answer.revision);
      }
      await ended(job, mode === "ok" ? "done" : "failed");
    }
    for (const [mode, value, status] of [
      ["failure", "argument command: invalid choice: 'speech'", 500],
      ["signal", "", 500],
      ["failure", long, 500],
      ["reply", "bad JSON", 500],
      ["reply", "{}", 500],
      ["reply", '{"version":1}', 500],
      ["reply", '{"version":1,"speech":null}', 409],
      ["reply", '{"version":1,"speech":{"start":0,"end":0}}', 500],
      ["reply", '{"version":1,"speech":{"start":0.3,"end":0.6}}', 200],
    ] as const) {
      await script(mode, value);
      const answer = await api(base + "trim", {}, status);
      responses.push(answer.error ?? answer.revision);
    }
    const raw = (await api("state")).decisions.find((d: { id: string }) => d.id === "mic").slot
      .voiceOver.recorded.path;
    const stem = raw.slice(0, -4);
    await symlink("nowhere", stem + "_final_1_prepped.wav");
    await writeFile(stem + "_final_2.wav", "earlier work");
    for (const [mode, value] of [
      ["failure", long],
      ["missing", ""],
      ["no-manifest", ""],
      ["reply", ""],
      ["reply", "oops"],
      ["reply", '{"version":1,"spans":[{"term":"x","start":0.3,"end":0.4}]}'],
    ] as const) {
      await script(mode, value);
      await ended(
        (await api(base + "finalize", {})).job,
        value.startsWith("{") ? "done" : "failed",
      );
    }
    deepStrictEqual(await readFile(stem + "_final_2.wav", "utf8"), "earlier work");
    const links = [];
    for (let n = 3; n <= 8; n++)
      links.push((await stat(raw)).ino === (await stat(`${stem}_final_${n}.wav`)).ino);
    const events = await entries();
    for (const e of events) deepStrictEqual(new Date(e.time).toISOString(), e.time);
    let data = JSON.stringify({
      responses,
      events: events.map(({ time: _, ...e }) => e),
      links,
      calls: (await readFile(join(dir, "invocations"), "utf8"))
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s)),
    });
    const requests = events.filter((e) => e.type.endsWith("-requested"));
    for (const [n, e] of requests.entries()) {
      data = data.replaceAll(e.job, `job-${n}`);
      if (e.raw) {
        const folder = dirname(e.raw);
        ok(/\/robot-[a-zA-Z0-9]{6}$/.test(folder));
        data = data.replaceAll(folder, `recording-${n}`);
      }
    }
    return JSON.parse(data.replaceAll(dir, "$DIR"));
  } finally {
    await app.close();
  }
}
const expected = await run(0);
const actual = await run(1);
for (const key of ["responses", "events", "calls", "links"]) {
  deepStrictEqual(actual[key].length, expected[key].length, key);
  for (const [n, value] of expected[key].entries()) deepStrictEqual(actual[key][n], value);
}
console.log(
  `server-voice: nonblocking devices, nine takes, nine trims, six Finalize runs, ${actual.events.length} log entries and ${actual.calls.length} stand-in calls passed`,
);
