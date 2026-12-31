// Both clients speak real HTTP, exclusively to this loopback server. Compare
// their requests as well as replies, billing, watch events and downloaded bytes.
import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, mkdir, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { makeComfyClient, keyFromDotenv } from "../../src/generate/comfy.ts";
import { collectVideo, generateVideo } from "../../src/generate/video.ts";
import { startBakeoff } from "../../src/generate/bakeoff.ts";
import { Jobs } from "../../src/generate/jobs.ts";
import { Ledger } from "../../src/generate/ledger.ts";
import { loadCatalogue } from "../../src/generate/catalogue.ts";
import { compare, report, random } from "./run.ts";
const pick = random(5923);
const dir = await mkdtemp(resolve("out/comfy-"));
const still = join(dir, "a picture.PNG");
await writeFile(still, Buffer.from([1, 2, 255, 0, 4]));
const key = "not-a-real+secret123";
for (const text of [
  "",
  "# nothing",
  'export COMFY_CLOUD_API_KEY = "quoted"',
  "COMFY_CLOUD_API_KEY=\n COMFY_CLOUD_API_KEY=two",
  "  COMFY_CLOUD_API_KEY='ab+'\n",
  "X=1\r\nexport   COMFY_CLOUD_API_KEY=abc==\r\n",
])
  compare({ op: "generateDotenv", text }, () => keyFromDotenv(text));
const catalogue = loadCatalogue();
const model = catalogue.models[0]!;
const job = "key /😄 ?!$";
const file = { filename: "my file~ #.MP4", subfolder: "o/u&t", type: "output" };
type Reply = [number, unknown, string?];
let replies: Reply[] = [];
let requests: unknown[] = [];
const server = createServer({ requestTimeout: 5000 }, async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  let body: unknown = bytes.toString();
  const type = req.headers["content-type"] ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await new Response(bytes, { headers: { "content-type": type } }).formData();
    const image = form.get("image");
    ok(image instanceof File);
    body = [
      image.name,
      image.type,
      Buffer.from(await image.arrayBuffer()),
      form.get("type"),
      form.get("overwrite"),
    ];
  } else if (type.startsWith("application/json")) body = JSON.parse(bytes.toString());
  requests.push([req.method, req.url, req.headers["x-api-key"], body]);
  const [status, data, location] = replies.shift() ?? [500, "unexpected request"];
  if (location !== undefined) {
    deepStrictEqual(new URL(location, origin).origin, origin);
    res.setHeader("location", location);
  } else if (status === 302) res.setHeader("location", `${origin}/signed`);
  res.writeHead(status);
  res.end(Buffer.isBuffer(data) || typeof data === "string" ? data : JSON.stringify(data));
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
ok(address && typeof address !== "string");
const port = address.port;
const origin = `http://127.0.0.1:${port}`;
const client = makeComfyClient(key, (input, opts) => {
  const url = String(input).replace(/^https:\/\/cloud\.comfy\.org\//, `${origin}/`);
  ok(url.startsWith(origin + "/"));
  return fetch(url, opts);
});
function native(input: object) {
  return new Promise<unknown>((done, reject) => {
    const p = spawn(resolve("out/yarpod"), [], {
      timeout: 8000,
      killSignal: "SIGKILL",
      env: { PATH: "/dev/null" },
    });
    let out = "",
      err = "";
    p.stdout.on("data", (x) => (out += x));
    p.stderr.on("data", (x) => (err += x));
    p.on("error", reject);
    p.on("close", (code) => {
      try {
        deepStrictEqual(code, 0, err);
        done(JSON.parse(out));
      } catch (e) {
        reject(e);
      }
    });
    p.stdin.end(JSON.stringify(input));
  });
}
let n = 0;
async function check(
  method: string,
  script: Reply[],
  params: Record<string, unknown> = {},
  stop = "",
) {
  n++;
  const dirs = [join(dir, `${n}-a`), join(dir, `${n}-b`)];
  for (const d of dirs) {
    await mkdir(d);
    if (stop === "taken") await writeFile(join(d, "clip"), "already here");
  }
  const now = Date.parse("2026-12-24T00:00:00Z");
  const input = {
    modelId: model.id,
    still,
    motionPrompt: "   the waves roll  ",
    seconds: 8 as const,
    name: "ocean",
    ...params,
  };
  const old = dirs[0]!,
    fresh = dirs[1]!;
  const request = { ...input, outDir: old };
  const records: unknown[] = [];
  const notices: unknown[] = [];
  const waits: number[] = [];
  const ceiling = stop === "small" ? 800 : 6330;
  const ledger = new Ledger(ceiling, [], (x) => records.push(x));
  let clock = now;
  const deps = {
    catalogue,
    client,
    ledger,
    now: () => clock,
    seed: () => 47,
    sleep: async (ms: number) => {
      waits.push(ms);
      clock += ms;
    },
  };
  const run = async () => {
    switch (method) {
      case "balance":
        return client.balanceCents();
      case "submit":
        return client.submit({});
      case "status":
        return client.status(job);
      case "error":
        return client.errorOf(job);
      case "outputs":
        return client.outputsOf(job, model.saveNode);
      case "upload":
        return client.upload(request.still);
      case "download":
        await client.download(file, join(old, "clip"));
        return null;
      case "cancel":
        await client.cancel(job);
        return null;
      case "bakeoff": {
        const jobs = new Jobs();
        const modelIds = request.modelId.split(",").filter(Boolean);
        const started = await startBakeoff(jobs, { ...request, modelIds }, deps, {
          submitting: async (id) => {
            notices.push([id, "submitting"]);
          },
          submitted: async (model, id, cost) => {
            notices.push([model, id, cost]);
          },
          ended: async (id, end) => {
            notices.push([id, end.kind]);
          },
        });
        return Promise.all(started.map((j) => jobs.settled(j.id)));
      }
      case "video":
        return generateVideo(request, deps, {
          submitting: async () => {
            notices.push("submitting");
            if (stop === "submitting") throw Error("log full");
          },
          submitted: async (id, cost) => {
            notices.push([id, cost]);
            if (stop === "submitted") throw Error("log full");
          },
        });
      case "collect":
        return collectVideo({ ...request, comfyJob: job, credits: 3 }, deps);
      default:
        throw Error(method);
    }
  };
  replies = script.slice();
  requests = [];
  let result;
  try {
    result = { ok: await run() };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    result = { error: e.constructor.name, message: e.message };
  }
  const expected = { result, records, notices, waits };
  const calls = requests;
  requests = [];
  replies = script.slice();
  try {
    const actual = await native({
      op: "generateComfy",
      port,
      ceiling,
      key,
      method,
      job,
      file,
      request: { ...request, outDir: fresh },
      stop,
      now,
      save: model.saveNode,
    });
    deepStrictEqual(requests, calls);
    deepStrictEqual(actual, JSON.parse(JSON.stringify(expected).replaceAll(old, fresh)));
    ok(!JSON.stringify(actual).includes(key));
    deepStrictEqual(await readdir(old), await readdir(fresh));
    for (const f of await readdir(old))
      deepStrictEqual(await readFile(join(old, f)), await readFile(join(fresh, f)));
  } catch (e) {
    console.error(`fake Comfy case ${n}: ${method}`);
    throw e;
  }
}
const upload: Reply = [200, { name: "uploaded.png" }],
  submit: Reply = [200, { prompt_id: job }],
  complete: Reply = [200, { status: "completed" }],
  cancelled: Reply = [200, { status: "cancelled" }];
const outputs: Reply = [
  200,
  { outputs: { [model.saveNode]: { images: [file, { filename: "two" }, {}], other: 5 } } },
];
const download: Reply[] = [
  [302, ""],
  [200, Buffer.from([0, 2, 255, 5])],
];
try {
  await check("upload", [upload]);
  await check("upload", [[200, {}]]);
  await check("download", download);
  await check("download", [[200, "no redirect"]]);
  await check("download", [
    [302, ""],
    [403, "no"],
  ]);
  await check("outputs", [outputs]);
  await check("cancel", [[200, {}]]);
  await check("error", [[200, { execution_error: { exception_message: `no ${key}` } }]]);
  for (const status of [
    "completed",
    "success",
    "running",
    "failed",
    "lost",
    "cancelled",
    "non_retryable_error",
    "other",
    null,
  ])
    await check("status", [[200, { status }]]);
  for (const answer of [
    { effective_balance_cents: 2.4, currency: "usd" },
    { currency: "eur" },
    null,
  ])
    await check("balance", [[200, answer]]);
  for (let i = 0; i < 28; i++)
    await check("submit", [
      [
        [400, 402, 403, 405, 408, 409, 413, 429, 500, 200, 302][pick(11)]!,
        `hello ${JSON.stringify(key)} ${"x".repeat(pick(600))}`,
      ],
    ]);
  await check("submit", [[200, { message: key }]]);
  await check("submit", [submit]);
  await check("upload", [], { still: join(dir, "missing.webp") });
  await check("upload", [], { still: join(dir, "unsupported.gif") });
  await check("download", download, {}, "taken");
  const start = [upload, submit];
  await check("video", [...start, [200, { status: "running" }], complete, outputs, ...download]);
  await check("bakeoff", [...start, complete, outputs, ...download]);
  await check("bakeoff", [upload, [400, "blocked"]]);
  await check("bakeoff", [upload, [500, "ambiguous"]]);
  await check("bakeoff", [], { modelId: "" });
  await check("bakeoff", [], { modelId: `${model.id},${model.id}` });
  await check("bakeoff", [], {
    modelId: catalogue.models
      .filter((m) => m.seconds.includes(8))
      .map((m) => m.id)
      .join(","),
  });
  await check("bakeoff", [], { modelId: `${model.id},${catalogue.models[1]!.id}` }, "small");
  await check("bakeoff", [[400, "no upload"]], {
    modelId: `${model.id},${catalogue.models[1]!.id}`,
  });
  await check("collect", [complete, outputs, ...download]);
  await check("collect", [complete, [200, {}]]);
  for (const words of ["safety policy", "failed: lost GPU"])
    await check("video", [
      ...start,
      [200, { status: "failed" }],
      [200, { execution_error: { exception_message: words } }],
    ]);
  for (const status of [400, 408, 500]) await check("video", [upload, [status, "not allowed"]]);
  await check("video", [[400, "no upload"]]);
  await check("video", [upload], {}, "submitting");
  await check("video", [...start, [200, {}], cancelled], {}, "submitted");
  await check("video", [...start, [500, "failed"]], {}, "submitted");
  await check("video", [...start, ...Array<Reply>(5).fill([500, "fail"]), [200, {}], cancelled]);
  await check("video", [
    ...start,
    ...Array<Reply>(5).fill([500, "fail"]),
    [200, {}],
    complete,
    outputs,
    ...download,
  ]);
  const gpu = catalogue.models.find((m) => m.price.kind === "gpu_time")!;
  await check(
    "video",
    [...start, ...Array<Reply>(119).fill([200, { status: "running" }]), [200, {}], cancelled],
    { modelId: gpu.id },
  );
  for (const bad of [{ seconds: 5 }, { name: "../x" }, { motionPrompt: " " }])
    await check("video", [], bad);
  // A signed GET may have its own redirect chain. Every hop stays inside
  // the fixture, and unlike the first /api/view none may receive the key.
  for (const status of [301, 302, 303, 307, 308]) {
    await check("download", [
      [status, "", `${origin}/signed`],
      [status, "", "/object/old"],
      [307, "", "../clip?token=abc#ignored"],
      download[1]!,
    ]);
    ok(requests.slice(1).every((r) => Array.isArray(r) && r[2] === undefined));
  }
  await check("download", [download[0]!, [307, ""]]);
  await check("download", [download[0]!, ...Array<Reply>(20).fill([302, ""]), download[1]!]);
  await check("download", [download[0]!, ...Array<Reply>(21).fill([302, ""])]);
  await check("outputs", [[200, { outputs: { [model.saveNode]: [file, [file, null], false] } }]]);
  await check("outputs", [
    [
      200,
      {
        outputs: {
          [model.saveNode]: { videos: [{ filename: "a" }], audio: { filename: "b", type: 17 } },
        },
      },
    ],
  ]);
  await check("submit", [[200, '\ufeff{"prompt_id":"job-from-bom"}']]);
  await check("submit", [[400, "\ufeffinvalid graph"]]);
  await check("submit", [[200, '{"job":1.0,"message":"uncertain","cost":1e-4}']]);
  await check("status", [[200, { status: ["completed"], error_message: null }]]);
  await check("status", [[200, { status: { state: "done" } }]]);
  await check("status", [[200, { status: 1.5 }]]);
  report(`Comfy + ${n} loopback scripts, video, credit and watch traces`);
} finally {
  server.closeAllConnections();
  server.close();
}
