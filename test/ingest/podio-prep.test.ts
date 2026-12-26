// Goal: a folder that holds only what was downloaded is prepared in a folder of yarpod's own,
// under the names podio expects, once; nothing is written beside the recording.
// Method: real folders in scratch and a stand-in `podio` on PATH that writes the files the real
// one writes, in its order: the kept files, then the take under a hidden name, then the rename.
// The stand-in's transcript quotes the sound file it was paired with, so pairing shows in the words.
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HostId } from "../../src/core/types.ts";
import { listEpisode, readPodio, runPodioPrep } from "../../src/ingest/podio.ts";
import { scan } from "../../src/ingest/scan.ts";

const STAND_IN = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STAND_IN_LOG, JSON.stringify({ cwd: process.cwd(), args }) + "\\n");
const keepAt = args.indexOf("--keep-temp");
if (args[0] !== "prep" || keepAt < 2) {
  console.error("stand-in podio: expected prep FILE... --keep-temp DIR");
  process.exit(2);
}
if (process.env.STAND_IN_FAILS !== undefined) {
  console.error(process.env.STAND_IN_FAILS);
  process.exit(1);
}
if (process.env.STAND_IN_HANGS_AT !== undefined) {
  // As the real one does for two takes: a worker, sharing its output. Here both hang.
  const { spawn } = require("node:child_process");
  const hang = "setTimeout(() => {}, 20000)";
  const worker = spawn(process.execPath, ["-e", hang], { stdio: "inherit" });
  fs.writeFileSync(process.env.STAND_IN_HANGS_AT, String(worker.pid));
  setTimeout(() => {}, 20000);
  return;
}
for (const file of args.slice(1, keepAt)) {
  const name = path.basename(file, ".mp4");
  const camera = fs.readFileSync(file);
  const beside = fs.existsSync(name + ".wav");
  const sound = beside ? fs.readFileSync(name + ".wav", "utf8") : "heard from the camera";
  const kept = path.join(args[keepAt + 1], name);
  fs.mkdirSync(kept, { recursive: true });
  const words = [{ text: sound, start: 1, end: 1.5, confidence: 0.9 }];
  fs.writeFileSync(path.join(kept, name + "_transcript.json"), JSON.stringify({ version: 1, words }));
  fs.writeFileSync(path.join(kept, name + "_manifest.json"), JSON.stringify({ version: 1, spans: [] }));
  fs.writeFileSync(path.join(kept, "audio_analysis.toml"), "audio_delay_frames = 0\\n");
  fs.writeFileSync("." + name + "_prepped.mov", camera);
  if (process.env.STAND_IN_DIES_AT === name) process.kill(process.pid, "SIGKILL");
  if (process.env.STAND_IN_FORGETS === name) continue;
  fs.renameSync("." + name + "_prepped.mov", name + "_prepped.mov");
  console.error(name.padEnd(6) + " wrote " + name + "_prepped.mov");
}
`;

const ENV_NAMES = [
  "PATH",
  "XDG_CACHE_HOME",
  "STAND_IN_LOG",
  "STAND_IN_DIES_AT",
  "STAND_IN_FORGETS",
  "STAND_IN_FAILS",
  "STAND_IN_HANGS_AT",
] as const;
let saved: Record<string, string | undefined>;
let scratch: string;
let log: string;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
  scratch = await mkdtemp(join(tmpdir(), "yarpod-prep-"));
  const bin = join(scratch, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "podio"), STAND_IN, { mode: 0o755 });
  log = join(scratch, "podio.log");
  await writeFile(log, "");
  process.env.PATH = `${bin}:${saved.PATH ?? ""}`;
  process.env.XDG_CACHE_HOME = join(scratch, "cache");
  process.env.STAND_IN_LOG = log;
  delete process.env.STAND_IN_DIES_AT;
  delete process.env.STAND_IN_FORGETS;
  delete process.env.STAND_IN_HANGS_AT;
});

afterEach(async () => {
  for (const name of ENV_NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  await rm(scratch, { recursive: true, force: true });
});

/** A part folder as downloaded: each file holds its own description. */
async function recording(dir: string, ianCamera = "ian.mp4"): Promise<string> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "josh.mp4"), "the camera of josh");
  await writeFile(join(dir, "josh.wav"), "the sound of josh");
  await writeFile(join(dir, ianCamera), "the camera of ian");
  await writeFile(join(dir, "ian.wav"), "the sound of ian");
  return dir;
}

async function runs(): Promise<{ cwd: string; args: string[] }[]> {
  const text = await readFile(log, "utf8");
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as { cwd: string; args: string[] });
}

interface Seen {
  readonly parts: { part: string; hosts: readonly HostId[]; prepDir: string }[];
  readonly lines: string[];
}

async function prep(
  dir: string,
  deadlineMs = 20_000,
): Promise<Seen & { prepared: Awaited<ReturnType<typeof runPodioPrep>> }> {
  const seen: Seen = { parts: [], lines: [] };
  const prepared = await runPodioPrep(dir, {
    deadlineMs,
    onPart: (part, hosts, prepDir) => seen.parts.push({ part, hosts, prepDir }),
    onProgress: (line) => seen.lines.push(line),
  });
  return { ...seen, prepared };
}

/** The first word of each host's take in each part, as the episode would load them. */
async function firstWords(dir: string): Promise<Record<string, string | null>> {
  const words: Record<string, string | null> = {};
  for (const part of scan(await listEpisode(dir))) {
    for (const host of ["josh", "ian"] as const) {
      const take = part.takes[host];
      const at = (path: string | null): string | null => (path === null ? null : join(dir, path));
      const podio = await readPodio({
        transcript: at(take.transcript),
        manifest: at(take.manifest),
        analysis: at(take.analysis),
      });
      words[`${part.id}:${host}`] = take.prepped === null ? null : (podio.words[0]?.text ?? "");
    }
  }
  return words;
}

describe("runPodioPrep", () => {
  it("does not go on hearing a sound file that is no longer there", async () => {
    const dir = await recording(join(scratch, "ep31"));
    await prep(dir);
    await rm(join(dir, "josh.wav"));
    await rm(join(dir, "yarpod/prep/josh_prepped.mov"));
    await prep(dir);
    expect(await firstWords(dir)).toEqual({
      "pt1:josh": "heard from the camera",
      "pt1:ian": "the sound of ian",
    });
  });

  it("prepares a raw flat folder, which then loads with words", async () => {
    const dir = await recording(join(scratch, "ep40"));
    expect(await firstWords(dir)).toEqual({ "pt1:josh": null, "pt1:ian": null });

    const { parts, lines, prepared } = await prep(dir);
    const prepDir = join(dir, "yarpod", "prep");
    expect(parts).toEqual([{ part: "pt1", hosts: ["josh", "ian"], prepDir }]);
    expect(await runs()).toEqual([
      { cwd: prepDir, args: ["prep", "josh.mp4", "ian.mp4", "--keep-temp", "kept"] },
    ]);
    expect(lines).toContain("josh   wrote josh_prepped.mov");
    expect(prepared).toEqual([
      { part: "pt1", host: "josh", prepped: join(prepDir, "josh_prepped.mov"), fresh: true },
      { part: "pt1", host: "ian", prepped: join(prepDir, "ian_prepped.mov"), fresh: true },
    ]);
    expect(await firstWords(dir)).toEqual({
      "pt1:josh": "the sound of josh",
      "pt1:ian": "the sound of ian",
    });
    // Nothing beside the recording but yarpod's own folder.
    expect((await readdir(dir)).toSorted()).toEqual(
      ["ian.mp4", "ian.wav", "josh.mp4", "josh.wav", "yarpod"].toSorted(),
    );
  });

  it("prepares foz.mp4 beside ian.wav under the names podio expects, renaming nothing", async () => {
    const dir = await recording(join(scratch, "ep41"), "foz.mp4");
    await writeFile(join(dir, "audio.toml"), "[takes.ian]\n");
    await prep(dir);
    const prepDir = join(dir, "yarpod", "prep");
    expect(await readlink(join(prepDir, "ian.mp4"))).toBe(join(dir, "foz.mp4"));
    expect(await readlink(join(prepDir, "ian.wav"))).toBe(join(dir, "ian.wav"));
    expect(await readlink(join(prepDir, "josh.mp4"))).toBe(join(dir, "josh.mp4"));
    expect(await readlink(join(prepDir, "audio.toml"))).toBe(join(dir, "audio.toml"));
    expect((await runs())[0]!.args).toEqual(["prep", "josh.mp4", "ian.mp4", "--keep-temp", "kept"]);
    // The picture of foz.mp4 with the words of ian.wav.
    expect(await readFile(join(prepDir, "ian_prepped.mov"), "utf8")).toBe("the camera of ian");
    expect((await firstWords(dir))["pt1:ian"]).toBe("the sound of ian");
    expect((await readdir(dir)).toSorted()).toEqual(
      ["audio.toml", "foz.mp4", "ian.wav", "josh.mp4", "josh.wav", "yarpod"].toSorted(),
    );
    const [part] = scan(await listEpisode(dir));
    expect(part!.takes.ian.camera).toBe("foz.mp4");
  });

  it("prepares nothing the second time", async () => {
    const dir = await recording(join(scratch, "ep42"));
    await prep(dir);
    const again = await prep(dir);
    expect(again.parts).toEqual([]);
    expect(await runs()).toHaveLength(1);
    expect(again.prepared.map((take) => take.fresh)).toEqual([false, false]);
    expect(again.prepared.map((take) => take.prepped)).toEqual([
      join(dir, "yarpod/prep/josh_prepped.mov"),
      join(dir, "yarpod/prep/ian_prepped.mov"),
    ]);
  });

  it("prepares only the parts and takes that are not prepared by hand", async () => {
    const dir = join(scratch, "ep43");
    const pt1 = await recording(join(dir, "pt1"));
    await recording(join(dir, "pt2"), "foz.mp4");
    // pt1: Josh as a run of podio by hand leaves him.
    await writeFile(join(pt1, "josh_prepped.mov"), "by hand");
    await mkdir(join(pt1, "kept", "josh"), { recursive: true });
    await writeFile(
      join(pt1, "kept", "josh", "josh_transcript.json"),
      JSON.stringify({ version: 1, words: [{ text: "by hand", start: 0, end: 1, confidence: 1 }] }),
    );
    await writeFile(join(pt1, "kept", "josh", "audio_analysis.toml"), "audio_delay_frames = 2\n");

    const { parts, prepared } = await prep(dir);
    expect(parts.map(({ part, hosts }) => ({ part, hosts }))).toEqual([
      { part: "pt1", hosts: ["ian"] },
      { part: "pt2", hosts: ["josh", "ian"] },
    ]);
    expect(await runs()).toEqual([
      { cwd: join(pt1, "yarpod/prep"), args: ["prep", "ian.mp4", "--keep-temp", "kept"] },
      {
        cwd: join(dir, "pt2/yarpod/prep"),
        args: ["prep", "josh.mp4", "ian.mp4", "--keep-temp", "kept"],
      },
    ]);
    expect(prepared.map((take) => `${take.part}:${take.host}`)).toEqual([
      "pt1:ian",
      "pt2:josh",
      "pt2:ian",
    ]);
    expect(await firstWords(dir)).toEqual({
      "pt1:josh": "by hand",
      "pt1:ian": "the sound of ian",
      "pt2:josh": "the sound of josh",
      "pt2:ian": "the sound of ian",
    });
  });

  it("says where podio lives when it is missing and a part needs preparing", async () => {
    const dir = await recording(join(scratch, "ep44"));
    const withPodio = process.env.PATH;
    process.env.PATH = join(scratch, "no-such-bin");
    await expect(prep(dir)).rejects.toThrow(
      /pt1 of .*ep44 has takes that are not prepared, and podio is not on PATH.*\/home\/jshlyd\/tech\/podio.*just install/,
    );
    expect((await readdir(dir)).includes("yarpod")).toBe(false);

    // A prepared folder does not need podio.
    process.env.PATH = withPodio;
    await prep(dir);
    process.env.PATH = join(scratch, "no-such-bin");
    expect((await prep(dir)).prepared).toHaveLength(2);
  });

  it("runs an interrupted take again, and only that one", async () => {
    const dir = await recording(join(scratch, "ep45"));
    process.env.STAND_IN_DIES_AT = "ian";
    await expect(prep(dir)).rejects.toThrow(/podio was killed by SIGKILL/);
    const prepDir = join(dir, "yarpod", "prep");
    // What the killed run left: Josh whole, Ian's kept files and half a take under a hidden name.
    expect((await readdir(prepDir)).toSorted()).toEqual(
      [
        ".ian_prepped.mov",
        "ian.mp4",
        "ian.wav",
        "josh.mp4",
        "josh.wav",
        "josh_prepped.mov",
        "kept",
      ].toSorted(),
    );
    expect(await firstWords(dir)).toEqual({ "pt1:josh": "the sound of josh", "pt1:ian": null });

    delete process.env.STAND_IN_DIES_AT;
    const { parts, prepared } = await prep(dir);
    expect(parts).toEqual([{ part: "pt1", hosts: ["ian"], prepDir }]);
    expect((await runs())[1]!.args).toEqual(["prep", "ian.mp4", "--keep-temp", "kept"]);
    expect(prepared.map((take) => take.fresh)).toEqual([false, true]);
    expect((await firstWords(dir))["pt1:ian"]).toBe("the sound of ian");
  });

  it("stops podio and its workers at the deadline", async () => {
    const dir = await recording(join(scratch, "ep47"));
    const pidFile = join(scratch, "worker.pid");
    process.env.STAND_IN_HANGS_AT = pidFile;
    const started = performance.now();
    await expect(prep(dir, 1000)).rejects.toThrow(/podio passed its deadline of 1 s/);
    // The worker held podio's output open: the run ends only because it was stopped too.
    expect(performance.now() - started).toBeLessThan(4000);
    const worker = Number(await readFile(pidFile, "utf8"));
    expect(Number.isInteger(worker) && worker > 0).toBe(true);
    let running = true;
    for (let attempt = 0; attempt < 100 && running; attempt++) {
      try {
        process.kill(worker, 0);
        await new Promise((resolve) => setTimeout(resolve, 20));
      } catch (error) {
        expect((error as NodeJS.ErrnoException).code).toBe("ESRCH");
        running = false;
      }
    }
    expect(running).toBe(false);
  });

  it("stops when podio fails, with what it wrote", async () => {
    const dir = await recording(join(scratch, "ep46"));
    process.env.STAND_IN_FAILS = "no speech in ian.wav";
    await expect(prep(dir)).rejects.toThrow(/podio exited with 1: .*no speech in ian\.wav/s);
  });

  it("stops when podio ends well without the take it was asked for", async () => {
    const dir = await recording(join(scratch, "ep48"));
    process.env.STAND_IN_FORGETS = "ian";
    await expect(prep(dir)).rejects.toThrow(
      /pt1: podio ended well but left no prepared take for ian/,
    );
  });

  const isRoot = process.getuid?.() === 0;
  it.skipIf(isRoot)(
    `prepares outside an episode folder that cannot be written to${isRoot ? " SKIPPED, running as root" : ""}`,
    async () => {
      const dir = await recording(join(scratch, "ep47"));
      await chmod(dir, 0o555);
      try {
        const { parts, prepared } = await prep(dir);
        const prepDir = parts[0]!.prepDir;
        expect(prepDir.startsWith(join(scratch, "cache", "yarpod", "ep47-"))).toBe(true);
        expect(prepDir.endsWith(join("prep", "pt1"))).toBe(true);
        expect(dirname(prepared[0]!.prepped)).toBe(prepDir);
        expect((await readdir(dir)).includes("yarpod")).toBe(false);
        expect(await firstWords(dir)).toEqual({
          "pt1:josh": "the sound of josh",
          "pt1:ian": "the sound of ian",
        });
        expect((await prep(dir)).parts).toEqual([]);
      } finally {
        await chmod(dir, 0o755);
      }
    },
  );
});
