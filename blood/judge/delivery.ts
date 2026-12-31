// The public editors own the whole run, including both podio commands. Only
// speech recognition is a fixture: neither side needs a model or an account.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { defaultCutAudio, emptyNotes } from "../../src/core/defaults.ts";
import { SAMPLES_PER_FRAME } from "../../src/core/time.ts";
import { HOSTS } from "../../src/core/types.ts";
import { parseCachedEpisode } from "../../src/ingest/episode.ts";
import type { JobEvent, State } from "../../src/server/api.ts";
import { hashOf, type SaveResult } from "../../src/server/save.ts";

function build(flake: string) {
  return execFileSync(
    "nix",
    ["build", "--no-link", "--no-write-lock-file", "--print-out-paths", flake],
    {
      env: { HOME: tmpdir(), TMPDIR: tmpdir(), PATH: process.env.PATH },
      timeout: 600000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  ).trim();
}
// The runner links out/ back to this checkout. Select the installed wrapper
// before server-pair reads YARPOD_BIN, never a possibly stale out/yarpod.
const repo = resolve(await realpath("out"), "../..");
process.env.YARPOD_BIN = join(build(repo), "bin/yarpod");
const { pair, startEditor } = await import("./server-pair.ts");
const podio = [
  build("git+file:///home/jshlyd/tech/podio?ref=main&rev=a16e909cde4798e973f914cb7ee6bb069100a78c"),
  build(
    "git+file:///home/jshlyd/tech/podio?ref=main&rev=f1aaf07dbe0d8eabadcdb90f0a38c91c8ddb36d4",
  ),
];

const { bin, dirs, env, ff } = await pair({ fullStock: true });
// Replace the short cameras, add separate microphones, and copy once before
// either editor has opened. Josh's rig delays sound by four frames. Let him
// run one second longer so the delayed last PCM packet cannot trim Ian's 120s.
const recording = dirs[0]!;
for (const [i, name] of ["josh", "foz"].entries()) {
  const seconds = 121 - i;
  ff(
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=s=160x90:r=24:d=${seconds}${i ? ",hflip" : ""}`,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    join(recording, `${name}.mp4`),
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    `anoisesrc=c=pink:r=48000:d=${seconds}:s=${71 + i}`,
    "-af",
    `volume='if(lt(mod(t+${6 * i},12),7),0.5,0.04)':eval=frame`,
    join(recording, `${name}.wav`),
  );
}
await writeFile(join(recording, "audio.toml"), '[takes.ian]\nrig = "foz"\n');
await cp(recording, dirs[1]!, { recursive: true });

// Stand in at WhisperX's alignment boundary on both sides, not at podio's
// transcript or manifest. The old adapter asks WhisperX to decode; the new
// one supplies the same mono 16 kHz samples itself. Distinguish the takes by
// length and give the stem letter times so it must not bleep the whole word.
await writeFile(join(bin, "torch.py"), "def set_num_threads(n):\n    assert n > 0\n");
await writeFile(
  join(bin, "whisperx.py"),
  `
import subprocess, sys

def load_audio(path):
    pcm = subprocess.check_output(['ffmpeg', '-nostdin', '-v', 'error', '-i', path,
        '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], timeout=30)
    return memoryview(pcm).cast('h')

def load_model(*args, **kwargs):
    return sys.modules[__name__]

def transcribe(audio, batch_size):
    offset, phrase = {121*16000: (1, ['Josh', 'said', 'shitbird']),
                      120*16000: (7, ['Ian', 'said', 'asshole!'])}[len(audio)]
    return {'segments': [(t, phrase) for t in range(offset, 120, 12)]}

def load_align_model(**kwargs):
    return None, None

def align(segments, model, meta, audio, device, return_char_alignments):
    assert return_char_alignments
    result = []
    for t, phrase in segments:
        words, chars = [], []
        for i, word in enumerate(phrase):
            at = t + i * 0.6
            words.append(dict(word=word, start=at, end=at+0.4, score=0.93))
            for k, c in enumerate(word):
                chars.append(dict(char=c, start=at+0.4*k/len(word), end=at+0.4*(k+1)/len(word)))
            chars.append(dict(char=' '))
        result.append(dict(words=words, chars=chars))
    return {'segments': result}
`,
);

async function prepared(dir: string) {
  const state = join(dir, "yarpod");
  const episode = parseCachedEpisode(
    JSON.parse(await readFile(join(state, "episode.json"), "utf8")).episode,
  );
  strictEqual(episode.frames, 120 * 24);
  const found = [];
  for (const host of HOSTS) {
    const path = join(state, "prep/kept", host, host);
    // Compare every field on each word and span, not the wall time of the run.
    const { words } = JSON.parse(await readFile(`${path}_transcript.json`, "utf8"));
    const { spans } = JSON.parse(await readFile(`${path}_manifest.json`, "utf8"));
    strictEqual(words.length, 30);
    strictEqual(spans.length, 10);
    const take = episode.parts[0]!.takes[host];
    strictEqual(take.media.path, join(state, "prep", `${host}_prepped.mov`));
    strictEqual(take.words.length, words.length);
    strictEqual(take.bleeps.length, spans.length);
    strictEqual(spans[0].end_inside_word, host === "josh");
    strictEqual(take.words[0]!.start, words[0].start + (host === "josh" ? 4 / 24 : 0));
    found.push({ host, words, spans, placed: take.words, bleeps: take.bleeps });
  }
  return found;
}

function inspect(file: string, ...args: string[]) {
  return execFileSync(
    join(bin, "ffmpeg"),
    ["-nostdin", "-v", "error", "-xerror", "-i", file, ...args],
    { env, encoding: "utf8", timeout: 180000, maxBuffer: 8 << 20 },
  );
}

// Hash every decoded frame and audio block with its timestamps. Float32 is
// exact for both 24-bit PCM and the AAC decoder's floating-point samples.
function decode(file: string, frames: number) {
  const lines = inspect(
    file,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-fps_mode",
    "passthrough",
    "-c:v",
    "rawvideo",
    "-c:a",
    "pcm_f32le",
    "-f",
    "framehash",
    "-hash",
    "sha256",
    "pipe:1",
  )
    .trim()
    .split("\n");
  ok(lines.includes("#sample_rate 1: 48000") && lines.includes("#channel_layout_name 1: stereo"));
  strictEqual(lines.filter((l) => l.startsWith("0,")).length, frames, file);
  const samples = lines
    .filter((l) => l.startsWith("1,"))
    .reduce((n, l) => n + Number(l.split(",")[4]) / 8, 0);
  strictEqual(samples, frames * SAMPLES_PER_FRAME, file);
  return lines;
}

// The editors consume master's stderr. After prep, tee it to a private file
// as well, passing the original argv to the installed podio on PATH.
async function observeMaster(root: string) {
  await writeFile(
    join(root, "podio"),
    `#!${process.execPath}
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const args = process.argv.slice(2);
process.env.PATH = process.env.PATH.split(':').filter(p => p !== process.env.HOME).join(':');
const child = spawnSync('podio', args, {stdio:['inherit','inherit','pipe'], timeout:180000});
if (child.error) throw child.error;
process.stderr.write(child.stderr);
const report = child.stderr.toString();
writeFileSync(process.env.HOME+'/master.json', JSON.stringify({args, report}), {flag:'wx'});
process.exitCode = child.status ?? 1;
`,
    { mode: 0o700 },
  );
}

// Independently meter the AAC delivered to the library. Only the input
// figures describe the saved file, not loudnorm's normalized output.
function loudness(file: string) {
  const raw = inspect(
    file,
    "-map",
    "0:a:0",
    "-af",
    "loudnorm=print_format=json:stats_file=-",
    "-f",
    "null",
    "-",
  );
  const { input_i, input_tp, input_lra, input_thresh } = JSON.parse(raw);
  const stats = { input_i, input_tp, input_lra, input_thresh };
  for (const value of Object.values(stats)) ok(Number.isFinite(Number(value)), raw);
  return stats;
}

async function deliver(i: number) {
  const label = i ? "Blood" : "Node/Python";
  const dir = dirs[i]!;
  const root = dirname(dir);
  const library = join(root, "library");
  await cp(env.YELLING_AT_ROBOTS_LIBRARY, library, { recursive: true });
  console.log(`${label}: prep with ${podio[i]}`);
  const app = await startEditor(
    i,
    dir,
    {
      HOME: root,
      TMPDIR: root,
      XDG_CACHE_HOME: join(root, "cache"),
      XDG_CONFIG_HOME: join(root, "config"),
      XDG_STATE_HOME: join(root, "state"),
      YELLING_AT_ROBOTS_LIBRARY: library,
      PATH: `${root}:${podio[i]}/bin:${bin}`,
      PYTHONPATH: bin,
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONHASHSEED: "71",
      HF_HUB_OFFLINE: "1",
      HF_HUB_DISABLE_TELEMETRY: "1",
      TZ: "UTC",
    },
    { prepare: true, startupMs: 300000 },
  );
  async function run(route: string, body: object) {
    const { job } = await app.api(route, body);
    const end = Date.now() + 240000;
    while (Date.now() < end) {
      const event = (await app.api("jobs")).find((j: JobEvent) => j.job === job);
      ok(event && event.state !== "failed", event?.message);
      if (event.state === "done") return event.result;
      await delay(200);
    }
    throw Error(`${label}: ${route} timed out`);
  }
  try {
    const page = await fetch(app.url, { signal: AbortSignal.timeout(10000) });
    strictEqual(page.status, 200);
    ok((await page.text()).includes(i ? "/blood/host.js" : "/ui/app.ts"));
    const state: State = await app.api("state");
    strictEqual(state.revision, 0);
    const found = await prepared(dir);
    const turns = await app.api("turns");
    const cut = {
      id: "join",
      kind: "cut",
      origin: "user",
      reason: "Remove a pause",
      certainty: "certain",
      range: { start: 54 * 24, end: 57 * 24 },
      cover: null,
      audio: defaultCutAudio(),
    };
    const notes = { ...emptyNotes(), summary: "Two microphones and a three-second cut." };
    const edited: State = await app.api("decisions", {
      revision: state.revision,
      ops: [cut, notes].map((decision) => ({ op: "put", decision })),
    });
    strictEqual(edited.revision, 1);
    const frames = edited.timeline.frames;
    strictEqual(frames, state.timeline.frames - 72);
    console.log(`${label}: render and master ${frames} frames`);
    await observeMaster(root);
    const { mov, mastered, final, revision } = await run("render", { master: true });
    strictEqual(revision, edited.revision);
    const { args, report } = JSON.parse(await readFile(join(root, "master.json"), "utf8"));
    deepStrictEqual(args, ["master", mov, "--out", mastered]);
    ok(/master export I .* ->  encoded I\s+-?[\d.]+ LUFS  TP\s+-?[\d.]+ dB/.test(report), report);
    console.log(`${label}: ${report.trim()}`);
    const saved: SaveResult & { revision: number } = await run("save", {});
    strictEqual(saved.revision, revision);
    deepStrictEqual(saved.archived, []);
    const files = [];
    for (const { kind, file, sha256, was } of saved.files) {
      strictEqual(was, "copied");
      strictEqual(await hashOf(file), sha256);
      files.push({ kind, path: relative(library, await realpath(file)), sha256 });
    }
    deepStrictEqual(files, [
      {
        kind: "notes",
        path: "ASSETS/episode72/show_notes.md",
        sha256: await hashOf(join(dir, "yarpod/show_notes.md")),
      },
      {
        kind: "final",
        path: "FINAL_CUTS/yelling_at_robots_s01_e72.mp4",
        sha256: await hashOf(mastered),
      },
    ]);
    strictEqual(await hashOf(final), files[1]!.sha256);
    const tree = (await readdir(library, { recursive: true })).sort();
    const stats = loudness(join(library, files[1]!.path));
    console.log(
      `${label}: ${files.length} saved files, ${stats.input_i} LUFS, ${stats.input_tp} dBTP`,
    );
    return {
      found,
      turns,
      episode: edited.episode,
      frames,
      mov,
      mastered,
      report,
      stats,
      tree,
      files,
    };
  } finally {
    await app.close();
  }
}

const old = await deliver(0);
const blood = await deliver(1);
deepStrictEqual(blood.found, old.found);
deepStrictEqual(blood.turns, old.turns);
deepStrictEqual(blood.episode, old.episode);
strictEqual(blood.frames, old.frames);
for (const name of ["mov", "mastered"] as const) {
  deepStrictEqual(decode(blood[name], blood.frames), decode(old[name], old.frames));
}
strictEqual(blood.report, old.report);
deepStrictEqual(blood.stats, old.stats);
deepStrictEqual(blood.tree, old.tree);
deepStrictEqual(blood.files, old.files);
console.log(
  `delivery: 60 words, 20 spans, export and master (${old.frames} frames, ${old.frames * SAMPLES_PER_FRAME} stereo samples each), loudness and Save matched`,
);
