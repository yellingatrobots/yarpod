// An interrupted job has already paid for and downloaded its video. Neither
// resuming it nor picking it later may need a model, account or network.
import { deepStrictEqual, ok } from "node:assert/strict";
import { appendFile, copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { segment, show } from "../../test/server/helpers.ts";
import { pair, startEditor } from "./server-pair.ts";
const { bin, dirs, env } = await pair();
const ffprobe = join(bin, "real-ffprobe");
await rename(join(bin, "ffprobe"), ffprobe);
await writeFile(
  join(bin, "ffprobe"),
  `#!${process.execPath}
import {readFileSync,appendFileSync,existsSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const args=process.argv.slice(2), dir=process.env.EPISODE;
if(args.includes('-show_streams')&&args.at(-1)?.includes('/generated/')) {
 const {gate,reply,fail}=JSON.parse(readFileSync(dir+'/script','utf8'));
 appendFileSync(dir+'/calls',JSON.stringify(args)+'\\n');
 if(gate){
  writeFileSync(dir+'/began-'+gate,'');
  const end=Date.now()+3500;
  while(!existsSync(dir+'/release-'+gate)){
    if(Date.now()>end){console.error('probe blocked the editor');process.exit(51)}
    await delay(15);
  }
 }
 if(fail){console.error('  '+fail+'   ');process.exit(8)}
 if(reply!==undefined){process.stdout.write(reply);process.exit(0)}
}
const result=spawnSync(${JSON.stringify(ffprobe)},args,{stdio:'inherit',timeout:10000});
if(result.error)throw result.error;
process.exit(result.status??1);
`,
  { mode: 0o700 },
);
const file = "generated/take.mp4",
  still = "generated/seed.png";
const video = { codec_type: "video", duration_ts: 101, time_base: "1/25", width: 160, height: 90 };
async function exercise(i: number) {
  const dir = dirs[i]!,
    state = join(dir, "yarpod"),
    log = join(state, "events.jsonl");
  await mkdir(join(state, "generated"), { recursive: true });
  await copyFile(join(dir, "josh.mp4"), join(state, file));
  await writeFile(join(state, still), "image");
  const start = () => startEditor(i, dir, { ...env, EPISODE: dir });
  const script = (data: object) => writeFile(join(dir, "script"), JSON.stringify(data));
  const responses: unknown[] = [];
  const request = { slot: "slot", still, seconds: 8, prompt: "Pan." };
  const job = "video-previous-1",
    model = "already-sent",
    submitted = { comfyJob: "already-paid", credits: 125.5 };
  const stamp = "2026-12-01T10:00:00.000Z";
  async function record(events: object[]) {
    await appendFile(log, events.map((e) => JSON.stringify({ time: stamp, ...e }) + "\n").join(""));
  }
  await record([
    {
      type: "episode-started",
      from: "defaults",
      revision: 0,
      decisions: [show(0, 120), segment("slot", 50, "Robot")],
    },
    { type: "video-requested", job, name: "robot", model, ...request },
    { type: "video-submitted", job, ...submitted },
    { type: "video-filed", job, file },
  ]);
  await script({ gate: "resume" });
  let app = await start();
  async function release(gate: string) {
    const deadline = Date.now() + 5000;
    while (!(await stat(join(dir, "began-" + gate)).catch(() => false))) {
      ok(Date.now() < deadline, gate + " did not probe");
      await delay(15);
    }
    const state = await app.api("state");
    responses.push(state.revision);
    await writeFile(join(dir, "release-" + gate), "");
  }
  async function ended(id: string) {
    const end = Date.now() + 6000;
    while (Date.now() < end) {
      const found = (await app.api("jobs")).find((j: { job: string }) => j.job === id);
      if (found?.state === "done") {
        responses.push(found);
        return found;
      }
      ok(found?.state === "running", JSON.stringify(found));
      await delay(20);
    }
    throw Error(`${id} did not end`);
  }
  try {
    await release("resume");
    deepStrictEqual((await ended(job)).result.media.frames, 120);
    const pick = (status = 200) => app.api("slots/slot/pick", { job }, status);
    await script({ gate: "pick" });
    const pending = pick().then(
      (state) => ({ state }),
      (error) => ({ error }),
    );
    await release("pick");
    const answer = await pending;
    if ("error" in answer) throw answer.error;
    responses.push(answer.state);
    for (const reply of [
      "oops",
      "",
      "{}",
      '{"streams":[null,"video"]}',
      ...[
        { duration_ts: -1 },
        { duration_ts: "2" },
        { duration_ts: 0 },
        { time_base: "1/0" },
        { time_base: "1/+2" },
        { time_base: "+1/2" },
        { time_base: "bad" },
        { height: 0 },
        { width: "Infinity" },
        { width: "1.5" },
      ].map((changes) => JSON.stringify({ streams: [{ ...video, ...changes }] })),
    ]) {
      await script({ reply });
      responses.push(await pick(500));
    }
    await script({ fail: "probe refused" });
    responses.push(await pick(500));
    for (const width of [160, "160", "\u3000160\u3000", "160.0", "1.6e2", "0xA0", "+160"]) {
      await script({
        reply: JSON.stringify({ streams: [null, { ...video, width }, { codec_type: "audio" }] }),
      });
      const value = await pick();
      responses.push(value.decisions.find((d: { id: string }) => d.id === "slot").slot.video);
    }
    await app.close();
    const bake = "bakeoff-previous-2";
    await record([
      { type: "bakeoff-requested", job: bake, models: [model], ...request },
      { type: "bakeoff-submitted", job: bake, model, ...submitted },
      { type: "bakeoff-made", job: bake, model, file },
    ]);
    await script({ gate: "bakeoff" });
    app = await start();
    await release("bakeoff");
    const done = await ended(bake);
    deepStrictEqual(done.result[0].media?.frames, 120, JSON.stringify(done));
    responses.push(await app.api("videos"));
    const lines = async (path: string) =>
      (await readFile(path, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    const events = await lines(log),
      calls = await lines(join(dir, "calls"));
    return JSON.parse(
      JSON.stringify({ responses, calls, events }, function (k, v) {
        if (k === "time" && v !== stamp) {
          deepStrictEqual(new Date(v).toISOString(), v);
          return "$TIME";
        }
        if (k === "seconds" && this.model === model && this.media) {
          ok(Number.isFinite(v));
          return "$ELAPSED";
        }
        return v;
      }).replaceAll(dir, "$DIR"),
    );
  } finally {
    await app.close();
  }
}
const reference = await exercise(0);
const actual = await exercise(1);
deepStrictEqual(actual, reference);
console.log(
  `server-probe: nonblocking video recovery, pick and bake-off recovery, ${actual.calls.length} probes and ${actual.events.length} log entries passed`,
);
