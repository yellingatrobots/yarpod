// Exercise the two public editors, not test servers. No writable input is
// shared, even between runs. Refuse an episode with work to resume.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  mkdtempDisposable,
  readFile,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  defaultDecisions,
  derive,
  parseDecisions,
  projectDecisions,
  readEvents,
} from "../../src/core/index.ts";
import {
  projectBakeoffs,
  projectStills,
  projectVideos,
  stillsEnded,
} from "../../src/core/generation.ts";
import { projectWork } from "../../src/core/work.ts";
import { renderFinal } from "../../src/render/index.ts";
import type { State } from "../../src/server/api.ts";
import { hashOf } from "../../src/server/save.ts";
import { cameraWindow, frames, range, samples } from "./media.ts";
import { commands, startEditor } from "./server-pair.ts";

const source = join(homedir(), "creative/yellingatrobots/ep29");
const stock = join(homedir(), "sbox/yellingatrobots");
const original = await readFile(join(source, "yarpod/events.jsonl"), "utf8");
const { events, unfinished } = readEvents(original);
strictEqual(unfinished, "");
ok(projectWork(events).every((w) => w.state !== "running"));
ok(projectStills(events).every(stillsEnded));
ok(projectVideos(events).every((w) => w.outcome !== null));
strictEqual(projectBakeoffs(events).length, 0);

async function copy(root: string) {
  const dir = join(root, "ep29"),
    library = join(root, "library"),
    bin = join(root, "bin");
  await mkdir(bin, { recursive: true });
  for (const name of ["ffmpeg", "ffprobe"]) {
    const path = execFileSync("which", [name], { encoding: "utf8", timeout: 2000 }).trim();
    await symlink(path, join(bin, name));
  }
  // Neither the recording's links to its raw takes nor any cached absolute
  // paths may point an editor back at the originals. Re-ingest cold and
  // rebuild decisions from the log alone. Copy files, never hard link.
  const links: string[] = [];
  async function filter(path: string) {
    const name = relative(source, path);
    if (
      [
        "yarpod/cache",
        "yarpod/episode.json",
        "yarpod/decisions.json",
        "yarpod/events.jsonl",
      ].includes(name)
    )
      return false;
    if (!(await lstat(path)).isSymbolicLink()) return true;
    ok(/^yarpod\/prep\/(ian|josh)\.(wav|mp4)$/.test(name), path);
    strictEqual(await realpath(path), join(source, basename(name)));
    links.push(name);
    return false;
  }
  const options = { recursive: true, mode: constants.COPYFILE_FICLONE, filter };
  await cp(source, dir, options);
  for (const link of links) await symlink(join(dir, basename(link)), join(dir, link));
  for (const name of [
    "opening_sequence.mp4",
    "hackers_opening_sequence.mp4",
    "closing_credits.mp4",
    "MX",
    "CHARACTER_REF",
    "ASSETS/episode29",
  ]) {
    await cp(join(stock, name), join(library, name), options);
  }
  const text = original.replaceAll(source, dir).replaceAll(stock, library);
  for (const name of ["base", "creative", "sbox"]) ok(!text.includes(join(homedir(), name) + "/"));
  await writeFile(join(dir, "yarpod/events.jsonl"), text, { flag: "wx" });
  const env = {
    HOME: root,
    TMPDIR: root,
    PATH: bin,
    YELLING_AT_ROBOTS_LIBRARY: library,
    XDG_CACHE_HOME: join(root, "cache"),
    XDG_CONFIG_HOME: join(root, "config"),
    XDG_STATE_HOME: join(root, "state"),
  };
  return { env, dir, text, library };
}

async function exercise(i: number) {
  await using scratch = await mkdtempDisposable(resolve("../node_modules/.ep29-"));
  const root = scratch.path;
  const label = i === 0 ? "TypeScript" : "Blood";
  console.log(`${label}: copying episode and library to ${root}`);
  const { env, dir, text, library } = await copy(root);
  const start = () => startEditor(i, dir, env, { startupMs: 120000 });
  const server = await start();
  const preview: Record<string, string> = {};
  let edited: State;
  try {
    const home = await fetch(server.url, { signal: AbortSignal.timeout(10000) });
    strictEqual(home.status, 200);
    ok((await home.text()).includes(i === 0 ? "/ui/app.ts" : "/blood/host.js"));
    const state: State = await server.api("state");
    const { episode } = JSON.parse(await readFile(join(dir, "yarpod/episode.json"), "utf8"));
    const replay = projectDecisions(readEvents(text).events, defaultDecisions(episode))!;
    const decisions = parseDecisions(replay.decisions, episode);
    strictEqual(state.revision, replay.revision);
    deepStrictEqual(state.decisions, decisions);
    deepStrictEqual(state.timeline, derive(episode, decisions));
    console.log(
      `${label}: opened and replayed ${events.length} events, revision ${state.revision}`,
    );
    const decision = {
      kind: "mute",
      id: "judge-ep29",
      host: "josh",
      origin: "user",
      reason: "Check preview and render",
      range: { start: 15700, end: 15724 },
    };
    edited = await server.api("decisions", {
      revision: state.revision,
      ops: [{ op: "put", decision }],
    });
    strictEqual(edited.revision, state.revision + 1);
    const timeline = cameraWindow(edited.timeline);
    strictEqual(timeline.shots.length, 4);
    ok(timeline.sounds.some((sound) => sound.silent?.some((span) => span.end - span.start === 24)));
    for (const route of [`frame?out=${range.start + 99}`, "chunk/video/253", "chunk/audio/253"]) {
      const res = await fetch(server.url + "api/" + route, { signal: AbortSignal.timeout(60000) });
      const bytes = Buffer.from(await res.arrayBuffer());
      strictEqual(res.status, 200, bytes.toString("utf8", 0, 160));
      ok(bytes.length > 1000);
      preview[route] = createHash("sha256").update(bytes).digest("hex");
    }
    console.log(`${label}: edited revision ${edited.revision}, previewed frame, picture and sound`);
  } finally {
    await server.close();
  }

  const { episode } = JSON.parse(await readFile(join(dir, "yarpod/episode.json"), "utf8"));
  const timeline = cameraWindow(edited.timeline),
    outPath = join(root, "ten.mov");
  const progress: number[] = [];
  if (i === 0) await renderFinal(episode, timeline, outPath, (f) => progress.push(f));
  else {
    const reply = JSON.parse(
      execFileSync(commands[1]![0]!, [], {
        env,
        timeout: 240000,
        encoding: "utf8",
        input: JSON.stringify({ op: "renderFinal", episode, timeline, outPath }),
      }),
    );
    ok(reply.ok, JSON.stringify(reply));
    progress.push(...reply.ok.progress);
  }
  const pictures = frames(outPath),
    pcm = samples(outPath);
  console.log(`${label}: rendered ${pictures.length} frames and ${pcm.length / 8} stereo samples`);
  const again = await start();
  try {
    deepStrictEqual(await again.api("state"), edited);
    // Undo before Save so the existing whole-show master is current again.
    const undo = await again.api("undo", { revision: edited.revision });
    strictEqual(undo.state.revision, edited.revision + 1);
    const { job } = await again.api("save", {});
    const end = Date.now() + 90000;
    let saved;
    while (!saved) {
      const result = (await again.api("jobs")).find((j: { job: string }) => j.job === job);
      ok(result && result.state !== "failed", result?.message);
      if (result.state === "done") saved = result.result;
      else {
        ok(Date.now() < end, "Save timed out");
        await delay(200);
      }
    }
    strictEqual(saved.revision, undo.state.revision);
    for (const file of saved.files) {
      ok((await realpath(file.file)).startsWith(library + "/"));
      strictEqual(await hashOf(file.file), file.sha256);
    }
    ok(saved.files.some((f: { kind: string }) => f.kind === "final"));
    const log = await readFile(join(dir, "yarpod/events.jsonl"), "utf8");
    ok(log.startsWith(text));
    const appended = readEvents(log.slice(text.length)).events.map(
      ({ fields: { time, ...fields } }) => fields,
    );
    const projection = JSON.parse(await readFile(join(dir, "yarpod/decisions.json"), "utf8"));
    deepStrictEqual(projection.decisions, undo.state.decisions);
    const record = JSON.stringify({ edited, undo, preview, progress, saved, appended, projection })
      .replaceAll(root, "$ROOT")
      .replaceAll(job, "$SAVE");
    console.log(
      `${label}: reopened, undid edit and verified ${saved.files.length} saved files, revision ${saved.revision}`,
    );
    return { record: JSON.parse(record), pictures, pcm };
  } finally {
    await again.close();
  }
}
const old = await exercise(0);
const port = await exercise(1);
deepStrictEqual(port.record, old.record);
deepStrictEqual(port.pictures, old.pictures);
ok(port.pcm.equals(old.pcm), "different decoded PCM");
strictEqual(await readFile(join(source, "yarpod/events.jsonl"), "utf8"), original);
console.log(
  "episode: ep29 open, replay, edit, preview, ten-second render, reopen, undo and Save matched",
);
