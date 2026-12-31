// The public entry points, including real ingest, the lock, port fallback,
// preview rendering and shutdown. A private PATH contains no model binaries.
import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile, readFile, access, rename, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { commands, pair } from "./server-pair.ts";
import { setTimeout as delay } from "node:timers/promises";
import { segment } from "../../test/server/helpers.ts";

const { tmp, bin, dirs, env, ff } = await pair();
function short(cmd: string[], args: string[]) {
  const result = spawnSync(cmd[0]!, [...cmd.slice(1), ...args], {
    env,
    timeout: 5000,
    encoding: "utf8",
  });
  return [result.status, result.stdout, result.stderr];
}
const examples = [
  [],
  ["--help"],
  ["-h"],
  ["--no-open"],
  ["--port", "0"],
  ["--port", "63000", "--first"],
  ["--port", "81673"],
  ["a", "b"],
  ["--unknown"],
];
for (const args of examples) deepStrictEqual(short(commands[1]!, args), short(commands[0]!, args));
// Exercise browser launching too: the fake writes only inside scratch and
// exits immediately. It would fail if either sensitive variable survived.
await writeFile(
  join(bin, "xdg-open"),
  `#!${process.execPath}\nimport {writeFileSync} from 'node:fs'; writeFileSync(process.env.HOME+'/opened-'+process.argv[2].split(':').at(-1).replace('/',''),JSON.stringify([process.env.COMFY_CLOUD_API_KEY,process.env.TEST_EPHEMERAL,process.argv[2]]))`,
  { mode: 0o700 },
);
ff("-f", "lavfi", "-i", "anullsrc=r=48000:d=1", join(tmp, "raw.wav"));
await writeFile(
  join(bin, "podio"),
  `#!${process.execPath}
import {copyFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
const [, , cmd, file,...args]=process.argv;
if(cmd==='devices')console.log('*  0  Test Mic');
else if(cmd==='bumper')process.stdin.once('data',data=>{if(data.toString()!=='q\\n')process.exit(5);copyFileSync(join(process.env.HOME,'raw.wav'),file);process.exit(0)});
else if(cmd==='speech')console.log(JSON.stringify({version:1,speech:{start:0.2,end:0.7}}));
else if(cmd==='prep'){
 const name=basename(file,'.wav'),dir=join(args[args.indexOf('--keep-temp')+1],name);
 mkdirSync(dir,{recursive:true});
 copyFileSync(file,file.slice(0,-4)+'_prepped.wav');
 writeFileSync(join(dir,name+'_manifest.json'),JSON.stringify({version:1,spans:[{term:'x',start:0.3,end:0.5}]}));
} else process.exit(44);
`,
  { mode: 0o700 },
);
// Use a real exited process: a guessed pid could belong to somebody else.
const gone = spawnSync(process.execPath, ["-e", ""], { env, timeout: 5000 });
deepStrictEqual(gone.status, 0);
const stale = JSON.stringify({ pid: gone.pid, url: "http://127.0.0.1:12/" }) + "\n";
const lock = (i: number) => join(dirs[i]!, "yarpod", "server.lock");
function rejected(i: number) {
  const [code, out, error] = short(commands[i]!, [
    dirs[i]!,
    "--no-open",
    "--no-prep",
    "--no-propose",
  ]);
  deepStrictEqual([code, out], [1, ""]);
  return String(error).replaceAll(dirs[i]!, "$DIR");
}
const refusals = [];
for (const i of [0, 1]) {
  await mkdir(join(dirs[i]!, "yarpod"));
  await writeFile(lock(i), "not a lock");
  const malformed = rejected(i);
  ok(malformed.includes("does not say which server"), malformed);
  deepStrictEqual(await readFile(lock(i), "utf8"), "not a lock");
  await writeFile(lock(i), stale);
  const gate = lock(i) + ".takeover";
  await writeFile(gate, `${process.pid}\n`);
  const busy = rejected(i);
  ok(busy.includes("another yarpod is taking this episode over"), busy);
  deepStrictEqual(await readFile(lock(i), "utf8"), stale);
  await rename(gate, gate + ".old");
  refusals.push({ malformed, busy });
}
deepStrictEqual(refusals[1], refusals[0]);
const taken = createServer();
taken.listen(0, "127.0.0.1");
await once(taken, "listening");
const address = taken.address();
ok(address && typeof address !== "string");
const occupied = address.port;
const children: ReturnType<typeof spawn>[] = [];
const ends: Promise<unknown>[] = [];
async function start(i: number) {
  const cmd = commands[i]!;
  const child = spawn(
    cmd[0]!,
    [...cmd.slice(1), dirs[i]!, "--port", String(occupied), "--no-propose", "--no-prep"],
    {
      env: { ...env, COMFY_CLOUD_API_KEY: "fake-only", TEST_EPHEMERAL: "/tmp/nix-shell.123" },
      timeout: 90000,
      killSignal: "SIGKILL",
    },
  );
  children.push(child);
  ends.push(once(child, "close"));
  let output = "",
    errors = "";
  child.stderr.setEncoding("utf8").on("data", (s) => {
    errors += s;
  });
  child.stdout.setEncoding("utf8").on("data", (s) => {
    output += s;
  });
  const end = Date.now() + 25000;
  while (Date.now() < end && child.exitCode === null) {
    const found = /episode 72 at (http:\/\/127\.0\.0\.1:(\d+)\/)/.exec(output);
    if (found) {
      ok(Number(found[2]) > occupied);
      return {
        url: found[1]!,
        port: found[2]!,
        output: output.replace(found[1]!, "$URL").replaceAll(dirs[i]!, "$DIR"),
        errors: errors.replaceAll(dirs[i]!, "$DIR"),
      };
    }
    await delay(50);
  }
  throw Error(`${cmd.join(" ")}: ${child.exitCode} ${output} ${errors}`);
}
try {
  const first = await start(0),
    second = await start(1);
  deepStrictEqual(second.output, first.output);
  ok(
    first.errors.includes(
      `took over this episode from the server at http://127.0.0.1:12/ (process ${gone.pid})`,
    ),
  );
  deepStrictEqual(second.errors, first.errors);
  const live = [];
  for (const [i, h] of [first, second].entries()) {
    const pid = children[i]!.pid!;
    const content = JSON.stringify({ pid, url: h.url }) + "\n";
    deepStrictEqual(await readFile(lock(i), "utf8"), content);
    deepStrictEqual((await stat(lock(i))).mode & 0o777, 0o600);
    const other = rejected(i);
    ok(other.includes(`already open at ${h.url} (process ${pid})`), other);
    live.push(other.replace(h.url, "$URL").replace(`(process ${pid})`, "(process PID)"));
    deepStrictEqual(await readFile(lock(i), "utf8"), content);
  }
  deepStrictEqual(live[1], live[0]);
  const paths = [
    "",
    "api/state",
    "api/ledger",
    "api/models",
    "api/jobs",
    "api/peaks",
    "api/turns",
    "api/stills",
    "api/videos",
    "api/frame?out=8",
    "api/chunk/audio/0",
    "api/chunk/video/0",
  ];
  for (const path of paths) {
    const replies = await Promise.all(
      [first, second].map(async ({ url }, i) => {
        const res = await fetch(url + path, { signal: AbortSignal.timeout(20000) });
        const type = res.headers.get("content-type");
        const bytes = Buffer.from(await res.arrayBuffer());
        deepStrictEqual(res.status, 200, `${path}: ${bytes.toString("utf8", 0, 200)}`);
        return {
          status: res.status,
          type,
          cache: res.headers.get("cache-control"),
          data: type?.includes("json")
            ? JSON.parse(bytes.toString().replaceAll(dirs[i]!, "$DIR"))
            : bytes,
        };
      }),
    );
    try {
      if (path === "") {
        // The module URL must be the only difference. The old page and
        // source files must be unavailable, even in a development checkout.
        const original = replies[0]!;
        for (const old of ["ui/index.html", "blood/", "ui/app.ts", "core/time.ts"]) {
          const page = await fetch(second.url + old, { signal: AbortSignal.timeout(5000) });
          deepStrictEqual(page.status, 404, old);
          await page.arrayBuffer();
        }
        const data = Buffer.from(original.data.toString().replace("/ui/app.ts", "/blood/host.js"));
        deepStrictEqual(replies[1], { ...original, data });
      } else deepStrictEqual(replies[1], replies[0]);
    } catch (e) {
      console.error(path);
      throw e;
    }
  }
  async function exercise(url: string, dir: string) {
    const api = async (path: string, body?: unknown) => {
      const res = await fetch(url + "api/" + path, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(6000),
      });
      const v = await res.text();
      deepStrictEqual(res.status, 200, `${path}: ${v}`);
      return JSON.parse(v);
    };
    const generated = join(dir, "yarpod", "generated");
    await mkdir(generated, { recursive: true });
    const still = join(generated, "sample.png");
    ff("-f", "lavfi", "-i", "testsrc2=s=1120x1024:r=1:d=1", "-frames:v", "1", still);
    const picked = [];
    for (const kind of ["cover", "thumbnail", "cover"]) {
      picked.push(await api(`art/${kind}/pick`, { still }));
    }
    const art = await api("art");
    const base = "slots/mic/voice-over/";
    const devices = await api("devices");
    await api("decisions", {
      revision: 0,
      ops: [{ op: "put", decision: segment("mic", 55, "Robot") }],
    });
    await api(base + "start", { device: "Test Mic" });
    const recorded = await api(base + "stop", {});
    const raw = recorded.decisions.find((d: { id: string }) => d.id === "mic").slot.voiceOver
      .recorded;
    ok(
      raw.path.startsWith(join(dir, "yarpod", "generated", "voice-over", "robot-")) &&
        raw.path.endsWith("/robot.wav"),
    );
    deepStrictEqual(raw.frames, 24);
    const trimmed = await api(base + "trim", {});
    const { job } = await api(base + "finalize", {});
    const end = Date.now() + 6000;
    while (true) {
      const w = (await api("jobs")).find((j: { job: string }) => j.job === job);
      if (w?.state === "done") {
        deepStrictEqual(w.result.bleeps, 1);
        break;
      }
      ok(w?.state === "running" && Date.now() < end, JSON.stringify(w));
      await delay(30);
    }
    const finished = await api("state");
    deepStrictEqual(finished.revision, 4);
    return JSON.parse(
      JSON.stringify({ picked, art, devices, recorded, trimmed, finished })
        .replaceAll(raw.path.slice(0, -10), "$REC")
        .replaceAll(dir, "$DIR"),
    );
  }
  const one = await exercise(first.url, dirs[0]!);
  deepStrictEqual(await exercise(second.url, dirs[1]!), one);
  for (const file of ["podcast_cover.png", "video_thumbnail.jpg", "archive/podcast_cover_1.png"]) {
    const [reference, native] = await Promise.all(dirs.map((dir) => readFile(join(dir, file))));
    ok(reference && reference.length > 0 && reference.length < 2_000_000);
    deepStrictEqual(native, reference);
  }
  for (const h of [first, second])
    deepStrictEqual(JSON.parse(await readFile(join(tmp, `opened-${h.port}`), "utf8")), [
      null,
      null,
      h.url,
    ]);
  for (const child of children) child.kill("SIGTERM");
  deepStrictEqual(await Promise.all(ends), [
    [null, "SIGTERM"],
    [null, "SIGTERM"],
  ]);
  console.log(
    `server-cli: ${examples.length} commands, 2 synthetic episode starts, locks, port fallback, browser environment, ${paths.length} HTTP reads, 3 art files and recording through Finalize passed`,
  );
} finally {
  for (const child of children) child.kill("SIGTERM");
  await Promise.all(ends);
  taken.close();
}
async function absent(path: string) {
  await access(path).then(
    () => {
      throw Error(`lock left at ${path}`);
    },
    (e) => deepStrictEqual(e.code, "ENOENT"),
  );
}
// Start six editors together over the same dead writer. A replacement lock
// written before the winner exits belongs to somebody else and must stay.
async function race(i: number) {
  const path = lock(i);
  await absent(path);
  await writeFile(path, stale);
  const [cmd, ...args] = commands[i]!;
  const starts = Array.from({ length: 6 }, () => {
    const child = spawn(cmd!, [...args, dirs[i]!, "--no-open", "--no-prep", "--no-propose"], {
      env,
      timeout: 15000,
      killSignal: "SIGKILL",
    });
    const ended = once(child, "close");
    let out = "",
      error = "";
    child.stdout.on("data", (s) => {
      out += s;
    });
    child.stderr.on("data", (s) => {
      error += s;
    });
    return { child, ended, out: () => out, error: () => error };
  });
  try {
    const limit = Date.now() + 10000;
    while (starts.some((s) => s.child.exitCode === null && !s.out().includes("episode 72 at "))) {
      ok(Date.now() < limit, "starts did not settle");
      await delay(25);
    }
    const winners = starts.filter((s) => s.child.exitCode === null);
    deepStrictEqual(winners.length, 1);
    const winner = winners[0]!;
    const holder = JSON.parse(await readFile(path, "utf8"));
    deepStrictEqual(holder.pid, winner.child.pid);
    ok(winner.out().includes(`episode 72 at ${holder.url} `));
    ok(winner.error().includes("took over this episode"));
    for (const s of starts) {
      if (s === winner) continue;
      deepStrictEqual(await s.ended, [1, null]);
      ok(
        s.error().includes(`already open at ${holder.url}`) ||
          s.error().includes("another yarpod is taking this episode over"),
        s.error(),
      );
    }
    await absent(`${path}.takeover`);
    const replacement = JSON.stringify({ pid: process.pid, url: "http://127.0.0.1:15/" }) + "\n";
    await writeFile(path, replacement);
    winner.child.kill("SIGINT");
    deepStrictEqual(await winner.ended, [null, "SIGINT"]);
    deepStrictEqual(await readFile(path, "utf8"), replacement);
  } finally {
    for (const s of starts) s.child.kill("SIGTERM");
    await Promise.all(starts.map((s) => s.ended));
  }
}
await race(0);
await race(1);
console.log(
  "server-lock: stale, malformed, busy, live, two six-way races, replacement, SIGTERM and SIGINT passed",
);
