// The archived tests start a second Node by absolute path. Here it is the
// native stream runner that must die by the signal and clean up its workers,
// and the native browser opener that must leave the new session running.
import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ESRCH") return false;
    throw e;
  }
}
const script = `
const {spawn} = require('node:child_process');
const worker = spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'inherit'});
process.stdout.write(worker.pid+'\\n');
setTimeout(()=>{},20000);`;
const stream = spawn(resolve("out/yarpod"), [], { timeout: 15000, killSignal: "SIGKILL" });
const stopped = once(stream, "close", { signal: AbortSignal.timeout(16000) });
const printed = once(stream.stdout, "data", { signal: AbortSignal.timeout(8000) });
stream.stdin.end(
  JSON.stringify({
    op: "ingestStream",
    program: process.execPath,
    args: ["-e", script],
    deadlineMs: 20000,
    ownGroup: true,
  }),
);
const [line] = await printed;
const pid = Number(Buffer.from(JSON.parse(line.toString()).chunk, "hex").toString());
ok(Number.isInteger(pid) && pid > 0 && alive(pid));
stream.kill("SIGTERM");
deepStrictEqual(await stopped, [null, "SIGTERM"]);
for (let tries = 0; tries < 100 && alive(pid); tries++) await delay(20);
ok(!alive(pid), "the stream worker survived SIGTERM");

await using temporary = await mkdtempDisposable(join(tmpdir(), "open-"));
const dir = temporary.path;
const url = "http://127.0.0.1:1/";
const fixture = resolve("out/server-fixture");
const request = (command: string) => JSON.stringify({ method: "browser", url, command });
function opened(command: string) {
  const child = spawnSync(fixture, [], {
    input: request(command),
    encoding: "utf8",
    timeout: 5000,
  });
  if (child.error) throw child.error;
  deepStrictEqual(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}
ok(opened("no-such-opener").error.includes("ENOENT"));
deepStrictEqual(opened("false").error, "false ended with 1");
deepStrictEqual(opened("true"), { ok: null });
const opener = join(dir, "opener");
await writeFile(
  opener,
  `#!${process.execPath}
require('node:fs').writeFileSync(${JSON.stringify(join(dir, "pid"))},process.pid+' '+process.argv[2]);
setTimeout(()=>{},60000);`,
  { mode: 0o700 },
);
const server = spawn(fixture, [], { detached: true, timeout: 14000, killSignal: "SIGKILL" });
const ended = once(server, "close", { signal: AbortSignal.timeout(15000) });
server.stdin.end(request(opener));
for (let tries = 0; tries < 200 && !existsSync(join(dir, "pid")); tries++) await delay(50);
const [id, address] = (await readFile(join(dir, "pid"), "utf8")).split(" ");
const browser = Number(id);
ok(Number.isInteger(browser) && browser > 0);
try {
  deepStrictEqual(address, url);
  ok(server.pid);
  process.kill(-server.pid, "SIGINT");
  deepStrictEqual(await ended, [null, "SIGINT"]);
  await delay(200);
  ok(alive(browser), "the browser was not detached");
} finally {
  if (alive(browser)) process.kill(browser, "SIGKILL");
}
console.log("process: stream worker stopped, browser detached, three opener results passed");
