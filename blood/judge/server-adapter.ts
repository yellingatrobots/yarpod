// Keep the test's actual stand-ins (including its promises and call logs).
// Replace the web server and the store, not a single request or assertion.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ok } from "node:assert/strict";
import type { Harness, HarnessOptions } from "../../test/server/helpers.ts";
import { VideoOverError, UnrecordedJobError } from "../../src/generate/video.ts";
import type { AppDeps } from "../../src/server/app.ts";

const binary = fileURLToPath(new URL("../out/yarpod", import.meta.url));
export function bloodHelper(code: string) {
  const start = code.indexOf("  let clock = Date.UTC");
  const app = code.indexOf("  const app = createApp({", start);
  const end = code.indexOf("  const server = createServer(app);", app);
  const after = code.indexOf("export async function getJson(", end);
  ok(start > 0 && app > start && end > app && after > end, "unrecognised server test harness");
  return (
    `import {launch} from '../../blood/judge/server-adapter.ts';\n` +
    code.slice(0, start) +
    code
      .slice(app, end)
      .replace("const app = createApp({", "const deps = ({")
      .replace("    store,\n", "") +
    `return launch(deps,options,{stateDir,libraryDir,assetsDir,root,uiDir,coreDir,calls});\n}\n` +
    code.slice(after)
  );
}
export async function launch(
  deps: Omit<AppDeps, "store">,
  options: HarnessOptions,
  harness: Omit<Harness, "url" | "port" | "close">,
): Promise<Harness> {
  // Only test doubles are exposed; the helper never forwards HTTP requests
  // to the old app. Paths and credentials are supplied by the temporary fixture.
  const methods = new Map<string, (...args: never[]) => unknown>();
  for (const name of [
    "parseDecisions",
    "derive",
    "turnsOf",
    "peaksOf",
    "finePeaksOf",
    "filePeaksOf",
    "renderChunk",
    "renderStill",
    "renderShare",
    "propose",
    "setupFor",
    "enhance",
    "heardKey",
    "master",
    "probe",
  ] as const)
    methods.set(name, deps[name]);
  for (const name of [
    "balance",
    "ledger",
    "models",
    "sent",
    "fileStill",
    "fileVideo",
    "releaseUnsent",
    "scaleStill",
  ] as const)
    methods.set(`generate.${name}`, deps.generate[name]);
  const callbackKey = randomUUID();
  const ready = Promise.withResolvers<string>();
  let closing = false;
  // Transport the stand-ins' callbacks back to the single owner. A confirmation
  // means the corresponding event is durable, not just buffered in this adapter.
  async function notify(job: string, event: string, ...args: unknown[]) {
    if (closing) return;
    try {
      const reply = await fetch(`${await ready.promise}/__test_callback`, {
        method: "POST",
        headers: { authorization: `Bearer ${callbackKey}` },
        body: JSON.stringify({ job, event, args }),
        signal: AbortSignal.timeout(6000),
      });
      const value = (await reply.json()) as { error?: string };
      if (!reply.ok) throw Error(value.error);
    } catch (error) {
      // A test can close the server while a deliberately suspended worker
      // still holds its callbacks. Only teardown may discard them.
      if (!closing) throw error;
    }
  }
  methods.set("writeNotes", async (episode, decisions, job) => {
    const [result] = await Promise.all([
      deps.writeNotes(episode, decisions),
      notify(job, "handed"),
    ]);
    return result;
  });
  methods.set("renderFinal", async (episode, timeline, path, job) => {
    let notices = Promise.resolve();
    try {
      await deps.renderFinal(episode, timeline, path, (fraction) => {
        notices = notices.then(() => notify(job, "progress", fraction));
      });
    } finally {
      await notices;
    }
  });
  methods.set("generate.stills", async (request, job) => {
    let failed: unknown;
    let notices = Promise.resolve();
    let over = false;
    const send = (event: string, ...args: unknown[]) => {
      if (!over)
        notices = notices
          .then(() => notify(job, event, ...args))
          .catch((e) => {
            failed ??= e;
          });
    };
    send("handed");
    try {
      return await deps.generate.stills(request, {
        started: () => send("started"),
        settled: (i, outcome) => send("settled", i, outcome),
      });
    } finally {
      over = true;
      await notices;
      if (failed) throw failed;
    }
  });
  function failed(error: unknown) {
    return {
      kind: "failed",
      error: error instanceof Error ? error.message : String(error),
      over: error instanceof VideoOverError,
      ...(error instanceof UnrecordedJobError
        ? { comfyJob: error.comfyJob, credits: error.credits }
        : {}),
    };
  }
  methods.set("generate.video", async (req: Parameters<AppDeps["generate"]["video"]>[0]) => {
    const job = req.label!;
    try {
      return await deps.generate.video(req, {
        submitting: () => notify(job, "submitting"),
        submitted: (id, credits) => notify(job, "submitted", id, credits),
      });
    } catch (e) {
      return failed(e);
    }
  });
  methods.set("generate.collect", async (req) => {
    try {
      return await deps.generate.collect(req);
    } catch (e) {
      return failed(e);
    }
  });
  methods.set("generate.bakeoff", async (req: Parameters<AppDeps["generate"]["bakeoff"]>[0]) => {
    const job = req.label!;
    return deps.generate.bakeoff(req, {
      submitting: (model) => notify(job, "submitting", model),
      submitted: (model, id, credits) => notify(job, "submitted", model, id, credits),
      ended: (model, end) =>
        notify(job, "ended", model, end.kind === "failed" ? failed(end.error) : end),
    });
  });
  methods.set("learn.readState", (dir, episode) =>
    deps.learn.readState(dir, episode, deps.parseDecisions),
  );
  for (const name of ["correctionsOf", "notesOf", "draftLesson", "replay"] as const)
    methods.set(`learn.${name}`, deps.learn[name]);
  methods.set("devices", deps.voice.devices);
  for (const name of ["measure", "finalize", "speech"] as const)
    methods.set(`voice.${name}`, deps.voice[name]);
  const recordings = new Map<string, ReturnType<AppDeps["voice"]["record"]>>();
  methods.set("voice.record", (path, device, job) => {
    const recording = deps.voice.record(path, device ?? undefined);
    recordings.set(job, recording);
    void recording.ended.then(async (error) => {
      if (recordings.delete(job)) await notify(job, "recordingEnded", error?.message ?? null);
    });
  });
  methods.set("voice.stop", async (job) => {
    const recording = recordings.get(job);
    ok(recording);
    recordings.delete(job);
    await recording.stop();
  });
  if (options.overrides?.store) methods.set("store.commit", options.overrides.store.commit);
  const rpc = createServer({ requestTimeout: 10000 }, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const data of req) chunks.push(data);
    const args = JSON.parse(Buffer.concat(chunks).toString());
    const name = req.url!.slice(1);
    res.setHeader("content-type", "application/json");
    try {
      const method = methods.get(name);
      if (!method) throw Error(`no test double: ${name}`);
      const result = await Reflect.apply(method, undefined, args);
      res.end(JSON.stringify({ ok: result ?? null }));
    } catch (e) {
      res.end(
        JSON.stringify({
          error: e instanceof Error ? e.message : String(e),
          status: e instanceof deps.DecisionError ? 422 : 500,
        }),
      );
    }
  });
  await new Promise<void>((done) => rpc.listen(0, "127.0.0.1", done));
  const endpoint = rpc.address();
  ok(endpoint && typeof endpoint !== "string");
  const child = spawn(binary, ["--serve"], {
    env: { PATH: "/dev/null", TMPDIR: harness.root, HOME: harness.root },
    timeout: 60000,
    killSignal: "SIGKILL",
  });
  const closed = once(child, "close");
  let output = "",
    errors = "";
  child.stderr.setEncoding("utf8").on("data", (s: string) => {
    errors += s;
    for (const line of s.trimEnd().split("\n")) deps.log(line);
  });
  child.stdin.end(
    JSON.stringify({
      callbackKey,
      commitHook: !!options.overrides?.store,
      instructions: deps.learn.instructionsPath,
      limitMs: deps.voice.limitMs,
      episode: deps.episode,
      defaults: deps.defaultDecisions(deps.episode),
      dirs: deps.dirs,
      dir: harness.stateDir,
      secret: options.secret,
      clock: Date.UTC(2026, 11, 16),
      now: deps.now(),
      jobRun: deps.jobRun,
      port: 0,
      rpc: endpoint.port,
      nativeCore: process.env.BLOOD_NATIVE_CORE === "1",
      proposeOnFirstOpen: deps.proposeOnFirstOpen,
    }),
  );
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(`server did not start: ${errors}`)), 8000);
      child.once("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(Error(`server exited ${code}: ${errors}`));
      });
      child.stdout.setEncoding("utf8").on("data", (s: string) => {
        output += s;
        const found = /^http:\/\/127\.0\.0\.1:(\d+)\n/.exec(output);
        if (found) {
          clearTimeout(timer);
          ready.resolve(`http://127.0.0.1:${found[1]}`);
          resolve(Number(found[1]));
        }
      });
    });
    return {
      ...harness,
      port,
      url: `http://127.0.0.1:${port}`,
      async close() {
        closing = true;
        await Promise.allSettled([...recordings.values()].map((recording) => recording.stop()));
        child.kill("SIGTERM");
        const [code, signal] = await closed;
        rpc.closeAllConnections();
        rpc.close();
        if (code !== 0 && signal !== "SIGTERM")
          throw Error(`server exited ${signal ?? code}: ${errors}`);
      },
    };
  } catch (e) {
    child.kill("SIGKILL");
    rpc.closeAllConnections();
    rpc.close();
    throw e;
  }
}
