// Exercise native dependencies, not the fixture adapter. Both servers use the
// real generation client against one loopback fake. No production key or URL.
import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { episode, show, segment, startServer } from "../../test/server/helpers.ts";
import { derive, parseDecisions, DecisionError } from "../../src/core/index.ts";
import { openStore } from "../../src/server/store.ts";
import { openCredits } from "../../src/server/credits.ts";
import { openGeneration } from "../../src/server/generation.ts";
import { makeComfyClient } from "../../src/generate/comfy.ts";
import { loadCatalogue } from "../../src/generate/catalogue.ts";
import { probeVideo } from "../../src/server/probe.ts";

const tmp = await mkdtemp(resolve("../node_modules/.blood-deps-"));
process.env.TMPDIR = tmp;
const roots = ["first", "other"].map((s) => join(tmp, s));
const lines = async (dir: string) =>
  (await readFile(join(dir, "events.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
const defaults = [show(0, 100), segment("slot", 50, "Machine")];
for (const dir of roots) {
  await mkdir(join(dir, "generated"), { recursive: true });
  await writeFile(join(dir, "generated", "one.png"), "test picture");
  await writeFile(join(dir, "ledger.jsonl"), '{"op":"reserve","id":"1:earlier","credits":2.22}\n');
}
const clip = join(tmp, "clip.mp4"),
  bin = join(tmp, "bin");
await mkdir(bin);
await symlink(
  execFileSync("which", ["ffprobe"], { encoding: "utf8", timeout: 2000 }).trim(),
  join(bin, "ffprobe"),
);
execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=30:d=1",
    "-c:v",
    "libx264",
    clip,
  ],
  { timeout: 10000 },
);
const bytes = await readFile(clip);
const saveNode = loadCatalogue().models.find((m) => m.seconds.includes(8))!.saveNode;
const time = Date.UTC(2026, 11, 16);
let clock = time;
let paid = false,
  phase = 0,
  submissions = 0,
  uploads = 0;
let gate: PromiseWithResolvers<void> | undefined;
const fake = createServer({ requestTimeout: 8000 }, async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  if (req.url === "/clip.mp4") {
    deepStrictEqual(req.headers["x-api-key"], undefined);
    return res.end(bytes);
  }
  deepStrictEqual(req.headers["x-api-key"], "fixture-account");
  const url = req.url!;
  const events = await lines(roots[phase]!);
  res.setHeader("content-type", "application/json");
  if (url === "/api/billing/balance")
    return res.end('{"effective_balance_cents":1500,"currency":"usd"}');
  if (url === "/api/upload/image") {
    uploads++;
    ok(events.some((e) => e.type === "credits-reserved"));
    return res.end('{"name":"one.png"}');
  }
  if (url === "/api/prompt") {
    submissions++;
    ok(events.some((e) => e.type.endsWith("-submitting")));
    if (paid) return res.end('{"prompt_id":"paid"}');
    if (gate) await Promise.race([gate.promise, delay(12000, undefined, { ref: false })]);
    res.statusCode = 400;
    return res.end("safety policy");
  }
  if (url === "/api/job/paid/status") {
    ok(events.some((e) => e.type === "video-submitted" && e.comfyJob === "paid"));
    return res.end('{"status":"completed"}');
  }
  if (url === "/api/jobs/paid")
    return res.end(
      JSON.stringify({ outputs: { [saveNode]: { videos: [{ filename: "clip.mp4" }] } } }),
    );
  if (url.startsWith("/api/view?")) {
    res.writeHead(302, { Location: `${base}/clip.mp4` });
    return res.end();
  }
  throw Error(`unexpected fake request: ${url}`);
});
fake.listen(0, "127.0.0.1");
await once(fake, "listening");
const address = fake.address();
ok(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}`;
const client = makeComfyClient("fixture-account", async (url, init) => {
  const parsed = new URL(String(url));
  return fetch(base + parsed.pathname + parsed.search, { ...init, redirect: "manual" });
});
const store = await openStore({
  dir: roots[0]!,
  defaults,
  now: () => new Date((clock += 1000)),
  log: () => {},
  secret: async () => null,
});
// The first two fit, but the third cannot. Rollback must be durable and
// happen before the upload, not at the end of the job.
const ceilingUsd = 5;
const ledger = await openCredits(store, join(roots[0]!, "ledger.jsonl"), ceilingUsd);
const generate = openGeneration({ ledger, client, sleep: async () => {} });
function folders(dir: string) {
  return Object.fromEntries(
    ["ui", "core", "config", "cache", "final", "generated", "assets", "library"].map((k) => [
      k,
      join(dir, k),
    ]),
  ) as import("../../src/server/app.ts").AppDeps["dirs"];
}
const judge = await startServer({
  stateDir: roots[0],
  overrides: {
    store,
    generate,
    derive,
    parseDecisions,
    DecisionError,
    probe: probeVideo,
    dirs: folders(roots[0]!),
    defaultDecisions: () => defaults,
  },
});
const dir = roots[1]!;
const dirs = folders(dir);
const child = spawn(resolve("out/yarpod"), ["--serve"], {
  env: { HOME: tmp, TMPDIR: tmp, PATH: bin },
  killSignal: "SIGKILL",
  timeout: 45000,
});
const closed = once(child, "close");
child.stderr.pipe(process.stderr);
child.stdin.end(
  JSON.stringify({
    episode,
    defaults,
    dir,
    dirs,
    clock: time,
    ceilingUsd,
    now: new Date(Date.UTC(2026, 11, 16, 12)),
    testProvider: address.port,
  }),
);
try {
  const [first] = await once(child.stdout, "data", { signal: AbortSignal.timeout(6000) });
  const native = String(first).trim();
  ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(native));
  const urls = [judge.url, native];
  async function ask(i: number, path: string, body?: unknown) {
    phase = i;
    const response = await fetch(urls[i] + path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body).replaceAll("$DIR", roots[i]!) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const value = await response.text();
    deepStrictEqual(response.status, 200, `${path}: ${value}`);
    return JSON.parse(value.replaceAll(roots[i]!, "$DIR"));
  }
  async function paired(path: string) {
    const a = await ask(0, path);
    deepStrictEqual(await ask(1, path), a);
    return a;
  }
  const models = await paired("/api/models");
  await paired("/api/balance");
  deepStrictEqual((await paired("/api/ledger")).reservedCredits, 2.22);
  const ids = models
    .filter((m: { credits8: number | null }) => m.credits8 !== null)
    .map((m: { id: string }) => m.id);
  const req = { seconds: 8, prompt: "move", still: "$DIR/generated/one.png" };
  // Five small jobs fit. A sixth, bigger job only fits after one is
  // refused. It must wait for a place before making a reservation.
  async function queue(i: number) {
    gate = Promise.withResolvers<void>();
    const before = submissions;
    const jobs: string[] = [];
    const state = async () =>
      (await ask(i, "/api/jobs")).filter((j: { job: string }) => jobs.includes(j.job));
    const end = Date.now() + 10000;
    try {
      for (let n = 0; n < 6; n++) {
        const model = n === 5 ? "wan-3-0-prime" : "minimax-h3-open";
        const { job } = await ask(i, "/api/slots/slot/video", { ...req, model });
        jobs.push(job);
        while (submissions - before < Math.min(n + 1, 5)) {
          ok(Date.now() < end, `only ${submissions - before} simultaneous submissions`);
          await delay(10);
        }
      }
      const current = await state();
      deepStrictEqual(
        current.map((j: { state: string }) => j.state),
        Array(6).fill("running"),
      );
      deepStrictEqual((await ask(i, "/api/ledger")).reservedCredits, 800.22);
      deepStrictEqual(submissions - before, 5);
    } finally {
      gate.resolve();
      gate = undefined;
    }
    while (true) {
      const finished = await state();
      if (finished.every((j: { state: string }) => j.state === "done")) {
        deepStrictEqual(submissions - before, 6);
        deepStrictEqual((await ask(i, "/api/ledger")).reservedCredits, 2.22);
        return finished;
      }
      ok(Date.now() < end, JSON.stringify(finished));
      await delay(10);
    }
  }
  for (const kind of ["ceiling", "video", "bakeoff", "paid", "single-ceiling"]) {
    paid = kind === "paid";
    const refused = kind === "ceiling" || kind === "single-ceiling";
    if (kind === "video") {
      const reference = await queue(0);
      deepStrictEqual(await queue(1), reference);
    }
    const results = [];
    for (const i of [0, 1]) {
      const { job } =
        kind === "bakeoff" || kind === "ceiling"
          ? await ask(i, "/api/bakeoff", {
              ...req,
              slot: "slot",
              models: ids.slice(0, kind === "ceiling" ? 3 : 2),
            })
          : await ask(i, "/api/slots/slot/video", { ...req, model: ids[0] });
      const end = Date.now() + 10000;
      while (true) {
        const found = (await ask(i, "/api/jobs")).find((w: { job: string }) => w.job === job);
        if (found?.state === (refused ? "failed" : "done")) {
          if (refused) {
            ok(found.message.includes("Nothing was sent."));
            deepStrictEqual([uploads, submissions], kind === "ceiling" ? [0, 0] : [18, 20]);
          }
          results.push(found);
          break;
        }
        ok(Date.now() < end && found?.state === "running", JSON.stringify(found));
        await delay(30);
      }
    }
    deepStrictEqual(results[1], results[0]);
    const standing = await paired("/api/ledger");
    if (paid || kind === "single-ceiling") ok(standing.reservedCredits > 2.22);
    else deepStrictEqual(standing.reservedCredits, 2.22);
  }
  deepStrictEqual([uploads, submissions], [18, 20]);
  const state = await paired("/api/state");
  const placed = state.decisions.find((d: { id: string }) => d.id === "slot").slot.video;
  deepStrictEqual(placed.frames, 24);
  for (const root of roots) {
    deepStrictEqual(await readFile(placed.path.replace("$DIR", root)), bytes);
  }
  await paired("/api/videos");
  const entries = await Promise.all(
    roots.map(async (root) =>
      (await lines(root))
        .filter((e) => e.type.startsWith("credits-"))
        .map(({ time, ...entry }) => entry),
    ),
  );
  // The models finish concurrently, so releases need not be adjacent.
  const sorted = entries.map((list) => list.map((e) => JSON.stringify(e)).sort());
  deepStrictEqual(sorted[1], sorted[0]);
  console.log(
    "server-native: catalogue, legacy credits, balance, reservation rollback, five-way queue, 18 uploads, 20 submissions, durable ledger barriers, download, ffprobe and filing passed",
  );
} finally {
  child.kill("SIGTERM");
  await closed;
  await judge.close();
  fake.closeAllConnections();
  fake.close();
}
