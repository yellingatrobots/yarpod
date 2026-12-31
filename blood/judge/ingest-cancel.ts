// Force opposite completion orders. In both runs the first input wins, the
// third probe is reaped, and no new decoder gets the released worker slot.
import { equal, ok, throws } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

for (const first of ["opening_sequence.mp4", "hackers_opening_sequence.mp4"]) {
  const root = mkdtempSync(join(tmpdir(), "cancel-"));
  const dir = join(root, "ep72");
  const started = join(root, "started");
  mkdirSync(started);
  for (const name of [
    "opening_sequence.mp4",
    "hackers_opening_sequence.mp4",
    "closing_credits.mp4",
    "MX/31 70S COP SHOW/POOR BUT HONEST s.AIF",
    "ep72/josh.mp4",
    "ep72/foz.mp4",
  ]) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, name);
  }
  writeFileSync(
    join(root, "ffprobe"),
    `#!${process.execPath}
const fs = process.getBuiltinModule('fs');
const name = process.getBuiltinModule('path').basename(process.argv.at(-1));
const folder = process.env.STARTED;
fs.writeFileSync(folder + '/' + name, String(process.pid));
const deadline = Date.now() + 5000;
while (fs.readdirSync(folder).length < 3) {
  if (Date.now() > deadline) throw Error('three probes did not overlap');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
const delay = name === 'closing_credits.mp4' ? 20000 : name === process.env.FIRST ? 0 : 250;
setTimeout(() => { console.error(name); process.exitCode = 1; }, delay);
`,
    { mode: 0o755 },
  );
  const child = spawnSync("out/yarpod", ["ingest", dir], {
    env: {
      ...process.env,
      PATH: root,
      STARTED: started,
      FIRST: first,
      YELLING_AT_ROBOTS_LIBRARY: root,
      BLOOD_THREADS: "3",
    },
    timeout: 10000,
    encoding: "utf8",
  });
  if (child.error) throw child.error;
  equal(child.status, 1);
  equal(child.stderr.trim(), "ffprobe exited with 1: opening_sequence.mp4");
  equal(readdirSync(started).length, 3);
  const pid = Number(readFileSync(join(started, "closing_credits.mp4"), "utf8"));
  ok(pid > 0);
  throws(() => process.kill(pid, 0), { code: "ESRCH" });
}
console.log("ingest-cancel: 3 workers, both failure orders, same error, third probe reaped");
