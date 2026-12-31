// Stub only ffmpeg's art operations. The two public CLIs still ingest the
// episode with real tools, pick in response to HTTP, archive and log results.
import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdir, readFile, readdir, rename, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pair, startEditor } from "./server-pair.ts";
const { bin, dirs, env } = await pair({ number: 7 });
const ff = join(bin, "real-ffmpeg");
await rename(join(bin, "ffmpeg"), ff);
await writeFile(
  join(bin, "ffmpeg"),
  `#!${process.execPath}
import {appendFileSync,existsSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const args=process.argv.slice(2),src=args[args.indexOf('-i')+1],dir=process.env.EPISODE;
if(!src?.startsWith(dir+'/yarpod/generated/')){
 const run=spawnSync(${JSON.stringify(ff)},args,{stdio:'inherit',timeout:30000});
 if(run.error)throw run.error;
 process.exit(run.status??1);
}
appendFileSync(dir+'/calls',JSON.stringify(args)+'\\n');
const name=basename(src),decode=args.includes('-xerror');
if(name==='held.png'&&decode){
 writeFileSync(dir+'/began','');
 const end=Date.now()+2500;
 while(!existsSync(dir+'/release')){if(Date.now()>end)process.exit(52);await delay(10)}
}
if(name==='truncated.png'){console.error('  not a whole image  ');process.exit(0)}
if(decode)process.exit(0);
if(name==='broken.png'){console.error(' scaling failed ');process.exit(18)}
const enough=args.includes('31')||args.some(a=>a.includes('palettegen'));
const contents=name==='huge.png'||(name==='large.png'&&!enough)?Buffer.alloc(2000000):name;
writeFileSync(args.at(-1),contents);
`,
  { mode: 0o700 },
);
const library = env.YELLING_AT_ROBOTS_LIBRARY;
const oldArt = join(library, "ASSETS/episode07");
await mkdir(oldArt, { recursive: true });
await writeFile(join(oldArt, "podcast_cover.png"), "legacy picture");
for (const kind of ["normal", "plushies"]) {
  const cast = join(library, "CHARACTER_REF", kind);
  await mkdir(cast, { recursive: true });
  for (const name of [
    "B 2.jpeg",
    "a.png",
    ".skip.jpg",
    "TITLE.png",
    "İ.webp",
    "🪐.PNG",
    "\ue000.jpg",
    "a.robot.JPG",
    "no.txt",
  ])
    await writeFile(join(cast, name), name);
}
async function exercise(i: number) {
  const dir = dirs[i]!,
    state = join(dir, "yarpod"),
    generated = join(state, "generated");
  const app = await startEditor(i, dir, { ...env, EPISODE: dir });
  const { api } = app;
  try {
    const old = await api("art");
    deepStrictEqual(old.cover, join(oldArt, "podcast_cover.png"));
    const reply = await fetch(app.url + "api/file?path=" + encodeURIComponent(old.cover), {
      signal: AbortSignal.timeout(3000),
    });
    deepStrictEqual(reply.status, 200, "the announced cover must be readable");
    deepStrictEqual(await reply.text(), "legacy picture");
    const replies = [old, await api("characters")];
    await mkdir(generated, { recursive: true });
    for (const name of [
      "podcast_cover_12.png",
      "podcast_cover_2.png",
      "podcast_cover_099.png",
      "podcast_cover.png",
      "video_thumbnail",
      "video_thumbnail.JPG",
    ]) {
      const path = join(dir, name);
      await writeFile(path, name);
      await utimes(path, 1700000000, 1700000000);
    }
    const before = await api("art");
    deepStrictEqual(before.cover, join(dir, "podcast_cover_12.png"));
    replies.push(before);
    async function pick(name: string, kind = "cover", status = 200) {
      const still = join(generated, name);
      await writeFile(still, name);
      return api(`art/${kind}/pick`, { still }, status);
    }
    const pending = pick("held.png").then(
      (file) => ({ file }),
      (error) => ({ error }),
    );
    const deadline = Date.now() + 4000;
    while (!(await stat(join(dir, "began")).catch(() => false))) {
      ok(Date.now() < deadline, "ffmpeg was not started");
      await delay(10);
    }
    deepStrictEqual((await api("state")).revision, 0);
    deepStrictEqual(await api("art"), before);
    await writeFile(join(dir, "release"), "");
    deepStrictEqual(
      await pending,
      { file: { file: join(dir, "podcast_cover.png") } },
      "scaling blocked the editor",
    );
    for (const kind of ["cover", "thumbnail"]) {
      replies.push(await pick("large.png", kind));
      for (const name of ["huge.png", "broken.png", "truncated.png"])
        replies.push(await pick(name, kind, 500));
      replies.push(await api("art"));
    }
    for (const name of ["josh.mp4", "calls"])
      replies.push(await api("art/cover/pick", { still: join(dir, name) }, 403));
    deepStrictEqual((await readdir(generated)).sort(), [
      "broken.png",
      "held.png",
      "huge.png",
      "large.png",
      "truncated.png",
    ]);
    ok(!(await readdir(dir)).some((s) => s.startsWith(".art-")));
    const saved: Record<string, string> = {};
    for (const name of [
      "podcast_cover.png",
      "video_thumbnail.jpg",
      ...(await readdir(join(dir, "archive"))).sort().map((f) => "archive/" + f),
    ])
      saved[name] = await readFile(join(dir, name), "utf8");
    const events = (await readFile(join(state, "events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => {
        const { time, ...event } = JSON.parse(line);
        deepStrictEqual(new Date(time).toISOString(), time);
        return event;
      });
    const calls = (await readFile(join(dir, "calls"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const folders = new Map<string, string>();
    return JSON.parse(
      JSON.stringify({ replies, calls, events, saved })
        .replaceAll(dir, "$DIR")
        .replace(/generated\/art-[a-zA-Z0-9]{6}\//g, (s) => {
          if (!folders.has(s)) folders.set(s, `generated/art-${folders.size}/`);
          return folders.get(s)!;
        }),
    );
  } finally {
    await app.close();
  }
}
const reference = await exercise(0);
const actual = await exercise(1);
deepStrictEqual(actual, reference);
console.log(
  `server-art: two casts, nonblocking pick, ${actual.calls.length} ffmpeg invocations, ${actual.events.length} log entries and ${Object.keys(actual.saved).length} filed pictures passed`,
);
