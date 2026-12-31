// Exercise the real opener, not just GET /. A private xdg-open points at a
// fresh Chromium profile, with an unusable proxy for all non-loopback hosts.
import { deepStrictEqual, ok } from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { segment } from "../../test/server/helpers.ts";
import { chromiumProfile, commands, fakePrep, pair } from "./server-pair.ts";

const chrome = execFileSync("which", ["chromium"], { encoding: "utf8", timeout: 2000 }).trim();
const { bin, dirs, env } = await pair();
await writeFile(
  join(bin, "xdg-open"),
  `#!${process.execPath}
import {spawnSync} from 'node:child_process';
import {openSync,writeFileSync} from 'node:fs';
const dir = process.env.PROFILE;
const url = new URL(process.argv[2]);
if(url.hostname !== '127.0.0.1' || process.env.COMFY_CLOUD_API_KEY) process.exit(42);
const log = openSync(dir+'/chrome.log','w');
const run = spawnSync(${JSON.stringify(chrome)}, [
  '--headless','--disable-background-networking','--no-default-browser-check','--no-first-run',
  '--disable-sync','--disable-extensions','--disable-component-update','--disable-domain-reliability',
  '--disable-breakpad','--metrics-recording-only','--proxy-server=http://127.0.0.1:1',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--mute-audio',
  '--user-data-dir='+dir, '--remote-debugging-port=0',url.href
],{env:{HOME:dir,TMPDIR:dir,PATH:process.env.PATH,DO_NOT_TRACK:'1'},stdio:['ignore',log,log],timeout:60000,killSignal:'SIGKILL'});
writeFileSync(dir+'/closed', String(run.status));
if(run.error)throw run.error;
process.exitCode = run.status ?? 1;
`,
  { mode: 0o700 },
);
// Like the ingest judge, prepare both takes without calling podio. The page
// must actually receive the words and bleeps from these kept files.
await fakePrep(bin);

async function until(label: string, predicate: () => unknown, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return;
    await delay(50);
  }
  throw Error(`timed out: ${label}`);
}
async function debuggerFor(profile: string, url: string) {
  const path = join(profile, "DevToolsActivePort");
  await until("browser opener", () => existsSync(path));
  const port = (await readFile(path, "utf8")).split("\n")[0];
  let target: { webSocketDebuggerUrl: string } | undefined;
  await until("episode tab", async () => {
    const pages = await (
      await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })
    ).json();
    target = pages.find((p: { type: string; url: string }) => p.type === "page" && p.url === url);
    return target;
  });
  ok(target, "no episode tab");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open", { signal: AbortSignal.timeout(3000) });
  let id = 0;
  async function send(method: string, params = {}) {
    const serial = ++id;
    socket.send(JSON.stringify({ method, id: serial, params }));
    const signal = AbortSignal.timeout(5000);
    while (!signal.aborted) {
      const [event] = await once(socket, "message", { signal });
      const reply = JSON.parse(event.data);
      if (reply.id !== serial) continue;
      if (reply.error) throw Error(JSON.stringify(reply.error));
      if (reply.result.exceptionDetails) throw Error(JSON.stringify(reply.result.exceptionDetails));
      return reply.result;
    }
    throw Error(`timed out: ${method}`);
  }
  const evaluate = async (expression: string) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true, userGesture: true })).result
      .value;
  return { send, evaluate, socket };
}
async function exercise(i: number) {
  await using temporary = await chromiumProfile();
  const profile = temporary.path;
  const [cmd, ...args] = commands[i]!;
  const dir = dirs[i]!;
  const config = join(profile, "config");
  const server = spawn(cmd!, [...args, dir, "--no-propose"], {
    env: {
      ...env,
      XDG_CONFIG_HOME: config,
      PROFILE: profile,
    },
    timeout: 75000,
    killSignal: "SIGKILL",
  });
  const ended = once(server, "close");
  let out = "",
    errors = "";
  server.stdout.on("data", (s) => {
    out += s;
  });
  server.stderr.on("data", (s) => {
    errors += s;
  });
  let page;
  try {
    await until("CLI", () => server.exitCode !== null || out.includes("episode 72 at "));
    const url = /episode 72 at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(out)?.[1];
    ok(url, errors);
    const prep = errors.replaceAll(dir, "$DIR").replace(/\b\d+:\d\d\b/g, "$TIME");
    ok(prep.includes("prepared 1 part(s)"), prep);
    async function api(path: string, body?: object, status = 200) {
      const response = await fetch(url + "api/" + path, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000),
      });
      const content = await response.text();
      deepStrictEqual(response.status, status, content);
      return JSON.parse(content.replaceAll(dir, "$DIR").replaceAll(config, "$CONFIG"));
    }
    page = await debuggerFor(profile, url);
    const { evaluate, send } = page;
    const ready = `document.querySelector('#episode')?.textContent.includes('Episode 72') && document.querySelector('#monitor video')?.readyState >= 2`;
    await until("preview", () => evaluate(ready), 25000);
    const watch = await evaluate(`(() => {
      const v=document.querySelector('#monitor video');
      const text=id=>document.querySelector(id).textContent;
      return {title:document.title,episode:text('#episode'),length:text('#total'),problem:text('#problem'),decisions:text('#stack'),
        width:v.videoWidth,height:v.videoHeight,duration:v.duration,
        assets:performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(s=>/^\\/(ui|core|blood)\\//.test(s)).sort()};
    })()`);
    if (!i) ok(watch.assets.includes("/ui/app.ts") && watch.assets.includes("/core/time.ts"));
    ok(watch.width > 0 && watch.height > 0 && watch.duration > 0);
    deepStrictEqual(watch.problem, "");
    await evaluate(`document.querySelector('#play').click()`);
    await until("play past a chunk boundary", () =>
      evaluate(`document.querySelector('#monitor video').currentTime > 2.1`),
    );
    await evaluate(`document.querySelector('#play').click()`);
    const change = await api("decisions", {
      revision: 0,
      ops: [{ op: "put", decision: segment("robot", 55, "Browser test") }],
    });
    await until("SSE revision", () =>
      evaluate(`document.querySelector('#stack').textContent.includes('Browser test')`),
    );
    await evaluate(`document.querySelector('[data-act=review]').click()`);
    await until("saved review board", async () => (await api("place")).view === "review");
    const place = await api("place");
    const before = await evaluate("performance.timeOrigin");
    await send("Page.reload");
    await until("replayed review board", () =>
      evaluate(
        `performance.timeOrigin !== ${before} && document.body?.classList.contains('board') && (${ready})`,
      ),
    );
    const board = await evaluate(
      `({script:document.querySelector('#script').textContent,problem:document.querySelector('#problem').textContent,strip:document.querySelector('#strip').textContent})`,
    );
    ok(board.script.includes("café-josh") && board.script.includes("café-ian"), board.script);
    deepStrictEqual(board.problem, "");
    const state = await api("state");
    deepStrictEqual(state, change);
    ok(state.episode.parts[0].bleeps.length === 2);
    // A missing account must be reported, not contacted. Compare the
    // diagnostics the browser shows even when no generation is requested.
    const unavailable = () => api("balance", undefined, 502);
    const balance = [await unavailable()];
    const secrets = join(config, "sops-nix/secrets"),
      file = join(secrets, "comfy.env");
    await mkdir(join(config, "sops-nix"), { recursive: true });
    await writeFile(secrets, "not a directory");
    balance.push(await unavailable());
    await rename(secrets, secrets + ".old");
    await mkdir(file, { recursive: true });
    balance.push(await unavailable());
    await rename(file, file + ".old");
    await symlink(file, file);
    balance.push(await unavailable());
    await rename(file, file + ".loop");
    await writeFile(file, "# no account\n");
    balance.push(await unavailable());
    return { prep, watch, place, board, state, balance };
  } catch (e) {
    console.error(cmd, profile, out, errors);
    if (page) console.error(await page.evaluate("document.body?.innerText.slice(0,1000)"));
    throw e;
  } finally {
    try {
      if (page) {
        await page.send("Browser.close");
        // The opener is detached. Don't remove a profile Chromium is still saving.
        await until("browser shutdown", () => existsSync(join(profile, "closed")));
        deepStrictEqual(await readFile(join(profile, "closed"), "utf8"), "0");
      }
    } finally {
      page?.socket.close();
      server.kill("SIGTERM");
      await ended;
    }
  }
}
const old = await exercise(0);
const native = await exercise(1);
// The native page replaces exactly the original modules, keeping the CSS.
const assets = [
  ...old.watch.assets.filter((path: string) => !path.endsWith(".ts")),
  "/blood/host.js",
  "/blood/page.js",
  "/blood/ui.wasm",
].sort();
deepStrictEqual(native, { ...old, watch: { ...old.watch, assets } });
console.log(
  `server-browser: 2 Chromium launches, fake prep, ${native.watch.assets.length} browser assets, playback across chunks, SSE edit and review board reload passed`,
);
