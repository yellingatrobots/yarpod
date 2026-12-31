// Bridge the test's own fetcher and callbacks to a separate Blood entry point
// which has no network capability. No default fetcher, URL rewrite or live key.
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { afterEach } from "vitest";
import type { ComfyClient } from "../../src/generate/comfy.ts";
import type { Job, JobEnd, JobKind, JobListener } from "../../src/generate/jobs.ts";
import type { VideoDeps, VideoWatch } from "../../src/generate/video.ts";
import type { BakeoffWatch } from "../../src/generate/bakeoff.ts";
import type { Ledger } from "./generate-api.ts";
import { invoke } from "./run.ts";

const binary = new URL("../out/generate-fixture", import.meta.url).pathname;
const env = { PATH: "/dev/null" };
export class CeilingError extends Error {}
export class VideoOverError extends Error {}
export class DeadlineError extends VideoOverError {}
export class UnrecordedJobError extends Error {
  comfyJob: string;
  credits: number;
  constructor(message: string, id: string, credits: number) {
    super(message);
    this.comfyJob = id;
    this.credits = credits;
  }
}
export class ComfyRejection extends Error {
  status: number;
  body: string;
  constructor(
    status: number,
    body: string,
    message = `Comfy Cloud HTTP ${status}: ${body.slice(0, 500)}`,
  ) {
    super(message);
    this.status = status;
    this.body = body;
  }
}
function unwrap(r: Record<string, any>) {
  if (r.error === "ComfyRejection") throw new ComfyRejection(r.status, r.body, r.message);
  if (r.error === "CeilingError") throw new CeilingError(r.message);
  if (r.error === "VideoOverError") throw new VideoOverError(r.message);
  if (r.error === "DeadlineError") throw new DeadlineError(r.message);
  if (r.error === "UnrecordedJobError")
    throw new UnrecordedJobError(r.message, r.comfy_job, r.credits);
  if (r.error) throw new Error(r.message);
  return r.ok;
}
function sync(request: object, environment: NodeJS.ProcessEnv = env) {
  const r = spawnSync(binary, [], {
    input: JSON.stringify(request) + "\n",
    env: environment,
    timeout: 5000,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(`fixture ${r.status ?? r.signal}: ${r.stderr}`);
  return unwrap(JSON.parse(r.stdout.toString()));
}
export async function loadApiKey(environment: NodeJS.ProcessEnv) {
  return sync({ method: "key" }, environment);
}

// A property that examines *every* error leaving the client also catches a
// broken judge. Surface a broken pipe or missing reply independently of it.
const broken: unknown[] = [];
afterEach(() => {
  if (broken.length) throw new AggregateError(broken.splice(0), "generation fixture failed");
});
type Callback = (method: string, args: any[]) => Promise<unknown>;
async function exchange(request: object, callback: Callback) {
  const child = spawn(binary, [], { timeout: 15000, killSignal: "SIGKILL", env });
  const ended = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.stdin.once("error", reject);
    child.once("close", resolve);
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (text) => {
    stderr += text;
  });
  let result;
  try {
    child.stdin.write(JSON.stringify(request) + "\n");
    for await (const line of createInterface({ input: child.stdout })) {
      const message = JSON.parse(line);
      if (result !== undefined) throw Error("second fixture reply");
      if (message.method === undefined) {
        result = message;
        continue;
      }
      let reply;
      try {
        reply = { ok: (await callback(message.method, message.args)) ?? null };
      } catch (e) {
        if (!(e instanceof Error) || e.name === "AssertionError") throw e;
        reply = {
          error: e.constructor.name,
          message: e.message,
          ...(e instanceof ComfyRejection ? { status: e.status, body: e.body } : {}),
        };
      }
      child.stdin.write(JSON.stringify(reply) + "\n");
    }
    if ((await ended) !== 0 || !result || !("ok" in result || result.error))
      throw Error(`missing fixture reply: ${stderr}`);
  } catch (e) {
    broken.push(e);
    child.kill("SIGKILL");
    throw e;
  } finally {
    await ended;
  }
  return unwrap(result);
}
export function makeComfyClient(key: string, fetcher: typeof fetch): ComfyClient {
  sync({ method: "new", key });
  if (!fetcher || fetcher === globalThis.fetch) throw Error("expected a stand-in fetcher");
  const call = (method: string, fields: object) =>
    exchange({ method, key, ...fields }, async (name, [url, method, headers, hex]) => {
      if (name !== "fetch") throw Error(`unknown callback: ${name}`);
      const response = await fetcher(url, {
        method,
        headers,
        body: hex === null ? undefined : Buffer.from(hex, "hex"),
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      });
      return {
        status: response.status,
        location: response.headers.get("location"),
        hex: Buffer.from(await response.arrayBuffer()).toString("hex"),
      };
    });
  return {
    upload: (path) => call("upload", { path }),
    submit: (graph) => call("submit", { graph }),
    status: (id) => call("status", { id }),
    errorOf: (id) => call("error", { id }),
    outputsOf: (id, save) => call("outputs", { id, save }),
    cancel: (id) => call("cancel", { id }),
    download: (file, target) => call("download", { file, target }),
    balanceCents: () => call("balance", {}),
  };
}

// JS owns the test's promises, not the queue. Replay through native Jobs and
// start a promise only on a Running transition from the native scheduler.
export class Jobs {
  limits: Partial<Record<JobKind, number>>;
  commands: object[] = [];
  seen = 0;
  listeners = new Set<JobListener>();
  jobs: Job[] = [];
  tasks = new Map<string, { work: () => Promise<JobEnd>; gate: PromiseWithResolvers<Job> }>();
  constructor(limits = {}) {
    this.limits = limits;
  }
  subscribe(listener: JobListener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  get(id: string) {
    return this.jobs.find((job) => job.id === id) ?? null;
  }
  list() {
    return this.jobs;
  }
  settled(id: string) {
    return this.tasks.get(id)!.gate.promise;
  }
  add(kind: JobKind, label: string, work: () => Promise<JobEnd>) {
    return this.update({ kind, label }, work);
  }
  update(command: object, work?: () => Promise<JobEnd>): Job {
    this.commands.push(command);
    const { record, jobs } = invoke<{ record: Job[]; jobs: Job[] }>({
      op: "generateJobs",
      commands: this.commands,
      limits: this.limits,
    });
    const next = record.slice(this.seen);
    this.jobs = jobs;
    this.seen = record.length;
    for (const job of next) {
      if (job.state === "queued")
        this.tasks.set(job.id, { work: work!, gate: Promise.withResolvers<Job>() });
      const task = this.tasks.get(job.id)!;
      for (const listener of this.listeners) listener(job);
      if (job.state === "running") {
        task
          .work()
          .then(
            (end) => this.update({ id: job.id, ...end }),
            (e) => this.update({ id: job.id, error: e.message }),
          )
          .catch((e) => task.gate.reject(e));
      } else if (job.state !== "queued") task.gate.resolve(job);
    }
    return next[0]!;
  }
}

type Deps = Omit<VideoDeps, "ledger"> & { ledger: Ledger };
function video(
  method: string,
  request: object,
  deps: Deps,
  watch: VideoWatch & { ended?: BakeoffWatch["ended"] } = {},
  limits = {},
) {
  const { ledger, client, catalogue } = deps;
  return exchange(
    {
      method,
      request,
      catalogue,
      limits,
      entries: ledger.entries,
      ceiling: ledger.ceilingCredits,
      seed: deps.seed(),
    },
    async (name, args) => {
      switch (name) {
        case "now":
          return deps.now();
        case "sleep":
          return deps.sleep(args[0]);
        case "entry":
          return ledger.commit(args[0]);
        case "submitting":
          return watch.submitting?.();
        case "submitted":
          return watch.submitted?.(args[0], args[1]);
        case "ended":
          return watch.ended?.((request as Task).request.modelId, args[0]);
        default:
          return Reflect.apply(client[name as keyof ComfyClient], client, args);
      }
    },
  );
}
export const isModelRefusal = (words: string) => sync({ method: "refusal", words });
export const generateVideo = (request: object, deps: Deps, watch?: VideoWatch) =>
  video("video", request, deps, watch);
export const collectVideo = (job: object, deps: Deps) =>
  video("collect", { still: "", motionPrompt: "", ...job }, deps);
type Task = { request: { modelId: string }; job: Job };
export async function startBakeoff(jobs: Jobs, request: object, deps: Deps, watch?: BakeoffWatch) {
  const tasks: Task[] = await video("start", request, deps, {}, jobs.limits);
  return tasks.map((task) =>
    jobs.add(task.job.kind, task.job.label, () =>
      video("model", task, deps, {
        submitting: async () => watch?.submitting(task.request.modelId),
        submitted: async (id, credits) => watch?.submitted(task.request.modelId, id, credits),
        ended: watch?.ended,
      }),
    ),
  );
}
