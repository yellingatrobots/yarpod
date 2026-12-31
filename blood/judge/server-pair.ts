// Two independent writable episodes with the same source bytes. Never put
// the user's PATH, home, library or credentials in a server's environment.
import { execFileSync, spawn } from "node:child_process";
import { deepStrictEqual } from "node:assert/strict";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const commands = [
  [process.execPath, resolve("../src/server/main.ts")],
  [resolve(process.env.YARPOD_BIN ?? "out/yarpod")],
];
export async function chromiumProfile() {
  // Chromium's Unix sockets do not fit under the nested reference checkout.
  const path = await mkdtemp(resolve(await realpath("out"), "../../node_modules/.c-"));
  return {
    path,
    async [Symbol.asyncDispose]() {
      // A network-service child can publish its last state file just after
      // Chromium exits. Retry only removal, never a browser assertion.
      await rm(path, { recursive: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
export async function pair({ fullStock = false, number = 72 } = {}) {
  const tmp = await mkdtemp(resolve("../node_modules/.blood-cli-"));
  const library = join(tmp, "stock"),
    bin = join(tmp, "bin"),
    music = join(library, "MX/31 70S COP SHOW");
  const dirs = ["left", "port"].map((s) => join(tmp, s, `ep${number}`));
  for (const dir of [bin, music, dirs[0]!]) await mkdir(dir, { recursive: true });
  for (const name of ["ffmpeg", "ffprobe"])
    await symlink(
      execFileSync("which", [name], { encoding: "utf8", timeout: 2000 }).trim(),
      join(bin, name),
    );
  await symlink(process.execPath, join(bin, "node"));
  const env = {
    HOME: tmp,
    TMPDIR: tmp,
    PATH: bin,
    YELLING_AT_ROBOTS_LIBRARY: library,
    XDG_CACHE_HOME: join(tmp, "cache"),
    XDG_CONFIG_HOME: join(tmp, "config"),
    XDG_STATE_HOME: join(tmp, "state"),
  };
  function ff(...args: string[]) {
    execFileSync(join(bin, "ffmpeg"), ["-nostdin", "-v", "error", ...args], {
      timeout: 30000,
      env,
    });
  }
  function movie(file: string, seconds: number) {
    ff(
      "-f",
      "lavfi",
      "-i",
      `testsrc2=s=160x90:r=24:d=${seconds}`,
      "-f",
      "lavfi",
      "-i",
      `anullsrc=r=48000:d=${seconds}`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-c:a",
      "aac",
      file,
    );
  }
  movie(join(library, "opening_sequence.mp4"), fullStock ? 23 : 18);
  movie(join(library, "closing_credits.mp4"), fullStock ? 13 : 1);
  ff(
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=8000:d=230",
    "-f",
    "aiff",
    join(music, "POOR BUT HONEST s.AIF"),
  );
  movie(join(dirs[0]!, "josh.mp4"), 5);
  movie(join(dirs[0]!, "foz.mp4"), 5);
  await cp(dirs[0]!, dirs[1]!, { recursive: true });
  return { tmp, bin, dirs, env, ff };
}

export async function fakePrep(bin: string) {
  await writeFile(
    join(bin, "podio"),
    `#!${process.execPath}
import {copyFileSync,mkdirSync,writeFileSync} from 'node:fs';
if(process.argv[2]!=='prep')process.exit(41);
for(const name of process.argv.slice(3,-2)) {
 const h=name.split('.')[0],d='kept/'+h+'/';mkdirSync(d,{recursive:true});
 copyFileSync(name,h+'_prepped.mov');
 writeFileSync(d+h+'_transcript.json',JSON.stringify({version:1,words:[{text:'café-'+h,start:1,end:1.75,confidence:1}]}));
 writeFileSync(d+h+'_manifest.json',JSON.stringify({version:1,spans:[{start:1,end:1.5,term:'foo'}]}));
 writeFileSync(d+'audio_analysis.toml','audio_delay_frames = 4');
 console.log('prepared '+h);
}
`,
    { mode: 0o700 },
  );
}

// A public CLI on a scratch episode. Only the assist judge opts into
// automatic proposals, after installing both stand-ins on its private PATH.
export async function startEditor(
  i: number,
  dir: string,
  env: NodeJS.ProcessEnv,
  options: { withStandins?: boolean; prepare?: boolean; startupMs?: number } = {},
) {
  const [cmd, ...args] = commands[i]!;
  const flags = options.withStandins
    ? []
    : options.prepare
      ? ["--no-propose"]
      : ["--no-prep", "--no-propose"];
  const server = spawn(cmd!, [...args, dir, ...flags, "--no-open"], {
    env,
    timeout: (options.startupMs ?? 15000) + 75000,
    killSignal: "SIGKILL",
  });
  const closed = once(server, "close");
  let out = "",
    err = "";
  const ready = Promise.withResolvers<RegExpExecArray | null>();
  server.stdout.on("data", (s) => {
    out += s;
    const match = /episode (\d+) at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(out);
    if (match) ready.resolve(match);
  });
  server.stdout.once("end", () => ready.resolve(null));
  server.stderr.on("data", (s) => {
    err += s;
  });
  const close = async () => {
    server.kill("SIGTERM");
    await closed;
  };
  const deadline = setTimeout(() => ready.resolve(null), options.startupMs ?? 15000);
  const match = await ready.promise;
  clearTimeout(deadline);
  const url = match?.[2];
  if (url) {
    deepStrictEqual(dir.split("/").at(-1), `ep${match![1]}`);
    async function api(route: string, body?: object, status = 200) {
      const res = await fetch(url + "api/" + route, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(6000),
      });
      const s = await res.text();
      deepStrictEqual(res.status, status, s);
      return JSON.parse(s);
    }
    return { close, url, api, pid: server.pid! };
  }
  await close();
  throw Error(`${cmd} did not start: ${out} ${err}`);
}
