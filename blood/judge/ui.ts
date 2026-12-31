// Record the unmodified editor first. The same driver then visits the Wasm
// page on its own copy. No external service, real home, model or microphone.
import { deepStrictEqual, ok } from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { closing, cut, segment, show } from "../../test/server/helpers.ts";
import { chromiumProfile, fakePrep, pair, startEditor } from "./server-pair.ts";

const record = process.argv.includes("--record");
const through = process.argv.find((arg) => arg.startsWith("--through="))?.slice(10);
// Always compare the public pages, each on its own server.
const i = record ? 0 : 1;
const cold = process.argv.includes("--cold");
const reference =
  "old" + (cold ? "-cold" : "") + (process.argv.includes("--local") ? "-local" : "");
const output = resolve(`out/ui-${record ? reference : "blood"}`);
await mkdir(output, { recursive: true });
const local = process.argv.includes("--local");
const voice = process.argv.includes("--voice") || local;
const alter = process.argv.includes("--alter");
const races = process.argv.includes("--races");
const lists = process.argv.includes("--lists");
const desk = process.argv.includes("--desk");
const mic = process.argv.includes("--mic");
const adopt = process.argv.includes("--adopt");
const artCounts = process.argv.includes("--art-counts");
const counts = process.argv.includes("--counts") || artCounts;
const notes = process.argv.includes("--notes");
const proposals = process.argv.includes("--proposals");
const commands =
  process.argv.includes("--commands") ||
  alter ||
  races ||
  lists ||
  desk ||
  mic ||
  adopt ||
  counts ||
  notes;
const damaged = process.argv.includes("--damaged");
const sting = process.argv.includes("--sting");
const movies = process.argv.includes("--movies") || damaged || sting;
const filings = process.argv.includes("--filings");
const collection =
  process.argv.includes("--collection") || commands || movies || proposals || filings;
const framing = process.argv.includes("--framing");
const { dirs, env, bin, ff } = await pair({ fullStock: true });
await fakePrep(bin);
const dir = dirs[i]!;
if (framing)
  ff(
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=320x240:r=24:d=5",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    join(dir, "screenshare2.mp4"),
  );
const seed = await startEditor(i, dir, env, { prepare: true });
try {
  const user = { origin: "user", reason: "" };
  const decisions = [
    show(0, 120),
    cut("join", 44, 58),
    segment("robot", 82, "Robots & café 🦊"),
    closing(),
    { ...user, kind: "opening", id: "opening", credits: "show", title: "" },
    {
      ...user,
      kind: "picture",
      id: "camera",
      range: { start: 10, end: 32 },
      layout: { kind: "single", host: "ian" },
    },
    {
      ...user,
      kind: "notes",
      id: "notes",
      summary: "One <show> & two hosts",
      chapters: [{ at: 82, title: "Robots", segment: "robot" }],
      heard: notes ? "earlier cut" : null,
    },
  ];
  await seed.api("decisions", {
    revision: 0,
    ops: decisions.map((decision) => ({ op: "put", decision })),
  });
  await seed.api("place", { decision: "show" });
} finally {
  await seed.close();
}
if (voice) {
  // The recorder is a local process with no access to a microphone. Only
  // the normal stop command creates a file, from a second of silence.
  ff("-f", "lavfi", "-i", "anullsrc=r=48000:d=1", join(env.HOME, "raw.wav"));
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
}
if (collection) {
  // Seed the log with finished work. All pictures are ffmpeg test patterns;
  // no job that could call a generator is started by this driver.
  const generated = join(dir, "yarpod/generated");
  await mkdir(generated, { recursive: true });
  const file = (n: number) => join(generated, `test ${n}.png`);
  for (let n = 0; n < 3; n++)
    ff(
      "-f",
      "lavfi",
      "-i",
      `testsrc2=s=320x180:r=1:d=${n + 1}`,
      "-ss",
      String(n),
      "-frames:v",
      "1",
      file(n),
    );
  const history: object[] = [];
  function log(job: string, ...events: object[]) {
    for (const e of events)
      history.push({
        time: `2026-01-02T03:04:${String(history.length + 10).padStart(2, "0")}.000Z`,
        job,
        ...e,
      });
  }
  log(
    "stills-1",
    {
      type: "stills-requested",
      for: { slot: "robot" },
      prompt: "First <shot> & a change",
      sent: "Scene",
      count: 3,
      dir: generated,
      name: "actor",
    },
    { type: "stills-started" },
    { type: "still-made", index: 0, file: file(0), reply: "One" },
    { type: "still-refused", index: 1, words: "Not this one." },
    { type: "still-made", index: 2, file: file(1), reply: "Two" },
    { type: "stills-ended" },
  );
  log(
    "stills-2",
    {
      type: "stills-requested",
      for: { art: "cover" },
      prompt: "A cover",
      sent: "Cover scene",
      count: 1,
      dir: generated,
      name: "cover",
    },
    { type: "stills-started" },
    { type: "still-made", index: 0, file: file(2), reply: "Cover" },
    { type: "stills-ended" },
  );
  log(
    "video-1",
    {
      type: "video-requested",
      slot: "robot",
      model: "test",
      still: file(0),
      seconds: 8,
      prompt: "Pan",
      name: "robot",
    },
    { type: "video-ended", outcome: { refused: "Not available." } },
  );
  if (movies) {
    const models = ["kling-4-5-preview", "veo-3-1-generate", "unavailable"];
    const results: object[] = [];
    for (let n = 0; n < 2; n++) {
      const path = join(generated, `test ${n}.mp4`);
      ff(
        "-f",
        "lavfi",
        "-i",
        `testsrc2=s=320x180:r=24:d=${1 + n}`,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-movflags",
        "+faststart",
        path,
      );
      if (damaged && n === 0) await writeFile(path, "Not a video");
      const model = models[n];
      results.push(
        { type: "bakeoff-made", model, file: path },
        {
          type: "bakeoff-result",
          result: {
            model,
            media: {
              path,
              frames: 24 * (1 + n),
              width: 320,
              height: 180,
              hasVideo: true,
              hasAudio: false,
            },
            seconds: 1 + n,
          },
        },
      );
    }
    log(
      "bakeoff-1",
      {
        type: "bakeoff-requested",
        slot: "robot",
        still: file(0),
        prompt: "Pan the camera",
        seconds: 8,
        name: "demo",
        models,
      },
      ...results,
      {
        type: "bakeoff-result",
        result: { model: models[2], refused: "Not available.", seconds: 1 },
      },
      { type: "bakeoff-ended" },
    );
  }
  const note = "Try another <opening>.";
  log(
    "starting-point-1",
    { type: "starting-point-requested", note, runner: "codex", applyOver: null },
    {
      type: "proposal-made",
      n: 1,
      note,
      runner: "codex",
      createdAt: "2026-01-02T03:04:24.000Z",
      decisions: [
        show(0, 120),
        cut("another", 41, 55),
        cut("drop", 100, 105),
        segment("robot", 82, "New title"),
      ],
    },
    { type: "starting-point-ended", result: { proposal: 1 } },
  );
  await appendFile(
    join(dir, "yarpod/events.jsonl"),
    history.map((e) => JSON.stringify(e) + "\n").join(""),
  );
}
// A waiting lesson lets us visit Learn without ever requesting a model.
const job = { time: "2026-01-02T03:04:05.000Z", job: "learn-1" };
const result = {
  lesson: "1",
  corrections: ["Trimmed the join"],
  diff: "-before\n+after\n",
  reasons: ["Clearer"],
};
await appendFile(
  join(dir, "yarpod/events.jsonl"),
  [
    { ...job, type: "learn-requested" },
    { ...job, type: "learn-ended", result },
  ]
    .map((e) => JSON.stringify(e) + "\n")
    .join(""),
);
const app = await startEditor(i, dir, env);
await using temporary = await chromiumProfile();
const profile = temporary.path;
const chrome = spawn(
  execFileSync("which", ["chromium"], { encoding: "utf8", timeout: 2000 }).trim(),
  [
    "--headless",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-breakpad",
    "--disable-sync",
    "--disable-domain-reliability",
    "--metrics-recording-only",
    "--disable-extensions",
    "--no-default-browser-check",
    "--no-first-run",
    "--mute-audio",
    "--window-size=1600,1000",
    "--proxy-server=http://127.0.0.1:1",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--user-data-dir=" + profile,
    "--remote-debugging-port=0",
    "about:blank",
  ],
  {
    env: { HOME: profile, TMPDIR: profile, PATH: bin, DO_NOT_TRACK: "1" },
    stdio: "ignore",
    timeout: 80000,
    killSignal: "SIGKILL",
  },
);
const quit = once(chrome, "close");
let socket: WebSocket | undefined;
const errors: string[] = [];
let scans = 0;
type Request = { method: string; url: string; body?: string; movieRange?: true };
const requests: Request[] = [];
const oldMovies = new Set<string>();
const newMovies = new Set<string>();
const live = new Set<string>();
let last = performance.now();
const steps: string[] = [];
async function until(label: string, f: () => Promise<unknown>, ms = 12000) {
  const end = Date.now() + ms;
  do {
    if (errors.length) throw Error(errors.join("\n"));
    if (await f()) return;
    await delay(45);
  } while (Date.now() < end);
  throw Error(`timed out: ${label} after ${steps.at(-1)}; outstanding ${live.size}`);
}
async function editor() {
  const file = join(profile, "DevToolsActivePort");
  await until("Chrome CDP", async () => existsSync(file));
  const port = (await readFile(file, "utf8")).split("\n")[0];
  const pages = await (
    await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) })
  ).json();
  const ws = new WebSocket(
    pages.find((p: { type: string }) => p.type === "page").webSocketDebuggerUrl,
  );
  socket = ws;
  await once(ws, "open", { signal: AbortSignal.timeout(3000) });
  let serial = 0;
  let refuseStream = false,
    firstStop = true;
  let stillReads = 0,
    videoReads = 0;
  const replies = new Map<number, (value: any) => void>();
  ws.onmessage = ({ data }) => {
    const { id, method, params, error, result } = JSON.parse(data);
    if (id) {
      replies.get(id)?.({ error, result });
      return;
    }
    if (method === "Fetch.requestPaused") {
      const path = new URL(params.request.url).pathname;
      if (commands && path !== "/api/events") {
        // Fail closed. Only reads of the local synthetic fixture and edits to
        // that fixture go to the server. No work submission leaves Chromium.
        const requestId = params.requestId;
        const read = params.request.method === "GET" && !path.startsWith("/api/setup/");
        const cast = alter && path === "/api/characters";
        const list = lists && ["/api/stills", "/api/videos"].includes(path);
        const audio = mic && ["/api/devices", "/api/settings"].includes(path);
        const recorder = adopt && ["/api/devices", "/api/jobs"].includes(path);
        if (adopt && firstStop && path === "/api/slots/robot/voice-over/stop") {
          firstStop = false;
          call("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch((e) =>
            errors.push(String(e)),
          );
          return;
        }
        if (
          (read && !cast && !list && !audio && !recorder) ||
          ["/api/decisions", "/api/place"].includes(path)
        ) {
          call("Fetch.continueRequest", { requestId }).catch((e) => errors.push(String(e)));
          return;
        }
        const reply: Record<string, unknown> = {
          ...(alter
            ? {
                "/api/characters": {
                  plushies: [{ name: "foz" }, { name: "hacker" }, { name: "dog" }],
                  normal: ["foz", "foz_full", "josh", "red", "blue", "green", "yellow"].map(
                    (name) => ({ name }),
                  ),
                },
                "/api/art/cover/stills": { job: "alter-cover" },
              }
            : {}),
          "/api/setup/robot": { topic: "A new topic", bullets: ["One & two", "Three"] },
          "/api/learn/dismiss": { job: null },
          "/api/learn": { job: "more-learning" },
          "/api/starting-point": { job: "more-proposals" },
          "/api/save": { job: "saving-episode" },
        };
        if (recorder) {
          reply["/api/devices"] = [{ name: "Studio", id: "8" }];
          reply["/api/jobs"] = [
            {
              type: "job",
              job: "ongoing",
              kind: "voice-over",
              slot: "robot",
              state: "running",
              time: "2026-01-02T03:04:00.000Z",
            },
          ];
        }
        if (audio && read) {
          if (path === "/api/settings") reply[path] = { microphone: "USB & XLR" };
          else reply[path] = ++scans === 1 ? [] : [{ name: "Studio", id: "8" }];
        }
        if (list) {
          const time = "2026-01-02T03:04:00.000Z";
          const still = join(dir, "yarpod/generated/test 0.png");
          if (path === "/api/stills") {
            ++stillReads;
            if (stillReads < 3 || stillReads > 5) {
              const done = stillReads > 5;
              reply[path] = [
                {
                  job: "slot-gallery",
                  time,
                  for: { slot: "robot" },
                  state: done ? "done" : "running",
                  prompt: "Add a robot.",
                  from: still,
                  candidates: [
                    { refused: "Try another." },
                    done ? { file: still, reply: "Ready." } : null,
                  ],
                },
                {
                  job: "waiting-cover",
                  time,
                  for: { art: "cover" },
                  state: done ? "interrupted" : "waiting",
                  prompt: "A cover.",
                  candidates: [null],
                },
              ];
            }
          } else {
            const stalled = ++videoReads > 2;
            const take = {
              slot: "robot",
              seconds: 8,
              time,
              still,
              prompt: "Slow push",
              state: stalled ? "stalled" : "running",
              error: "Lost <work>",
            };
            reply[path] = {
              videos: [{ ...take, job: "clip", model: "test", outcome: null }],
              bakeoffs: [
                {
                  ...take,
                  job: "pair",
                  models: ["first", "second"],
                  results: [{ model: "first", refused: "No.", seconds: 8 }],
                },
              ],
            };
          }
        }
        const body = Buffer.from(
          JSON.stringify(reply[path] ?? { error: "Fixture refused " + path }),
        ).toString("base64");
        call("Fetch.fulfillRequest", {
          requestId,
          responseCode: path in reply ? 200 : 409,
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          body,
        }).catch((e) => errors.push(String(e)));
        return;
      }
      if (refuseStream) {
        refuseStream = false;
        call("Fetch.fulfillRequest", { requestId: params.requestId, responseCode: 204 }).catch(
          (e) => errors.push(String(e)),
        );
        return;
      }
      // Let the initial job projection settle before EventSource opens.
      // Otherwise two legitimate races can produce one or two Learn reads.
      until("lesson loaded", () => js(`window.q && q('#learn')?.textContent==='Review lesson'`))
        .then(() => call("Fetch.continueRequest", { requestId: params.requestId }))
        .catch((e) => errors.push(String(e)));
    }
    if (method === "Runtime.exceptionThrown")
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && params.type === "error")
      errors.push(JSON.stringify(params.args));
    if (method === "Network.requestWillBeSent") {
      const { url, method, postData } = params.request;
      if (!url.startsWith(app.url)) return;
      const path = url.slice(app.url.length - 1);
      const movieRange =
        method === "GET" &&
        params.type === "Media" &&
        path.startsWith("/api/file?") &&
        path.endsWith(".mp4") &&
        Object.entries(params.request.headers).some(
          ([key, value]) => key.toLowerCase() === "range" && /^bytes=\d+-\d*$/.test(String(value)),
        );
      requests.push({ url: path, method, body: postData, ...(movieRange && { movieRange: true }) });
      if (path !== "/api/events") live.add(params.requestId);
      last = performance.now();
    }
    if (method === "Network.loadingFinished" || method === "Network.loadingFailed")
      live.delete(params.requestId);
  };
  async function call(method: string, params = {}) {
    const id = ++serial;
    const p = Promise.withResolvers<any>();
    replies.set(id, p.resolve);
    const timer = setTimeout(() => p.reject(Error("CDP: " + method)), 5000);
    try {
      ws.send(JSON.stringify({ id, method, params }));
      const { error, result } = await p.promise;
      if (error || result.exceptionDetails)
        throw Error(JSON.stringify(error ?? result.exceptionDetails));
      return result;
    } finally {
      clearTimeout(timer);
      replies.delete(id);
    }
  }
  const js = async (expression: string) =>
    (
      await call("Runtime.evaluate", {
        expression,
        returnByValue: true,
        userGesture: true,
        awaitPromise: true,
      })
    ).result.value;
  for (const name of ["Page", "Runtime", "Network"]) await call(name + ".enable");
  if (cold) {
    // Ask this Chromium for its protocol, not a versioned external schema.
    const protocol = await (
      await fetch(`http://127.0.0.1:${port}/json/protocol`, { signal: AbortSignal.timeout(3000) })
    ).json();
    const network = protocol.domains.find(
      (domain: { domain: string }) => domain.domain === "Network",
    );
    ok(network.commands.some((item: { name: string }) => item.name === "setCacheDisabled"));
    await call("Network.setCacheDisabled", { cacheDisabled: true });
  }
  await call("Fetch.enable", {
    patterns: [{ urlPattern: commands ? "*/api/*" : "*/api/events", requestStage: "Request" }],
  });
  await call("Emulation.setDeviceMetricsOverride", {
    width: 1600,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await call("Page.addScriptToEvaluateOnNewDocument", {
    source: `{
    let n=0; crypto.randomUUID=()=>"00000000-0000-4000-8000-"+String(++n).padStart(12,"0");
    window.q=s=>document.querySelector(s);
    if(${lists || adopt}) Date.now=()=>Date.parse('2026-01-02T03:05:07.000Z');
    if(${adopt}) {
      const frame=requestAnimationFrame.bind(window);
      performance.now=()=>100000;
      window.requestAnimationFrame=cb=>frame(()=>cb(performance.now()));
    }
    // Hold requests before the network so the same click or edit can be
    // made with a write in flight, independently of server speed.
    if(${local}) {
      const native=window.fetch;
      window.wavReads=0;
      window.fetch=(url,options)=>{
        if(typeof url==='string' && url.startsWith('/api/file?') && url.endsWith('.wav')) {
          window.wavReads++;
          return Promise.resolve(Response.json({error:'WAV not served here'},{status:404}));
        }
        return native(url,options);
      };
    }
    if(${notes}) Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
    if(${filings}) {
      const native=window.fetch;
      const held=Promise.withResolvers();
      window.releaseList=held.resolve;
      window.artReads=0;
      window.fetch=async (url,options)=>{
        const response=await native(url,options);
        if(url==='/api/art' && ++window.artReads===1) {
          await response.clone().arrayBuffer();
          await held.promise;
        }
        return response;
      };
    }
    if(${races || desk || voice || framing || notes || filings || process.argv.includes("--trim")}) {
      const native=window.fetch;
      window.hold=path=>{
        const gate=Promise.withResolvers();
        const timer=setTimeout(()=>gate.reject(Error('Unreleased request '+path)),10000);
        window.release=()=>{clearTimeout(timer); window.fetch=native; gate.resolve()};
        window.fetch=async (url,options)=>{
          if(url===path) await gate.promise;
          return native(url,options);
        };
      };
    }
    // The old application does not consume the settings PUT. Drain a clone
    // to observe loadingFinished, returning the original response untouched.
    if(${voice || mic}){const native=window.fetch; window.fetch=async (...args)=>{
      const response=await native(...args);
      if(args[1]?.method==='PUT') await response.clone().arrayBuffer();
      return response;
    }}
  }`,
  });
  // The native editor opens Wasm at /. Only the same-HTTP comparison
  // needs the original, unmodified document from a source checkout.
  await call("Page.navigate", { url: app.url });
  const video = `q('#monitor video')`;
  // A pair can have finished HTTP while its append is still pending. Both
  // players prefetch four two-second chunks, including the current one.
  const ready = `window.q && q('#episode')?.textContent.includes('Episode 72') && ${video}?.readyState>=2 && ${video}.buffered.length && ${video}.buffered.end(${video}.buffered.length-1)>${video}.currentTime+6 && q('#learn').textContent==='Review lesson'`;
  async function snap(name: string, condition = "true") {
    await until(name, async () => await js(condition));
    // Wait out the place coalescer and the current set of preview renders.
    await delay(360);
    const filled = `(() => {const v=${video}, b=v.buffered, end=Math.min(v.duration,2*Math.floor(v.currentTime/2)+8); for(let i=0;i<b.length;i++) if(b.start(i)<=v.currentTime+0.05 && b.end(i)>=end-0.05) return true; return false;})()`;
    await until(
      name + " settled",
      async () =>
        live.size === 0 &&
        performance.now() - last > 180 &&
        (await js(`(${condition}) && (${filled})`)),
    );
    const snapshot = await js(`(() => {
      function tree(node) {
        if(node.nodeType===3) return node.data.replace(/\\s+/gu,' ').trim() || null;
        if(node.nodeType!==1) return null;
        const attrs=Object.fromEntries([...node.attributes].map(a=>[a.name,a.value]).sort());
        const live={};
        if(node.matches('input,textarea,select')) live.value=node.value;
        if(node.matches('input[type=checkbox],input[type=radio]')) live.checked=node.checked;
        if(node.matches('video')) Object.assign(live,{width:node.videoWidth,height:node.videoHeight,muted:node.muted,paused:node.paused,rate:node.playbackRate});
        return [node.localName,attrs,live,[...node.childNodes].map(tree).filter(Boolean)];
      }
      return {title:document.title,dom:tree(document.body),html:document.documentElement.outerHTML};
    })()`);
    let raw = JSON.stringify({ ...snapshot, requests: requests.splice(0) })
      .replaceAll(new URL(app.url).origin, "$ORIGIN")
      .replaceAll(dir, "$DIR")
      .replaceAll(encodeURIComponent(dir), "$ENCODED_DIR")
      .replaceAll(env.HOME, "$HOME")
      .replaceAll(encodeURIComponent(env.HOME), "$ENCODED_HOME")
      .replace(/blob:\$ORIGIN\/[\da-f-]+/g, "blob:$MEDIA");
    if (voice) {
      const take = JSON.stringify(snapshot.dom).match(/voice-over\/robots_caf-([a-zA-Z0-9]{6})\//);
      if (take) raw = raw.replaceAll("robots_caf-" + take[1], "robots_caf-$TAKE");
    }
    await writeFile(join(output, name + ".jsonl"), raw + "\n");
    const actual = JSON.parse(raw);
    // Chromium can reuse a previous 206 or split a movie across several
    // Range requests. Compare the exact URLs seen so far at EVERY stop,
    // including the first load. Non-range reads still count individually.
    const compare = (
      s: { title: string; dom: unknown; requests: Request[] },
      movies: Set<string>,
    ) => {
      const reads: string[] = [];
      for (const r of s.requests) {
        if (r.method !== "GET" || !r.url.startsWith("/api/")) continue;
        if (r.movieRange) movies.add(r.url);
        else reads.push(r.url);
      }
      return {
        title: s.title,
        dom: s.dom,
        reads: reads.sort(),
        movies: [...movies].sort(),
        writes: s.requests.filter((r: Request) => r.method !== "GET"),
      };
    };
    if (!record) {
      const expected = JSON.parse(
        await readFile(resolve(`out/ui-${reference}`, name + ".jsonl"), "utf8"),
      );
      const a = compare(actual, newMovies),
        b = compare(expected, oldMovies);
      if (steps.length === 0) {
        const urls = actual.requests.map((r: { url: string }) => r.url);
        ok(urls.includes("/blood/ui.wasm") && urls.includes("/blood/page.js"));
        ok(
          !urls.some((s: string) => s.endsWith(".ts")),
          "a TypeScript module reached the Wasm page",
        );
      }
      try {
        deepStrictEqual(a, b);
      } catch (err) {
        await writeFile(join(output, "actual.log"), JSON.stringify(a, null, 2));
        await writeFile(join(output, "expected.log"), JSON.stringify(b, null, 2));
        console.error(`mismatch at ${name}: diff -u out/ui-blood/{expected,actual}.log`);
        throw err;
      }
    }
    steps.push(name);
    console.log(name, actual.requests.length, "requests");
    return name === through;
  }
  async function click(selector: string) {
    const el = `q(${JSON.stringify(selector)})`;
    await until(selector, () => js(`!!${el} && !${el}.disabled`));
    await js(`${el}.click()`);
  }
  async function key(key: string, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"])
      await call("Input.dispatchKeyEvent", { type, key, modifiers });
  }
  async function button(name: string, selector: string, condition?: string) {
    await click(selector);
    return snap(name, condition);
  }
  async function press(name: string, k: string, condition?: string, modifiers = 0) {
    await key(k, modifiers);
    return snap(name, condition);
  }
  async function edit(selector: string, value: string) {
    await js(`{ const e=q(${JSON.stringify(selector)});e.focus();e.select(); }`);
    await call("Input.insertText", { text: value });
    await js("document.activeElement.blur()");
  }
  async function point(selector: string, fraction = 0.5) {
    return js(
      `(() => {const e=q(${JSON.stringify(selector)}); const r=e.getBoundingClientRect();return {x:r.x+r.width*${fraction},y:r.y+r.height/2};})()`,
    );
  }
  async function drag(from: { x: number; y: number }, to: { x: number; y: number }, modifiers = 0) {
    for (const [type, position] of [
      ["mousePressed", from],
      ["mouseMoved", to],
      ["mouseReleased", to],
    ] as const) {
      await call("Input.dispatchMouseEvent", {
        type,
        ...position,
        modifiers,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    }
  }
  async function gestures() {
    if (await press("paper", "s", "document.body.classList.contains('script')")) return;
    await drag(await point('[data-word="0"]'), await point('[data-word="1"]'));
    if (await snap("words", "!!q('.word.selected') && !q('#selection').hidden")) return;
    await key("Escape");
    await key("Escape");
    await drag(await point("#tracks .track-josh", 0.51), await point("#tracks .track-josh", 0.53));
    if (await snap("scrub", `q('#clock').textContent!=='00:18:13'`)) return;
    await call("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...(await point("#scrub", 0.51)),
      deltaX: 0,
      deltaY: -100,
      modifiers: 2,
    });
    if (await snap("wheel", "q('[data-act=fit]').textContent!=='Fit'")) return;
    await key("\\");
    await drag(
      await point("#tracks .track-ian", 0.512),
      await point("#tracks .track-ian", 0.527),
      8,
    );
    if (await snap("drag-mute", "!!q('.track-ian .muted')")) return;
    const mute = await point(".track-ian .muted");
    await drag(mute, mute, 8);
    if (await snap("unmute", "!q('.track-ian .muted')")) return;
    await until("unmute notice expired", () => js(`q('#message').textContent===''`), 7500);
    if (await button("join-before-typing", '#stack [data-id="join"]')) return;
    await edit("[name=time-josh-out]", "+2");
    if (await snap("typed", "!!q('.audio-edge')")) return;
    for (const [mode, keyName] of [
      ["only", "c"],
      ["uncut", "u"],
      ["around", "a"],
    ]) {
      await key(keyName!);
      await until(mode! + " playing", () => js(`!${video}.paused && !!q('#pass').textContent`));
      if (await snap(mode!, `${video}.paused && !!q('#pass').textContent`)) return;
      if (await press(mode! + "-exit", "Escape", "!q('#pass').textContent")) return;
    }
    if (through) throw Error("unknown checkpoint: " + through);
  }
  try {
    if (
      await snap(
        notes
          ? "notes-room"
          : counts
            ? "counts-room"
            : adopt
              ? "adopt-room"
              : mic
                ? "mic-room"
                : desk
                  ? "desk-room"
                  : lists
                    ? "list-room"
                    : races
                      ? "race-room"
                      : alter
                        ? "alter-room"
                        : movies
                          ? "cinema"
                          : commands
                            ? "command-room"
                            : collection
                              ? "library"
                              : framing
                                ? "with-share"
                                : "watch",
        ready,
      )
    )
      return;
    if (process.argv.includes("--uncut")) {
      if (await button("uncut-join", '#stack [data-id="join"]')) return;
      await key("u");
      await until("uncut playing", () => js(`!${video}.paused && !!q('#pass').textContent`));
      if (await snap("uncut-paused", `${video}.paused && !!q('#pass').textContent`)) return;
      if (await button("uncut-picture", "[name=time-end]")) return;
      if (await button("uncut-stop", "[name=time-josh-in]")) return;
      if (await button("uncut-start", "[name=time-josh-out]")) return;
      await js("document.activeElement?.blur()");
      if (await press("uncut-next", "ArrowRight", `q('#clock').textContent==='00:19:20'`)) return;
      await button("uncut-set", "[data-field=josh-out] .here", `!q('#pass').textContent`);
      return;
    }
    if (proposals) {
      // A refused list belongs in the list itself. An earlier request
      // finishing after a newer one must not overwrite those newer runs.
      await js(`{
        const native=window.fetch;
        let count=0;
        window.fetch=(url,options)=>{
          if(url!=='/api/proposals') return native(url,options);
          ++count;
          if(count===1) return Promise.resolve(Response.json({error:'No <runs> yet'},{status:503}));
          if(count===2) return new Promise(resolve=>{window.oldList=()=>resolve(Response.json([]))});
          return native(url,options);
        };
      }`);
      if (await button("proposal-refused", "#starting", `q('#runs').textContent==='No <runs> yet'`))
        return;
      await click("#starting");
      await click("#starting");
      await until("delayed list", () => js("!!window.oldList"));
      await click("#starting");
      if (await button("proposal-fresh", "#starting", `!!q('#runs button')`)) return;
      await js("oldList()");
      if (await snap("proposal-late", `!!q('#runs button')`)) return;
      await button("proposal-read", "#runs button", `!!q('#apply')`);
      return;
    }
    if (notes) {
      if (await button("notes-stale", "#notes", "!q('#notes-stale').hidden")) return;
      if (await button("notes-fit", "#notes-fit", "q('#notes-stale').hidden")) return;
      await js(`hold('/api/decisions')`);
      await edit("#notes-summary", "Fresh summary & 🎙");
      await click("#copy-notes");
      ok(!(await js("window.copied")), "copied before the save");
      await js("release()");
      if (await snap("notes-copy", `window.copied?.startsWith('Fresh summary & 🎙')`)) return;
      await js(`hold('/api/decisions')`);
      await edit("#notes-chapters input", "Edited <title>");
      await click("#add-chapter");
      await js("release()");
      if (await snap("notes-new", `q('#notes-chapters').children.length===2`)) return;
      if (
        await button(
          "notes-remove",
          '#notes-chapters [data-index="1"] [data-note-act=remove]',
          `q('#notes-chapters').children.length===1`,
        )
      )
        return;
      await js(`hold('/api/notes/write')`);
      if (await button("notes-writing", "#write-notes", `q('#notes-chapters input').disabled`))
        return;
      await js("release()");
      await snap("notes-failed", `q('#notes-message').textContent.includes('Fixture refused')`);
      return;
    }
    if (filings) {
      const candidate = "[data-art=cover] [data-candidate]";
      if (await button("filing-list", "#art", `window.artReads===1 && !!q('${candidate}')`)) return;
      await js(`hold('/api/art/cover/pick'); q('${candidate}').click()`);
      if (
        await snap(
          "filing-start",
          `q('${candidate}').disabled && q('[data-art=cover] .message').textContent==='Filing…'`,
        )
      )
        return;
      await js(`q('#art-thumbnail-prompt').focus()`);
      await call("Input.insertText", { text: "A draft for later." });
      await js(`release()`);
      const current = `!!q('[data-art=cover] .filed img') && q('${candidate}').textContent==='Filed' && q('#art-thumbnail-prompt').value==='A draft for later.'`;
      if (await snap("filing-done", current)) return;
      await js(`releaseList()`);
      if (await snap("filing-refresh", `window.artReads===2 && ${current}`)) return;
      return;
    }
    if (artCounts) {
      if (await button("count-art", "#art", `!q('#artwork').hidden`)) return;
      await edit("#art-cover-prompt", "Count on the cover.");
      if (await snap("count-art-written")) return;
      for (const [name, value] of [
        ["invalid", "7"],
        ["valid", "5"],
      ]) {
        await js(
          `q('[data-art=cover] [name=stillCount]').value=${JSON.stringify(value)};q('[data-art=cover] [data-art-act=stills]').click()`,
        );
        if (
          await snap(
            "count-art-" + name,
            name === "valid"
              ? `q('[data-art=cover] .message').textContent.includes('Fixture refused')`
              : "true",
          )
        )
          return;
      }
      return;
    }
    if (counts) {
      if (
        await button(
          "counts-slot",
          '#stack [data-id="robot"]',
          `!!q('#candidates [data-candidate]')`,
        )
      )
        return;
      await edit("#stillPrompt", "Live count test.");
      if (await snap("counts-saved", `q('#stillPrompt').value==='Live count test.'`)) return;
      for (const [name, value] of [
        ["counts-large", "7"],
        ["counts-empty", ""],
        ["counts-fraction", "2.5"],
        ["counts-six", "6"],
      ]) {
        await js(
          `q('.slot [name=stillCount]').value=${JSON.stringify(value)}; q('[data-slot=stills]').click()`,
        );
        if (
          await snap(
            name!,
            value === "6"
              ? `q('#outcome').textContent.includes('Fixture refused')`
              : `q('#message').textContent.includes('Choose 1 to')`,
          )
        )
          return;
      }
      if (await button("counts-plain", "[data-slot=plain]")) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (adopt) {
      const active = `q('#record')?.textContent==='Stop' && q('#voice time')?.textContent==='01:07.0'`;
      if (await button("adopt-timer", '#stack [data-id="robot"]', active)) return;
      if (
        await button(
          "adopt-lost",
          "#record",
          `${active} && q('#message').textContent.includes('Failed to fetch')`,
        )
      )
        return;
      if (
        await button(
          "adopt-refused",
          "#record",
          `q('#record').textContent==='Record' && q('#message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (mic) {
      if (
        await button(
          "mic-absent",
          '#stack [data-id="robot"]',
          `!!q('#retry-mics') && q('#message').textContent.includes('USB & XLR is not connected')`,
        )
      )
        return;
      if (
        await button(
          "mic-retry",
          "#retry-mics",
          `!!q('#voice option[value=Studio]') && !q('#record').disabled`,
        )
      )
        return;
      if (
        await button(
          "mic-blocked",
          "#record",
          `q('#message').textContent.includes('Nothing was recorded')`,
        )
      )
        return;
      for (const [name, value] of [
        ["mic-change", "Studio"],
        ["mic-default", ""],
      ]) {
        await js(
          `{const select=q('#voice select');select.value=${JSON.stringify(value)};select.dispatchEvent(new Event('change',{bubbles:true}));}`,
        );
        if (await snap(name!, `q('#message').textContent.includes('Cannot remember microphone')`))
          return;
      }
      if (
        await button(
          "mic-start",
          "#record",
          `q('#message').textContent.includes('Fixture refused /api/slots/')`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (desk) {
      await js(`hold('/api/place')`);
      if (await press("desk-script", "s", `document.body.classList.contains('script')`)) return;
      if (await press("desk-back", "s", `!document.body.classList.contains('script')`)) return;
      await js(`release()`);
      if (await snap("desk-sent")) return;
      if (await button("desk-refused", "#render", `!q('#render-error').hidden`)) return;
      if (await button("desk-tracks", "#track-menu summary", `q('#track-menu').open`)) return;
      if (
        await press(
          "desk-dismiss",
          "Escape",
          `!q('#track-menu').open && !q('#render-error').hidden && document.activeElement===q('#track-menu summary')`,
        )
      )
        return;
      if (await press("desk-clear", "Escape", `q('#render-error').hidden`)) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (sting) {
      if (
        await press(
          "sting-none",
          "h",
          `q('#message').textContent.includes('Move the playhead into the bumper')`,
        )
      )
        return;
      if (await button("sting-slot", '#stack [data-id="robot"]', `!!q('#videos video')`)) return;
      if (
        await button(
          "sting-empty",
          "[data-field=sting] .here",
          `q('#message').textContent.includes('no bumper')`,
        )
      )
        return;
      if (
        await button(
          "sting-picked",
          "#videos [data-slot=pick]",
          `!!q('#videos [aria-pressed=true]')`,
        )
      )
        return;
      await edit("[name=time-sting]", "00:03:23");
      if (await snap("sting-short", `q('#message').textContent.includes('at least')`)) return;
      await js(`for(const by of [5,5,-1])q('[data-field=sting] [data-delta="'+by+'"]').click()`);
      if (await snap("sting-steps", `q('[name=time-sting]').value==='00:06:14'`)) return;
      if (await button("sting-jump", "[name=time-sting]")) return;
      await js("document.activeElement.blur()");
      if (await press("sting-same", "h", `q('#message').textContent.includes('already')`)) return;
      await key("ArrowLeft");
      if (await press("sting-here", "h", `q('#message').textContent.startsWith('Sting at')`))
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (damaged) {
      if (await button("damaged-slot", '#stack [data-id="robot"]', `!!q('#videos video')`)) return;
      const tile = "#videos .still:nth-child(2) video";
      await js(`q('${tile}').scrollIntoView({block:'center'})`);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await point(tile)) });
      if (await snap("movie-hover", `!q('${tile}').paused && q('${tile}').readyState>=2`)) return;
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 10 });
      if (await snap("movie-out", `q('${tile}').paused`)) return;
      if (
        await button(
          "damaged",
          "[data-slot=compare]",
          `!q('#replay').disabled && !!q('#comparisons button:disabled') && q('#comparisons').textContent.includes('Cannot play') && !q('#comparisons video').paused`,
        )
      )
        return;
      await js(`q('#comparisons video').pause()`);
      if (await button("survivor", "#replay", `!q('#comparisons video').paused`)) return;
      if (await button("damaged-close", "#results [data-act=dismiss]", `q('#results').hidden`))
        return;
      return;
    }
    if (movies) {
      if (await button("movie-slot", '#stack [data-id="robot"]', `!!q('#videos video')`)) return;
      if (
        await button(
          "movie-large",
          "#videos [data-large]",
          `q('#large').open && !q('#large video').paused && q('#large video').readyState>=2`,
        )
      )
        return;
      if (
        await press(
          "movie-next",
          "ArrowRight",
          `q('#large small').textContent==='2 / 2' && !q('#large video').paused && q('#large video').readyState>=2`,
        )
      )
        return;
      if (await button("close-movie", "#large > button", `!q('#large').open`)) return;
      const together = `!q('#results').hidden && !q('#replay').disabled && [...document.querySelectorAll('#comparisons video')].filter(v=>!v.paused).length===2`;
      if (await button("together", "[data-slot=compare]", together)) return;
      if (await button("replay", "#replay", together)) return;
      if (
        await button(
          "choose-video",
          "#comparisons button",
          `q('#results').hidden && !!q('#videos [aria-pressed=true]')`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (lists) {
      if (await button("list-slot", '#stack [data-id="robot"]', `!!q('#candidates .agent')`))
        return;
      // An agent finishing must not recreate its neighbours, lose the open
      // prompt or reload a picture already on the screen.
      await js(`window.held=q('#candidates .still-set .tiles').firstElementChild;
        q('#candidates .still-set details').open=true`);
      if (await button("list-art", "#art", `!!q('#artwork .agent')`)) return;
      await until("bounded list retry", () => js(`!!q('#stills-status [data-read]')`), 20000);
      const retained = `held===q('#candidates .still-set .tiles').firstElementChild && q('#candidates .still-set details').open`;
      if (await snap("list-stale", retained)) return;
      if (
        await button(
          "list-retry",
          "#stills-status [data-read]",
          `!!q('#candidates [data-candidate]') && !q('#stills-status [data-read]') && ${retained}`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (races) {
      if (
        await button("race-slot", '#stack [data-id="robot"]', `!!q('#candidates [data-candidate]')`)
      )
        return;
      await js(`hold('/api/decisions')`);
      await edit("#stillPrompt", "A saved still.");
      await js(`q('[data-slot=stills]').click();q('[data-slot=stills]').click()`);
      if (await snap("race-edit")) return;
      await js(`release()`);
      if (await snap("race-sent", `q('#outcome').textContent.includes('Fixture refused')`)) return;
      await js(`hold('/api/enhance');q('[data-slot=stillPrompt]').click()`);
      if (await snap("race-enhancing", `q('[data-slot=stillPrompt]').disabled`)) return;
      await js(`release()`);
      if (await snap("race-enhanced", `q('#message').textContent.includes('Fixture refused')`))
        return;
      await js(`hold('/api/decisions');q('#candidates [data-candidate]').click()`);
      // A separate input event targets the buttons redrawn after the pick.
      await click("#seconds button:not([aria-pressed=true])");
      if (await snap("race-choices")) return;
      await js(`release()`);
      if (
        await snap(
          "race-chosen",
          `!!q('.seed img') && !q('[data-slot=video]').disabled && q('[data-seconds="10"]').ariaPressed==='true'`,
        )
      )
        return;
      await until("notice expired", () => js(`!q('#message').textContent`), 7500);
      await click("#art");
      await js(`hold('/api/decisions')`);
      await edit("#art-cover-prompt", "A saved cover.");
      await js(`const b=q('[data-art=cover] [data-art-act=stills]');b.click();b.click()`);
      if (await snap("race-asking", `q('[data-art=cover] [data-art-act=stills]').disabled`)) return;
      await js(`release()`);
      if (
        await snap(
          "race-cover",
          `q('[data-art=cover] .message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (alter) {
      const box = "#large textarea";
      if (
        await button("cast-slot", '#stack [data-id="robot"]', `!!q('#candidates [data-candidate]')`)
      )
        return;
      await js(`q('#stillPrompt').focus()`);
      await call("Input.insertText", { text: "Josh, Ian, Red and the dog." });
      if (await snap("cast-typing", `q('#stillPrompt + .cast').textContent.includes('drawn from')`))
        return;
      await edit("#stillPrompt", "Josh, Ian, Red, blue, yellow and green.");
      if (await snap("cast-limit", `q('#stillPrompt + .cast').textContent.includes('at most')`))
        return;
      if (
        await button(
          "alter-button",
          "#candidates [data-alter]",
          `q('#large').open && !q('#large form').hidden`,
        )
      )
        return;
      await edit(box, "  Add <more> light.  ");
      await edit("#large form input", "2");
      await js(`q('#large .alter').focus()`);
      if (await press("alter-next", "ArrowRight", `!q('${box}').value`)) return;
      await edit(box, "This draft stays.");
      await js(`q('#large .alter').focus()`);
      if (await press("alter-back", "ArrowLeft", `q('${box}').value.includes('light')`)) return;
      if (
        await button(
          "alter-rejected",
          "#large form button",
          `q('#message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      await click("#large > button");
      await click("#art");
      await edit("#art-cover-prompt", "Ian and Josh with a dog.");
      if (
        await snap("cast-cover", `q('#art-cover-prompt + .cast').textContent.includes('plushie')`)
      )
        return;
      await click("[data-art=cover] [data-alter]");
      await call("Input.insertText", { text: "  Change the background.  " });
      if (
        await press(
          "alter-accepted",
          "Enter",
          `!q('#large').open && q('#message').textContent.includes('Altering')`,
        )
      )
        return;
      if (
        await button(
          "alter-cleared",
          "[data-art=cover] [data-alter]",
          `q('#large').open && !q('${box}').value`,
        )
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (commands) {
      if (
        await button(
          "command-slot",
          '#stack [data-id="robot"]',
          `!!q('#candidates [data-candidate]')`,
        )
      )
        return;
      if (await button("setup", "[data-slot=setup]", `!!q('#setup details')`)) return;
      await edit("#stillPrompt", "The shot & the room.");
      if (await snap("still-prompt")) return;
      if (
        await button(
          "enhance",
          "[data-slot=stillPrompt]",
          `q('#message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      if (
        await button(
          "ask-stills",
          "[data-slot=stills]",
          `q('#outcome').textContent.includes('Fixture refused')`,
        )
      )
        return;
      if (await button("command-pick", "#candidates [data-candidate]", `!!q('.seed img')`)) return;
      await edit("#motionPrompt", "Move left.");
      if (await snap("video-prompt")) return;
      if (
        await button(
          "ask-video",
          "[data-slot=video]",
          `q('#outcome').textContent.includes('/video')`,
        )
      )
        return;
      await click("[data-slot=bakeoff]");
      await click("#models input:not(:disabled)");
      await click("#models input:not(:disabled):not(:checked)");
      if (
        await button(
          "ask-bakeoff",
          "#quote button",
          `q('#outcome').textContent.includes('/bakeoff')`,
        )
      )
        return;
      await until("notification gone", () => js(`!q('#message').textContent`), 7500);
      await click("#art");
      await edit("#art-cover-prompt", "A studio cover");
      if (await snap("cover-prompt")) return;
      if (
        await button(
          "ask-cover",
          "[data-art=cover] [data-art-act=stills]",
          `q('[data-art=cover] .message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      await click("#notes");
      if (
        await button(
          "ask-notes",
          "#write-notes",
          `q('#notes-message').textContent.includes('Fixture refused')`,
        )
      )
        return;
      await click("#learn");
      if (
        await button(
          "accept-lesson",
          "#accept-lesson",
          `q('#lesson-status').textContent.includes('Fixture refused')`,
        )
      )
        return;
      if (
        await button(
          "dismiss-lesson",
          "#dismiss-lesson",
          `q('#learn').textContent==='Learn' && q('#lesson').hidden`,
        )
      )
        return;
      if (await button("ask-learn", "#learn", `q('#learn').disabled`)) return;
      await click("#starting");
      await edit("#note", "  A shorter start.  ");
      if (await button("ask-proposal", "#propose", `q('#propose').disabled`)) return;
      if (await button("render-error", "#render", `!q('#render-error').hidden`)) return;
      if (await button("close-error", "#render-error button", `q('#render-error').hidden`)) return;
      if (await button("ask-save", "#save", `!q('#tray').hidden && q('#save').disabled`)) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (framing) {
      const choose = async (name: string, index: number) =>
        js(
          `{const el=q('select[name=${name}]');el.selectedIndex=${index};el.dispatchEvent(new Event('change',{bubbles:true}));}`,
        );
      if (await button("before-share", '#stack [data-id="camera"]')) return;
      await choose("layout", 3);
      if (await snap("shared", `q('#monitor').classList.contains('aimed') && !!q('.framing')`))
        return;
      if (await button("whole", "[data-frame=whole]", `!q('#framing').hidden`)) return;
      if (await button("fill", "[data-frame=fills]")) return;
      await choose("preset", 1);
      if (await snap("rail-share")) return;
      await choose("corner", 0);
      if (await snap("corner")) return;
      await call("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        ...(await point("#monitor video", 0.42)),
        deltaX: 0,
        deltaY: -100,
      });
      if (await snap("magnify", `!q('#framing').hidden`)) return;
      await drag(await point("#monitor video", 0.42), await point("#monitor video", 0.46));
      if (await snap("pan-share")) return;
      await js(
        `{const slider=q('.framing [name=y]');slider.value='0.25';for(const name of ['input','change'])slider.dispatchEvent(new Event(name,{bubbles:true}));}`,
      );
      if (await snap("slide-share")) return;
      if (await press("leave-share", "ArrowRight", `q('#framing').hidden`)) return;
      const slide = (value: number, end = true) =>
        js(
          `{const slider=q('.framing [name=x]');slider.value='${value}';slider.dispatchEvent(new Event('input',{bubbles:true}));if(${end})slider.dispatchEvent(new Event('change',{bubbles:true}));}`,
        );
      await js(`hold('/api/decisions')`);
      await slide(0.35);
      if (await snap("share-wait")) return;
      await slide(0.28);
      if (await snap("share-following")) return;
      await js("release()");
      if (await snap("share-both", `q('.framing [name=x]').getAttribute('value')==='0.28'`)) return;
      await slide(0.21, false);
      if (await snap("share-held")) return;
      await js(`window.dispatchEvent(new Event('blur'))`);
      if (await snap("share-blur", `q('.framing [name=x]').getAttribute('value')==='0.21'`)) return;
      await slide(0.14);
      if (await press("undo-share", "z", `q('#message').textContent.startsWith('Undone:')`, 2))
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (collection) {
      if (
        await button(
          "gallery",
          '#stack [data-id="robot"]',
          `!!q('#candidates [data-candidate="2"]')`,
        )
      )
        return;
      if (await button("large", "#candidates [data-large]", `q('#large').open`)) return;
      if (await press("next-still", "ArrowRight")) return;
      if (await press("alter", "a", `!q('#large form').hidden`)) return;
      for (const type of ["keyDown", "keyUp"])
        await call("Input.dispatchKeyEvent", {
          type,
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        });
      if (await snap("hide-alter", `q('#large form').hidden`)) return;
      if (await button("picked-still", "#large .use", `!!q('.seed img') && !q('#large').open`))
        return;
      if (await button("other-stills", ".slot .elsewhere summary", `!!q('.elsewhere img')`)) return;
      if (
        await button(
          "picked-other",
          ".elsewhere [data-candidate]",
          `q('.seed').textContent.includes('Cover')`,
        )
      )
        return;
      await edit("#motionPrompt", "Slow pan.");
      if (await snap("motion")) return;
      if (await button("bakeoff", "[data-slot=bakeoff]", `!q('#picker').hidden`)) return;
      if (await button("choose-one", "#models input:not(:disabled)")) return;
      if (await button("choose-two", "#models input:not(:disabled):not(:checked)")) return;
      await key("Escape");
      if (await button("gallery-art", "#art", `!q('#artwork').hidden`)) return;
      if (await button("proposals", "#starting", `!!q('#runs button')`)) return;
      if (await button("comparison", "#runs button", `!!q('#apply')`)) return;
      if (
        await button("applied", "#apply", `q('#message').textContent.includes('Applied proposal')`)
      )
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (voice) {
      if (
        await button(
          "microphone",
          '#stack [data-id="robot"]',
          `!q('#record')?.disabled && !!q('#voice option[value="Test Mic"]')`,
        )
      )
        return;
      await js(
        `{const select=q('#voice select');select.value='Test Mic';select.dispatchEvent(new Event('change',{bubbles:true}));}`,
      );
      if (await snap("picked-mic")) return;
      await click("#record");
      await until("recording", () =>
        js(
          `q('#record').textContent==='Stop' && !!q('#voice time') && q('#jobs .count').textContent==='1'`,
        ),
      );
      await click("#record");
      if (await snap("recorded", `!!q('#voice-trim') && q('#jobs .count').textContent==='0'`))
        return;
      if (local) {
        if (
          await button(
            "local-error",
            "#play-take",
            `!q('#local-take').hidden && q('#local-take p').textContent==='WAV not served here'`,
          )
        )
          return;
        // Supply exactly the same bytes as the recorder double, as a File.
        const wav = (await readFile(join(env.HOME, "raw.wav"))).toString("base64");
        await js(`window.chooseWav=prefix=>{
          const box=q('#local-take input'), name=q('#local-take code').textContent.split('/').at(-1);
          const transfer=new DataTransfer();
          transfer.items.add(new File([Uint8Array.fromBase64('${wav}')],prefix+name));
          box.files=transfer.files;box.dispatchEvent(new Event('change',{bubbles:true}));
        }; chooseWav('wrong-')`);
        if (await snap("local-wrong", `q('#local-take p').textContent==='Choose the named take.'`))
          return;
        await js("chooseWav('')");
        const ended = `q('#local-take').hidden && q('#play-take').textContent.includes('Play take') && !q('#play-take').disabled`;
        if (await snap("local-ended", ended)) return;
        await click("#play-take");
        await until("local replay", () => js(`q('#play-take').textContent.includes('Pause')`));
        await snap("local-replay", ended);
        deepStrictEqual(await js("window.wavReads"), 1);
        return;
      }
      if (
        await button(
          "listen-take",
          "#play-take",
          `q('#play-take').textContent.includes('Play take') && !q('#play-take').disabled`,
        )
      )
        return;
      if (await press("picked-in", "7")) return;
      if (await press("take-in", "ArrowRight", undefined, 1)) return;
      if (await press("picked-out", "t")) return;
      if (await press("take-out", "ArrowLeft", undefined, 1)) return;
      await edit("[name=time-voice-Position]", "+4");
      if (await snap("placed-voice")) return;
      if (await button("speech", "#trim-speech")) return;
      // Let the job finish before the revision is delivered. A second
      // Finalize must not be offered for the same recording in between.
      await js(`hold('/api/state')`);
      if (
        await button(
          "final-updating",
          "#finalize",
          `q('#final-status')?.textContent.includes('Updating slot')`,
        )
      )
        return;
      await js("release()");
      if (await snap("finalized", `q('#final-status')?.textContent.includes('bleeped')`)) return;
      if (await button("removed-take", "#remove-take", `!q('#play-take')`)) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (process.argv.includes("--positions")) {
      if (await button("position-picture", '#stack [data-id="camera"]')) return;
      const box = `q('[name=time-start]')`;
      await js(`{const e=${box};e.focus();e.setSelectionRange(1,1);e.click()}`);
      if (
        await snap(
          "position-select",
          `document.activeElement===${box} && ${box}.selectionStart===0 && ${box}.selectionEnd===${box}.value.length`,
        )
      )
        return;
      await call("Input.insertText", { text: "+2" });
      if (
        await press(
          "position-cancel",
          "Escape",
          `document.activeElement!==${box} && ${box}.value==='00:00:10'`,
        )
      )
        return;
      await edit("[name=time-end]", "soon");
      if (await snap("position-invalid", `q('#message').textContent.startsWith('Type a time')`))
        return;
      await edit("[name=time-end]", "+2");
      if (await snap("position-valid", `q('[name=time-end]').value==='00:01:10'`)) return;
      if (await button("position-slot", '#stack [data-id="robot"]')) return;
      await edit("[name=time-at]", "00:02:00");
      if (await snap("position-cut", `q('#message').textContent.includes('inside a cut')`)) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (process.argv.includes("--trim")) {
      if (await button("trim-join", '#stack [data-id="join"]', `!!q('.trim-controls')`)) return;
      if (
        await press(
          "trim-pick",
          "6",
          `q('[data-field="ian-out"] .pick-edge').ariaPressed==='true'`,
          1,
        )
      )
        return;
      const arrow = { key: "ArrowRight", modifiers: 1 };
      await call("Input.dispatchKeyEvent", { type: "keyDown", ...arrow });
      if (await snap("trim-held", `q('[name=time-ian-out]').value==='+1'`)) return;
      await call("Input.dispatchKeyEvent", { type: "keyDown", ...arrow, autoRepeat: true });
      if (await snap("trim-repeat", `q('[name=time-ian-out]').value==='+2'`)) return;
      await call("Input.dispatchKeyEvent", { type: "keyUp", ...arrow });
      if (await snap("trim-saved", `!q('.trim-controls .pending')`)) return;
      if (
        await button(
          "trim-reset",
          "[data-act=reset-audio]",
          `q('#message').textContent.startsWith('Before:')`,
        )
      )
        return;
      await edit("[name=time-start]", "soon");
      if (await snap("trim-invalid", `q('#message').textContent.startsWith('Type a time')`)) return;
      await edit("[name=time-josh-in]", "2s");
      if (await snap("trim-frames", `q('#message').textContent.startsWith('Type a number')`))
        return;
      await key("5");
      if (
        await press(
          "trim-clamped",
          "ArrowRight",
          `q('#message').textContent.includes('Move Start later')`,
          1,
        )
      )
        return;
      await key("6");
      await js(`hold('/api/decisions')`);
      if (await press("trim-wait", "ArrowRight", `q('[name=time-ian-out]').value==='+1'`, 1))
        return;
      if (await press("trim-following", "ArrowRight", `q('[name=time-ian-out]').value==='+2'`, 1))
        return;
      await js("release()");
      if (
        await snap(
          "trim-both",
          `!q('.trim-controls .pending') && q('[name=time-ian-out]').value==='+2'`,
        )
      )
        return;
      await key("ArrowRight", 1);
      if (await press("trim-undo", "z", `q('#message').textContent.startsWith('Undone:')`, 2))
        return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (process.argv.includes("--gestures")) return await gestures();
    if (process.argv.includes("--reconnect")) {
      refuseStream = true;
      const old = await js("performance.timeOrigin");
      await call("Page.reload");
      if (
        await snap(
          "refused",
          `performance.timeOrigin!==${old} && (${ready}) && !q('#connection').hidden && q('#status').textContent.includes('Retrying')`,
        )
      )
        return;
      if (
        await snap(
          "back-online",
          `q('#connection').classList.contains('back') && !q('#connection').hidden`,
        )
      )
        return;
      if (await snap("recovered", `q('#connection').hidden`)) return;
      if (through) throw Error("unknown checkpoint: " + through);
      return;
    }
    if (await press("shortcuts", "?", "q('#help').open")) return;
    if (await button("closed", "#help [data-act=close]", "!q('#help').open")) return;
    if (await button("add", "#rail [data-act=add]", "q('#add').open")) return;
    await click("#add [data-act=close]");
    if (
      await press("script", "s", "document.body.classList.contains('script') && q('[data-word]')")
    )
      return;
    if (await button("unfollow", "[data-act=follow]")) return;
    if (await press("hide-script", "s", "!document.body.classList.contains('script')")) return;
    if (await press("mute", "m", `${video}.muted`)) return;
    if (await press("sound", "m", `!${video}.muted`)) return;
    if (await press("zoom", "=")) return;
    if (await press("fit", "\\")) return;
    await click("#track-menu summary");
    if (await button("hide-track", "#picture-tracks input")) return;
    await click("#picture-tracks input");
    await click("#track-menu summary");
    if (await snap("tracks")) return;
    // Real playback must advance into the next MediaSource chunk. Return
    // the monitor to frame zero for a deterministic DOM comparison.
    const from = await js(`${video}.currentTime`);
    await click("#play");
    await until("two seconds of playback", () =>
      js(`${video}.currentTime>${from + 2.05} && !${video}.paused`),
    );
    await key("k");
    await click('#stack [data-id="opening"]');
    if (await snap("played", `${video}.paused && q('#clock').textContent==='00:00:00'`)) return;
    if (await press("step", "ArrowRight", "q('#clock').textContent==='00:00:01'")) return;
    if (await press("back", "ArrowLeft", "q('#clock').textContent==='00:00:00'")) return;
    if (await button("show", '#stack [data-id="show"]')) return;
    if (await press("in", "i", "!q('#selection').hidden")) return;
    await key(".");
    await key(".");
    if (await press("out", "o", "q('#selection [data-act=cut]')!==null")) return;
    if (await press("mute-josh", "q", "q('#tracks .muted')!==null")) return;
    if (await press("undo", "z", "q('#tracks .muted')===null", 2)) return;
    if (await press("redo", "z", "q('#tracks .muted')!==null", 10)) return;
    // Account for the 5.5 second notice explicitly instead of racing it
    // against a thumbnail or preview render several actions later.
    await until("history notice expired", () => js(`q('#message').textContent===''`), 7500);
    await key("Escape");
    if (await button("picture", '#stack [data-id="camera"]')) return;
    if (await button("cut", '#stack [data-id="join"]', "!!q('.trim-controls')")) return;
    if (await press("edge", "3")) return;
    if (await press("switch-edge", "t")) return;
    if (await press("nudge", "ArrowRight", undefined, 1)) return;
    if (await button("segment", '#stack [data-id="robot"]', "!!q('#voice')")) return;
    if (
      await button(
        "models",
        '[data-slot="models"]',
        "!q('#picker').hidden && !!q('#models button')",
      )
    )
      return;
    await key("Escape");
    if (await button("variety", ".slot .variety summary")) return;
    if (await button("closing", '#stack [data-id="closing"]')) return;
    if (await button("opening", '#stack [data-id="opening"]')) return;
    if (await press("board", "v", "document.body.classList.contains('board')")) return;
    if (await press("next", "]")) return;
    if (await press("previous", "[")) return;
    for (const [name, id] of [
      ["starting", "proposals"],
      ["art", "artwork"],
      ["jobs", "tray"],
      ["learn", "lesson"],
      ["notes", "shownotes"],
    ]) {
      if (await button(name!, "#" + name, `!q('#${id}').hidden`)) return;
    }
    await edit("#notes-summary", "A changed summary 🎙");
    if (await snap("summary")) return;
    await key("Escape");
    const old = await js("performance.timeOrigin");
    await call("Page.reload");
    if (
      await snap(
        "reload",
        `performance.timeOrigin!==${old} && (${ready}) && document.body.classList.contains('board')`,
      )
    )
      return;
    await key("v");
    const state = await app.api("state");
    await app.api("decisions", {
      revision: state.revision,
      ops: [{ op: "put", decision: segment("other", 103, "From another tab") }],
    });
    if (await snap("sse", "q('#stack').textContent.includes('From another tab')")) return;
    if (through) throw Error("unknown checkpoint: " + through);
  } catch (e) {
    await writeFile(
      join(output, "failure.html.log"),
      await js("document.documentElement.outerHTML"),
    );
    await writeFile(join(output, "requests.log"), JSON.stringify({ requests, errors }, null, 2));
    throw e;
  }
}
try {
  await editor();
  deepStrictEqual(errors, []);
  console.log(
    `ui: ${steps.length} ${record ? "reference checkpoints recorded" : "DOM and request comparisons passed"} through ${steps.at(-1)}`,
  );
} finally {
  socket?.close();
  chrome.kill();
  await quit;
  await app.close();
}
