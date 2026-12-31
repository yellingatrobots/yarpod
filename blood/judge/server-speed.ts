// Real CLIs, empty caches and a fresh copy for each run. Include the first
// complete HTML reply, the SSE notification (not the command reply), and
// all bytes of an uncached render, including its trip over HTTP.
import { deepStrictEqual, ok } from "node:assert/strict";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { segment } from "../../test/server/helpers.ts";
import { pair, startEditor } from "./server-pair.ts";

const { tmp, dirs, env } = await pair({ fullStock: true });
let video: Buffer | undefined;
async function sample(i: number, run: number) {
  const dir = join(tmp, `run-${run}-${i}`, "ep72");
  await cp(dirs[i]!, dir, { recursive: true });
  const start = performance.now();
  const app = await startEditor(i, dir, { ...env, XDG_CACHE_HOME: join(dir, "cache") });
  try {
    const page = await fetch(app.url, { signal: AbortSignal.timeout(5000) });
    const html = await page.text();
    const open = performance.now() - start;
    ok(page.ok && html.includes('id="monitor"'));
    const sse = await fetch(app.url + "api/events", { signal: AbortSignal.timeout(10000) });
    const events = sse.body!.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    async function state(revision: number) {
      while (!pending.includes("\n\n")) {
        const part = await events.read();
        ok(!part.done);
        pending += part.value.replaceAll("\r", "");
      }
      const at = pending.indexOf("\n\n");
      deepStrictEqual(JSON.parse(pending.slice(0, at).replace(/^data: */, "")), {
        type: "state",
        revision,
      });
      pending = pending.slice(at + 2);
    }
    await state(0);
    const command = {
      revision: 0,
      ops: [{ op: "put", decision: segment("robot", 55, "Benchmark") }],
    };
    const sent = performance.now();
    const response = app.api("decisions", command);
    await state(1);
    const edit = performance.now() - sent;
    await response;
    const requested = performance.now();
    const chunk = await fetch(app.url + "api/chunk/video/0", {
      signal: AbortSignal.timeout(15000),
    });
    const bytes = Buffer.from(await chunk.arrayBuffer());
    const preview = performance.now() - requested;
    ok(chunk.ok && bytes.length > 1000);
    video ??= bytes;
    ok(bytes.equals(video), "different video");
    await events.cancel();
    return [open, edit, preview];
  } finally {
    await app.close();
  }
}
const times: number[][][] = [[], []];
const print = (n: number) => n.toFixed(3);
console.log("ms: start through HTML | edit through SSE | cold video/0");
for (let run = 1; run <= 5; run++) {
  for (const i of [0, 1]) {
    const result = await sample(i, run);
    times[i]!.push(result);
    console.log(run, i ? "Blood" : "Node ", ...result.map(print));
  }
}
const medians = times.map((rows) =>
  [0, 1, 2].map((k) => rows.map((r) => r[k]!).sort((a, b) => a - b)[2]!),
);
console.log("Node median", ...medians[0]!.map(print));
console.log("Blood median", ...medians[1]!.map(print));
for (const k of [0, 1, 2])
  ok(medians[1]![k]! <= medians[0]![k]!, `slower median: ${["start", "edit", "preview"][k]}`);
console.log(
  "server-speed: 5 alternating pairs, identical preview bytes, all three medians no slower",
);
