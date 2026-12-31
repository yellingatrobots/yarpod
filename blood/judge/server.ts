import { deepStrictEqual, ok } from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  readdir,
  cp,
  symlink,
  utimes,
} from "node:fs/promises";
import { request } from "node:http";
import { join, resolve } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { random } from "./run.ts";
import { bloodHelper } from "./server-adapter.ts";
import {
  startServer,
  show,
  cut,
  segment,
  openEvents,
  type Harness,
} from "../../test/server/helpers.ts";
import { derive, parseDecisions, DecisionError } from "../../src/core/index.ts";
import type { GenerateDeps } from "../../src/server/generation.ts";

const scratch = await mkdtemp(resolve("../node_modules/.blood-http-"));
process.env.TMPDIR = scratch;
const root = new URL("../../", import.meta.url);
const code = bloodHelper(await readFile(new URL("test/server/helpers.ts", root), "utf8"))
  .replaceAll('from "../../', `from "${root.href}`)
  .replaceAll("from '../../", `from '${root.href}`);
const adapted: typeof import("../../test/server/helpers.ts") = await import(
  `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(code)).toString("base64")}`
);
const seed = random(4213);
const dirs = ["judge", "blood"].map((s) => join(scratch, s, "yarpod"));
await mkdir(dirs[0]!, { recursive: true });
await writeFile(join(dirs[0]!, "events.jsonl"), '{"type":"unknown"}\n{"type":"broken');
await writeFile(join(dirs[0]!, "one.mp4"), Buffer.from([0, 2, 4, 255, 1, 3]));
await cp(dirs[0]!, dirs[1]!, { recursive: true });
// A request gets a fresh six-character mkdtemp suffix. Use the actual stand-ins'
// received directories, not a wildcard over arbitrary path strings.
function stable(h: Harness, value: string) {
  for (const [kind, calls] of [
    ["stills", h.calls.stillSets],
    ["video", h.calls.videos],
    ["bakeoff", h.calls.bakeoffs],
  ] as const) {
    const used = new Set<string>();
    calls.forEach(({ outDir }, i) => {
      const dir = outDir.slice(h.stateDir.length + 1);
      ok(
        outDir === join(h.stateDir, dir) &&
          new RegExp(`^generated/${kind}-[a-zA-Z0-9]{6}$`).test(dir) &&
          !used.has(dir),
      );
      used.add(dir);
      value = value.replaceAll(dir, `generated/${kind}-#${i}`);
    });
  }
  const voice = recordings.get(h.stateDir);
  if (voice) value = value.replaceAll(voice, "generated/voice-over/a_robot-#0");
  return value.replaceAll(h.stateDir, "$DIR").replaceAll(h.root, "$ROOT");
}
async function snapshot(dir: string, harness?: Harness) {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const raw = path.slice(dir.length + 1);
    const name = harness ? stable(harness, raw) : raw;
    if (entry.isDirectory()) {
      files[name] = "directory";
      continue;
    }
    const bytes = await readFile(path);
    files[name] =
      harness && (name === "events.jsonl" || name === "decisions.json")
        ? stable(harness, bytes.toString())
        : bytes.toString("base64");
  }
  return files;
}
const headers = [
  "content-type",
  "cache-control",
  "allow",
  "content-range",
  "accept-ranges",
  "x-render-ms",
  "content-length",
];
function ask(
  h: Harness,
  path: string,
  method: string,
  body: unknown,
  extra: Record<string, string>,
) {
  return new Promise<{ status: number; body: unknown; headers: Record<string, unknown> }>(
    (done, fail) => {
      const payload =
        body === undefined
          ? ""
          : typeof body === "string"
            ? body
            : JSON.stringify(body).replaceAll("$DIR", h.stateDir);
      const req = request(
        {
          host: "127.0.0.1",
          port: h.port,
          method,
          path: path.replace("$DIR", encodeURIComponent(h.stateDir)),
          headers: {
            ...extra,
            ...(payload
              ? { "Content-Length": Buffer.byteLength(payload), "Content-Type": "application/json" }
              : {}),
          },
          signal: AbortSignal.timeout(6000),
        },
        async (resp) => {
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of resp) chunks.push(chunk);
            const bytes = Buffer.concat(chunks);
            const json = resp.headers["content-type"]?.includes("application/json");
            const data =
              json && bytes.length
                ? JSON.parse(stable(h, bytes.toString().replaceAll(h.stateDir, "$DIR")))
                : bytes.toString("base64");
            done({
              status: resp.statusCode!,
              headers: Object.fromEntries(headers.map((k) => [k, resp.headers[k]])),
              body: data,
            });
          } catch (e) {
            fail(e);
          }
        },
      );
      req.on("error", fail);
      req.end(payload);
    },
  );
}
let total = 0,
  pushed = 0;
const recordings = new Map<string, string>();
function microphone(state: string): import("../../src/server/voice.ts").Voice {
  return {
    devices: async () => [{ id: "1", name: "Test microphone" }],
    limitMs: 10000,
    record(path) {
      const dir = path.slice(state.length + 1, path.lastIndexOf("/"));
      ok(
        /^generated\/voice-over\/a_robot-[a-zA-Z0-9]{6}$/.test(dir) &&
          path === join(state, dir, "a_robot.wav"),
      );
      recordings.set(state, dir);
      const stopped = Promise.withResolvers<Error | null>();
      return {
        ended: stopped.promise,
        async stop() {
          await writeFile(path, "voice");
          stopped.resolve(null);
        },
      };
    },
    measure: async (path) => ({
      path,
      width: 0,
      height: 0,
      frames: 40,
      hasVideo: false,
      hasAudio: true,
    }),
    speech: async () => ({ start: 0.25, end: 0.95 }),
    finalize: async (raw) => {
      const file = raw.replace(".wav", "_final_1_prepped.wav");
      await writeFile(file, "levelled");
      return { file, bleeps: 2 };
    },
  };
}
async function round(native: boolean) {
  process.env.BLOOD_NATIVE_CORE = native ? "1" : "0";
  const overrides = native ? { derive, parseDecisions, DecisionError } : {};
  const common = { secret: "not-a-key", overrides: { ...overrides, voice: microphone(dirs[0]!) } };
  const first = await startServer({ ...common, stateDir: dirs[0] });
  const second = await adapted
    .startServer({
      ...common,
      overrides: { ...overrides, voice: microphone(dirs[1]!) },
      stateDir: dirs[1],
    })
    .catch(async (e: unknown) => {
      await first.close();
      throw e;
    });
  try {
    const streams = await Promise.all([openEvents(first), openEvents(second)]);
    async function event() {
      const [a, b] = await Promise.all(streams.map((s) => s.next()));
      deepStrictEqual(
        JSON.parse(stable(second, JSON.stringify(b))),
        JSON.parse(stable(first, JSON.stringify(a))),
      );
      pushed++;
      return a;
    }
    let revision = (await event()).revision;
    async function step(
      path: string,
      method = "GET",
      body?: unknown,
      extra: Record<string, string> = {},
    ) {
      const a = await ask(first, path, method, body, extra);
      const b = await ask(second, path, method, body, extra);
      try {
        // Node ignores Range. The port must advertise byte service on
        // media and return precisely the requested slice of Node's bytes.
        const expected = structuredClone(a);
        if (
          a.status === 200 &&
          /^\/api\/(?:file\?|frame\?|share\?|chunk\/|without\/[^/]+\/chunk\/)/.test(path)
        ) {
          expected.headers["accept-ranges"] = "bytes";
          if (extra.Range) {
            deepStrictEqual(a.headers["content-range"], undefined);
            const bytes = Buffer.from(String(a.body), "base64");
            deepStrictEqual(
              bytes,
              native ? Buffer.from("media") : Buffer.from([0, 2, 4, 255, 1, 3]),
            );
            const size = bytes.length;
            const ranges: Record<string, [number, number]> = {
              "bytes=1-3": [1, 4],
              "bytes=-2": [size - 2, size],
              "bytes=6-": [size, size],
            };
            const bounds = ranges[extra.Range];
            if (bounds) {
              const [start, end] = bounds;
              expected.status = start === end ? 416 : 206;
              expected.body = bytes.subarray(start, end).toString("base64");
              expected.headers["content-length"] = String(end - start);
              expected.headers["content-range"] =
                start === end ? `bytes */${size}` : `bytes ${start}-${end - 1}/${size}`;
            }
          }
        }
        deepStrictEqual(b, expected);
      } catch (e) {
        console.error(
          `HTTP ${total + 1}: ${method} ${path} ${JSON.stringify(body)?.slice(0, 200)}`,
        );
        throw e;
      }
      if (
        a.status === 200 &&
        method === "POST" &&
        ["/api/decisions", "/api/undo", "/api/redo"].includes(path)
      ) {
        const notice = await event();
        deepStrictEqual(notice, { type: "state", revision: ++revision });
      }
      total++;
      return a;
    }
    async function job(path: string, body: unknown) {
      const reply = await step(path, "POST", body);
      deepStrictEqual(reply.status, 200);
      for (let i = 0; i < 16; i++) {
        const notice = await event();
        if (notice.type === "state") {
          deepStrictEqual(notice.revision, ++revision);
          continue;
        }
        deepStrictEqual(notice.job, (reply.body as { job: string }).job);
        if (notice.state === "done") return;
        deepStrictEqual(notice.state, "running");
      }
      throw Error(`${path}: no terminal SSE event`);
    }
    try {
      await step("/api/state");
      await step("/api/state", "GET", undefined, { Host: "other.test" });
      await step("/api/state", "POST");
      await step("/api/decisions", "POST", {}, { Origin: "https://remote.test" });
      for (const path of [
        "/",
        "/ui/../core/file",
        "/ui/%00",
        "/ui/%zz",
        "/ui/a%2fb",
        "/core/missing.ts",
        "/other",
        "/api/missing",
        "/api/jobs",
        "/api/place",
        "/api/settings",
      ])
        await step(path);
      await step("/api/settings", "PUT", { microphone: "🎤" });
      await step("/api/settings");
      for (const path of [
        "/api/turns",
        "/api/peaks",
        "/api/peaks",
        "/api/peaks/fine?start=1&end=15",
        "/api/peaks/fine?start=2&end=5000",
        "/api/frame?out=14",
        "/api/frame?out=0&width=4",
        "/api/share?part=pt1&share=screenshare1&frame=5",
        "/api/without/missing",
        "/api/without/show",
        "/api/chunk/audio/0",
        "/api/chunk/video/1",
        "/api/chunk/video/0002",
        "/api/chunk/video/1111",
        "/api/chunk/missing/0",
        "/api/chunk/video/0?x=3",
        "/api/models",
        "/api/ledger",
        "/api/balance",
        "/api/setups",
      ])
        await step(path);
      await step("/api/file?path=$DIR/one.mp4");
      for (const range of ["bytes=1-3", "bytes=-2", "bytes=6-", "bogus"])
        await step("/api/file?path=$DIR/one.mp4", "GET", undefined, { Range: range });
      for (const body of [
        "{",
        null,
        [],
        {},
        { revision: 0, ops: [] },
        { revision, ops: [{ op: "remove", id: "lost" }] },
        { revision, ops: [{ op: "put", decision: cut("bad", 15, 3000) }] },
      ])
        await step("/api/decisions", "POST", body);
      await step("/api/decisions", "POST", {
        revision,
        ops: [
          { op: "put", decision: show(0, 900) },
          { op: "put", decision: segment("new", 200, "not-a-key") },
        ],
      });
      for (const path of [
        "/api/characters",
        "/api/stills",
        "/api/art",
        "/api/notes",
        "/api/setup/new",
        "/api/setup/new",
        "/api/setups",
        "/api/setup/unknown",
        "/api/proposals/45",
      ])
        await step(path);
      await step("/api/enhance", "POST", { text: "a robot", target: "still" });
      await step("/api/enhance", "POST", { target: "voice" });
      await step("/api/render", "POST", { master: 1 });
      await step("/api/starting-point", "POST", { runner: "x" });
      await step("/api/slots/new/stills", "POST", { count: 0, prompt: "x" });
      // Names, methods and boundary values from the HTTP tests. None of
      // these invalid requests may enqueue work, change the log or emit SSE.
      for (const path of [
        "learn",
        "learn/accept",
        "learn/dismiss",
        "voice-over",
        "devices",
        "events",
        "art/cover/pick",
        "art/thumbnail/stills",
        "slots/new/voice-over",
        "slots/new/pick",
        "slots/new/voice-over/trim",
        "slots/new/voice-over/finalize",
        "slots/new/video",
        "proposals/0",
        "proposals/001/apply",
        "proposals/1/apply",
        "setup/no%2Fsuch",
        "bakeoff",
        "videos",
        "without/show/chunk/audio/1000000000",
        "chunk/video/03",
        "save",
        "notes/write",
        "settings",
        "place",
        "starting-point",
        "peaks/file",
      ])
        await step(`/api/${path}`, "PATCH");
      for (const [path, request] of [
        ["learn", { runner: "unknown" }],
        ["learn", { replay: "yes" }],
        ["learn/accept", { lesson: 3 }],
        ["learn/accept", { lesson: "../1" }],
        ["learn/dismiss", { job: null }],
        ["slots/new/voice-over/start", { device: "-flag" }],
        ["slots/new/voice-over/trim", {}],
        ["slots/new/voice-over/finalize", {}],
        ["slots/new/pick", { job: "missing" }],
        ["slots/new/pick", { job: 1 }],
        ["slots/new/video", { still: "file", prompt: "go", model: "absent", seconds: 8 }],
        ["slots/new/video", { still: "file", prompt: "go", model: "seedance", seconds: 11 }],
        ["bakeoff", { models: [] }],
        ["bakeoff", { models: ["same", "same"] }],
        ["bakeoff", { models: [null] }],
        ["bakeoff", { models: Array(13).fill("too many") }],
        ["art/cover/pick", { still: "not-absolute" }],
        ["art/thumbnail/stills", { count: 7 }],
      ] as const)
        await step(`/api/${path}`, "POST", request);
      await step("/api/learn");
      await step("/api/peaks/file");
      await step("/api/slots/new/voice-over", "DELETE");
      await step("/api/place", "POST", {
        steps: [
          { decision: "new" },
          { marks: { start: 10, end: 15 } },
          { view: "review", script: true, panel: null },
        ],
      });
      for (let i = 0; i < 80; i++) {
        const id = `cut-${seed(10)}`;
        const start = 50 + seed(600);
        switch (seed(9)) {
          case 0:
          case 1:
          case 2:
          case 3:
            await step("/api/decisions", "POST", {
              revision: seed(9) ? revision : 0,
              ops: [
                seed(5) ? { op: "put", decision: cut(id, start, start + 6) } : { op: "remove", id },
              ],
            });
            break;
          case 4:
            await step("/api/undo", "POST", { revision });
            break;
          case 5:
            await step("/api/redo", "POST", { revision });
            break;
          case 6:
            await step("/api/place", "POST", { decision: seed(2) ? id : "show" });
            break;
          case 7:
            await step("/api/place", "POST", { marks: { start, end: start + 10 } });
            break;
          default:
            await step("/api/state");
        }
      }
      await step("/api/state");
      await step("/api/place");
      for (let i = 0; i < 30; i++) {
        const n = (i * 17 + revision) % 42;
        await step(
          [
            "/api/chunk/audio/",
            "/api/chunk/video/",
            "/api/frame?out=",
            "/api/without/cut-",
            "/api/peaks/fine?start=1&end=",
          ][i % 5]! + n,
        );
      }
      if (native) {
        await step("/api/decisions", "POST", {
          revision,
          ops: [{ op: "put", decision: segment("movie", 850, "A robot") }],
        });
        const motion = { still: "$DIR/generated/one.png", prompt: "A machine.", seconds: 8 };
        await job("/api/slots/movie/stills", { prompt: "one", count: 1, from: motion.still });
        await step("/api/stills");
        await job("/api/slots/movie/video", { ...motion, model: "seedance" });
        await job("/api/bakeoff", { ...motion, slot: "movie", models: ["seedance", "short-only"] });
        await step("/api/videos");
        await step("/api/devices");
        const voice = "/api/slots/movie/voice-over";
        await step(`${voice}/stop`, "POST", {});
        await step(`${voice}/start`, "POST", { device: "-test" });
        deepStrictEqual((await step(`${voice}/start`, "POST", {})).status, 200);
        deepStrictEqual((await event()).state, "running");
        deepStrictEqual((await step(`${voice}/stop`, "POST", {})).status, 200);
        deepStrictEqual((await event()).revision, ++revision);
        deepStrictEqual((await event()).state, "done");
        await step(`${voice}/trim`, "POST", {});
        deepStrictEqual((await event()).revision, ++revision);
        await job(`${voice}/finalize`, {});
        await step(voice, "DELETE");
        deepStrictEqual((await event()).revision, ++revision);
        await job("/api/starting-point", { note: "one trial", runner: "codex" });
        await step("/api/proposals");
        await step("/api/proposals/1");
        await step("/api/proposals/1/apply", "POST", { revision: 0 });
        await job("/api/notes/write", {});
        await job("/api/render", { master: true });
        await job("/api/save", {});
        await step("/api/state");
        await step("/api/jobs");
      }
    } finally {
      for (const stream of streams) stream.close();
    }
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
  deepStrictEqual(await snapshot(dirs[1]!, second), await snapshot(dirs[0]!, first));
  for (const name of [
    "config",
    "ui",
    "core",
    "cache",
    "library",
    ...(native ? ["ep99", "final"] : []),
  ])
    deepStrictEqual(
      await snapshot(join(second.root, name)),
      await snapshot(join(first.root, name)),
    );
}
// The old source-loader tests still run unchanged against the archive. Check
// the replacement on real sockets, including the same directory boundaries,
// same-size edits, missing names and a symlink under an allowed asset name.
async function publicAssets() {
  const h = await adapted.startServer();
  const get = (path: string) => ask(h, path, "GET", undefined, {});
  try {
    const html = await get("/");
    deepStrictEqual(html.status, 200);
    deepStrictEqual(html.headers["content-type"], "text/html; charset=utf-8");
    deepStrictEqual(html.body, (await readFile(join(h.uiDir, "index.html"))).toString("base64"));
    const style = join(h.uiDir, "watch.css");
    for (const margin of [0, 0, 1]) {
      const css = `body { margin: ${margin} }`;
      await writeFile(style, css);
      await utimes(style, new Date(), new Date(Date.now() + margin * 5000));
      const served = await get("/ui/watch.css");
      deepStrictEqual(served.status, 200);
      deepStrictEqual(served.headers["content-type"], "text/css; charset=utf-8");
      deepStrictEqual(served.headers["cache-control"], "no-store");
      deepStrictEqual(served.body, Buffer.from(css).toString("base64"));
    }
    for (const [path, file, type] of [
      ["/blood/page.js", "web/js/page.js", "text/javascript; charset=utf-8"],
      ["/blood/host.js", "ui/host.js", "text/javascript; charset=utf-8"],
      ["/blood/ui.wasm", "out/ui.wasm", "application/wasm"],
    ] as const) {
      const served = await get(path);
      deepStrictEqual(served.status, 200, path);
      deepStrictEqual(served.headers["content-type"], type, path);
      ok(served.body === (await readFile(file)).toString("base64"), path);
    }
    await writeFile(join(h.uiDir, "app.ts"), "export const value: number = 5;");
    await writeFile(join(h.coreDir, "inside.ts"), "const inside: number = 1;");
    for (const path of [
      "/ui/app.ts",
      "/core/inside.ts",
      "/ui/absent.ts",
      "/ui/",
      "/ui",
      "/core/",
      "/ui/index.html",
      "/ui/index.html/x",
      "/other",
      "/blood/",
      "/blood/yarpod",
      "/../secret.txt",
    ]) {
      deepStrictEqual((await get(path)).status, 404, path);
    }
    const secret = join(h.root, "secret.txt");
    await writeFile(secret, "the secret");
    await symlink(secret, join(h.uiDir, "tools.css"));
    for (const path of [
      "/ui/../secret.txt",
      "/ui/../core/inside.ts",
      "/ui/%2e%2e/secret.txt",
      "/ui/%2E%2E/core/inside.ts",
      "/ui/..%2fsecret.txt",
      "/ui/..%5csecret.txt",
      "/core/./inside.ts",
      "/ui/tools.css",
      "/ui/%00",
      "/blood/../secret.txt",
    ]) {
      const denied = await get(path);
      deepStrictEqual(denied.status, 403, path);
      deepStrictEqual(denied.body, { error: "the path leaves the served folder" }, path);
    }
    deepStrictEqual((await get("/ui/%zz")).status, 400);
  } finally {
    await h.close();
  }
}
await publicAssets();
// Bound the restored projections through the actual owner, not the old
// TypeScript map. Count calls to an injected derivation on a fixed revision.
async function restored(start: typeof startServer) {
  const calls: string[][] = [];
  const h = await start({
    showFrames: 1000,
    overrides: {
      parseDecisions,
      DecisionError,
      derive(of, decisions) {
        calls.push(decisions.map((d) => d.id));
        return derive(of, decisions);
      },
    },
  });
  try {
    const cuts = Array.from({ length: 5 }, (_, i) => cut(`c${i}`, i * 100 + 10, i * 100 + 20));
    const change = await ask(
      h,
      "/api/decisions",
      "POST",
      {
        revision: 0,
        ops: cuts.map((decision) => ({ op: "put", decision })),
      },
      {},
    );
    deepStrictEqual(change.status, 200);
    calls.length = 0;
    const replies = [];
    for (const [id, count] of [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [1, 5],
      [2, 5],
      [3, 5],
      [4, 5],
      [0, 6],
      [1, 7],
      [4, 7],
    ] as const) {
      const answer = await ask(h, `/api/without/c${id}`, "GET", undefined, {});
      deepStrictEqual(answer.status, 200);
      deepStrictEqual(calls.length, count);
      replies.push(answer);
    }
    for (let i = 0; i < 2; i++) {
      for (const [id, status] of [
        ["nobody", 404],
        ["show", 422],
      ] as const) {
        const answer = await ask(h, `/api/without/${id}`, "GET", undefined, {});
        deepStrictEqual(answer.status, status);
        deepStrictEqual(calls.length, 7);
        replies.push(answer);
      }
    }
    return { calls, replies };
  } finally {
    await h.close();
  }
}
await round(false);
deepStrictEqual(await restored(adapted.startServer), await restored(startServer));
total += 17;
await round(false);
// An independent pair, using the real core rather than the test's black timeline.
for (let i = 0; i < dirs.length; i++) {
  dirs[i] = join(scratch, `native${i}`, "yarpod");
  await mkdir(dirs[i]!, { recursive: true });
  await writeFile(join(dirs[i]!, "one.mp4"), "media");
  await mkdir(join(dirs[i]!, "generated"));
  await writeFile(join(dirs[i]!, "generated", "one.png"), "fake");
}
await round(true);
// An HTTP caller may shut the server down as soon as it has the job id.
// A local stand-in already holds the request by then, but not its result.
async function handoffs(start: typeof startServer) {
  const unexpected = () => {
    throw Error("unexpected generator call");
  };
  const prompts: string[] = [];
  const release = Promise.withResolvers<void>();
  const generate: GenerateDeps = {
    models: unexpected,
    balance: unexpected,
    ledger: unexpected,
    video: unexpected,
    bakeoff: unexpected,
    collect: unexpected,
    releaseUnsent: unexpected,
    fileStill: unexpected,
    fileVideo: unexpected,
    scaleStill: unexpected,
    sent: ({ prompt }) => prompt,
    async stills(request) {
      prompts.push(request.prompt);
      await release.promise;
      return [];
    },
  };
  const server = await start({ overrides: { generate } });
  const trace = [];
  try {
    for (let n = 1; n <= 6; n++) {
      const answer = await ask(
        server,
        "/api/art/cover/stills",
        "POST",
        { prompt: `set ${n}`, count: 1 },
        {},
      );
      deepStrictEqual(answer.status, 200);
      trace.push([answer, prompts.slice()]);
    }
  } finally {
    await server.close();
    release.resolve();
  }
  return trace;
}
const expected = await handoffs(startServer);
deepStrictEqual(await handoffs(adapted.startServer), expected);
total += expected.length;
ok(pushed > 20);
console.log(
  `server: ${total} HTTP responses, ${pushed} SSE messages, 6 stills handoffs and 3 filesystem comparisons passed`,
);
