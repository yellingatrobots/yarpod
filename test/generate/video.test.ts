// Goal: a video is reserved before it is sent, a model's refusal comes back in
// its words, a job past its deadline is cancelled and reported, and the
// bake-off runs any set of models through the same path within the limits.
// Method: a stand-in Comfy client that records what it was asked, and a clock
// that only moves when the code sleeps.
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startBakeoff } from "../../src/generate/bakeoff.ts";
import { loadCatalogue } from "../../src/generate/catalogue.ts";
import type { Graph } from "../../src/generate/catalogue.ts";
import {
  ComfyRejection,
  keyFromDotenv,
  loadApiKey,
  makeComfyClient,
} from "../../src/generate/comfy.ts";
import type { ComfyClient, ComfyJobState } from "../../src/generate/comfy.ts";
import { Jobs } from "../../src/generate/jobs.ts";
import type { Job, JobEnd } from "../../src/generate/jobs.ts";
import { CeilingError, Ledger } from "../../src/generate/ledger.ts";
import {
  collectVideo,
  DeadlineError,
  generateVideo,
  isModelRefusal,
  UnrecordedJobError,
  VideoOverError,
} from "../../src/generate/video.ts";
import type { VideoDeps, VideoRequest } from "../../src/generate/video.ts";

const catalogue = loadCatalogue();

// A refusal Seedance gave on Comfy Cloud, as the job's detail carried it.
const SEEDANCE_REFUSAL =
  'Polling aborted due to error: Task failed: {"id": "cgt-20261217060030-cwz9n", "model": ' +
  '"dreamina-seedance-2-5-260628", "status": "failed", "error": {"code": ' +
  '"OutputVideoSensitiveContentDetected.PolicyViolation", "message": "The request failed ' +
  'because the output video may be related to copyright restrictions."}}';

interface Script {
  /** What a status check answers, by model node class; "running" for ever when absent. */
  readonly ends?: Readonly<Record<string, ComfyJobState>>;
  readonly errorText?: string;
  readonly submitError?: Error;
  readonly uploadError?: Error;
  readonly statusError?: Error;
  readonly cancelError?: Error;
  /** What a status check answers once a cancel was taken; that it stopped when left out. */
  readonly afterCancel?: ComfyJobState;
  /** Called on every status check, before it answers. */
  readonly onStatus?: () => void;
}

function standIn(script: Script = {}) {
  const calls: string[] = [];
  let afterCancel: ComfyJobState | null = null;
  /** What was read of a job, in order: a wait asks the same many times. */
  const asked: string[] = [];
  const graphs = new Map<string, Graph>();
  const classOf = (jobId: string): string => graphs.get(jobId)?.["2"]?.class_type ?? "";
  const client: ComfyClient = {
    async upload(file) {
      calls.push(`upload ${file}`);
      if (script.uploadError) throw script.uploadError;
      return "uploaded.png";
    },
    async submit(graph) {
      if (script.submitError) throw script.submitError;
      const jobId = `job-${graphs.size + 1}`;
      graphs.set(jobId, graph);
      calls.push(`submit ${jobId}`);
      return jobId;
    },
    async status(jobId) {
      asked.push(`status ${jobId}`);
      script.onStatus?.();
      if (script.statusError) throw script.statusError;
      if (afterCancel !== null) return { state: afterCancel, message: "cancelled" };
      const state = script.ends?.[classOf(jobId)] ?? script.ends?.["*"] ?? "running";
      return { state, message: state };
    },
    async errorOf() {
      return script.errorText ?? null;
    },
    async outputsOf(jobId, saveNode) {
      asked.push(`outputs ${jobId} ${saveNode}`);
      return [{ filename: "video/out_00001_.mp4", subfolder: "video", type: "output" }];
    },
    async download(_file, target) {
      calls.push(`download ${target}`);
      await writeFile(target, "video", { flag: "wx" });
    },
    async cancel(jobId) {
      calls.push(`cancel ${jobId}`);
      if (script.cancelError) throw script.cancelError;
      afterCancel = script.afterCancel ?? "failed";
    },
    balanceCents: async () => 1000,
  };
  return { client, calls, graphs, asked };
}

function depsFor(client: ComfyClient, ceilingCredits = 6330): VideoDeps & { ledger: Ledger } {
  let clock = Date.parse("2026-12-16T12:00:00.000Z");
  return {
    client,
    ledger: new Ledger(ceilingCredits),
    catalogue,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    seed: () => 4242,
  };
}

async function requestFor(modelId: string): Promise<VideoRequest> {
  const outDir = await mkdtemp(join(tmpdir(), "yarpod-video-"));
  return {
    modelId,
    still: "/stills/hand.png",
    motionPrompt: "The hand lifts him.",
    seconds: 8,
    outDir,
    name: "hand",
  };
}

describe("generateVideo", () => {
  it("reserves, uploads, submits the model's graph, and fetches the file", async () => {
    const { client, calls, graphs } = standIn({ ends: { "*": "succeeded" } });
    const deps = depsFor(client);
    const request = await requestFor("seedance-2-5");
    const outcome = await generateVideo(request, deps);
    const file = join(request.outDir, "hand.mp4");
    expect(outcome).toEqual({ kind: "accepted", modelId: "seedance-2-5", file, credits: 560.8 });
    expect(calls).toEqual(["upload /stills/hand.png", "submit job-1", `download ${file}`]);
    expect(await readFile(file, "utf8")).toBe("video");
    expect(deps.ledger.totalCredits).toBe(560.8);
    const inputs = graphs.get("job-1")?.["2"]?.inputs;
    expect(inputs).toMatchObject({
      "model.prompt": "The hand lifts him.",
      "model.duration": 8,
      seed: 4242,
    });
    expect(graphs.get("job-1")?.["1"]?.inputs.image).toBe("uploaded.png");
  });

  it("is refused by the ledger before anything is sent", async () => {
    const { client, calls } = standIn({ ends: { "*": "succeeded" } });
    const deps = depsFor(client, 560.79);
    await expect(generateVideo(await requestFor("seedance-2-5"), deps)).rejects.toThrow(
      CeilingError,
    );
    expect(calls).toEqual([]);
    expect(deps.ledger.totalCredits).toBe(0);
  });

  it("reports a model's refusal in its words, and keeps the credits it may have cost", async () => {
    const { client, calls } = standIn({ ends: { "*": "failed" }, errorText: SEEDANCE_REFUSAL });
    const deps = depsFor(client);
    const outcome = await generateVideo(await requestFor("seedance-2-5"), deps);
    expect(outcome).toEqual({
      kind: "refused",
      modelId: "seedance-2-5",
      stage: "execution",
      words: SEEDANCE_REFUSAL,
    });
    expect(calls.some((call) => call.startsWith("download"))).toBe(false);
    expect(deps.ledger.totalCredits).toBe(560.8);
  });

  it("gives the credits back when the submission is refused, since nothing ran", async () => {
    const words = '{"error": "prompt blocked by content policy"}';
    const refused = standIn({ submitError: new ComfyRejection(400, words) });
    const deps = depsFor(refused.client);
    const outcome = await generateVideo(await requestFor("kling-4-0"), deps);
    expect(outcome).toEqual({ kind: "refused", modelId: "kling-4-0", stage: "submit", words });
    expect(deps.ledger.totalCredits).toBe(0);

    const broken = standIn({
      submitError: new ComfyRejection(400, "invalid prompt: no such node"),
    });
    const depsBroken = depsFor(broken.client);
    await expect(generateVideo(await requestFor("kling-4-0"), depsBroken)).rejects.toThrow(
      /rejected the submission.*no such node/,
    );
    expect(depsBroken.ledger.totalCredits).toBe(0);
  });

  it("keeps the credits when a submission got no clear answer, and frees them when the upload failed", async () => {
    const unclear = standIn({ submitError: new Error("no answer within 60 s") });
    const deps = depsFor(unclear.client);
    await expect(generateVideo(await requestFor("kling-4-0"), deps)).rejects.toThrow(
      /stay reserved/,
    );
    expect(deps.ledger.totalCredits).toBeGreaterThan(0);

    const noUpload = standIn({ uploadError: new Error("upload failed") });
    const depsUpload = depsFor(noUpload.client);
    await expect(generateVideo(await requestFor("kling-4-0"), depsUpload)).rejects.toThrow(
      /upload failed/,
    );
    expect(depsUpload.ledger.totalCredits).toBe(0);
  });

  it("reports a failure that is not a refusal as a failure, with the words", async () => {
    const { client } = standIn({ ends: { "*": "failed" }, errorText: "CUDA out of memory" });
    await expect(
      generateVideo(await requestFor("minimax-h3-open"), depsFor(client)),
    ).rejects.toThrow(/MiniMax.* failed: CUDA out of memory/);
  });

  it("rejects a request it cannot run before anything is reserved or sent", async () => {
    const { client, calls } = standIn();
    const deps = depsFor(client);
    const request = await requestFor("veo-3-1-generate");
    await expect(async () => generateVideo({ ...request, seconds: 12 }, deps)).rejects.toThrow(
      /does not make 12 s/,
    );
    await expect(async () => generateVideo({ ...request, motionPrompt: "" }, deps)).rejects.toThrow(
      /motion prompt is empty/,
    );
    expect(calls).toEqual([]);
    expect(deps.ledger.totalCredits).toBe(0);
  });
});

describe("a video that is written down as it goes", () => {
  it("waits for the job only when it is written down that Comfy took it", async () => {
    const order: string[] = [];
    const { client } = standIn({
      ends: { "*": "succeeded" },
      onStatus: () => order.push("status"),
    });
    const deps = depsFor(client);
    const outcome = await generateVideo(await requestFor("seedance-2-5"), deps, {
      async submitted(comfyJob, credits) {
        await new Promise((done) => setTimeout(done, 5));
        order.push(`written ${comfyJob} ${credits === deps.ledger.totalCredits}`);
      },
    });
    expect(outcome.kind).toBe("accepted");
    expect(order).toEqual(["written job-1 true", "status"]);
  });

  it("is not sent when it cannot be written that it is about to be, and its credits are given back", async () => {
    const { client, calls } = standIn({ ends: { "*": "succeeded" } });
    const deps = depsFor(client);
    const made = generateVideo(await requestFor("seedance-2-5"), deps, {
      submitting: () => Promise.reject(new Error("the disk is full")),
    });
    await expect(made).rejects.toThrow("the disk is full");
    expect(calls.filter((call) => call.startsWith("submit"))).toEqual([]);
    expect(deps.ledger.totalCredits).toBe(0);
  });

  it("is told to stop when it cannot be written that Comfy took it, and named when it may go on", async () => {
    const full = { submitted: () => Promise.reject(new Error("the disk is full")) };
    const stopped = standIn();
    const over = generateVideo(await requestFor("seedance-2-5"), depsFor(stopped.client), full);
    await expect(over).rejects.toThrow(VideoOverError);
    await expect(over).rejects.toThrow(
      /could not be written down: the disk is full; it was cancelled/,
    );
    expect(stopped.calls.at(-1)).toBe("cancel job-1");

    const { client } = standIn({ cancelError: new Error("HTTP 504") });
    const deps = depsFor(client);
    const error: unknown = await generateVideo(await requestFor("seedance-2-5"), deps, full).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(UnrecordedJobError);
    expect(error).toMatchObject({ comfyJob: "job-1", credits: deps.ledger.totalCredits });
  });

  it("is fetched by its job alone, with nothing reserved, uploaded or submitted", async () => {
    const { client, calls, asked } = standIn({ ends: { "*": "succeeded" } });
    const deps = depsFor(client);
    const { outDir } = await requestFor("seedance-2-5");
    const job = { modelId: "seedance-2-5", seconds: 8, credits: 560.8, outDir } as const;
    const outcome = await collectVideo({ ...job, comfyJob: "job-of-before", name: "hand" }, deps);
    const file = join(outDir, "hand.mp4");
    expect(outcome).toEqual({
      kind: "accepted",
      modelId: "seedance-2-5",
      file,
      credits: 560.8,
    });
    expect(calls).toEqual([`download ${file}`]);
    const { saveNode } = catalogue.models.find(({ id }) => id === "seedance-2-5")!;
    expect(asked).toEqual(["status job-of-before", `outputs job-of-before ${saveNode}`]);
    expect(deps.ledger.totalCredits).toBe(0);
  });

  it("ends as a refusal, or at a deadline from now, as one of this run does", async () => {
    const { outDir } = await requestFor("seedance-2-5");
    const job = {
      modelId: "seedance-2-5",
      seconds: 8,
      credits: 1,
      comfyJob: "job-of-before",
      outDir,
      name: "hand",
    } as const;
    const refusing = standIn({ ends: { "*": "failed" }, errorText: SEEDANCE_REFUSAL });
    expect(await collectVideo(job, depsFor(refusing.client))).toMatchObject({
      kind: "refused",
      words: SEEDANCE_REFUSAL,
    });
    const running = standIn();
    await expect(collectVideo(job, depsFor(running.client))).rejects.toThrow(DeadlineError);
    expect(running.calls).toEqual(["cancel job-of-before"]);
  });
});

describe("a submission that got no clear refusal", () => {
  // The real client against a stand-in network: the upload is taken, and the
  // submission is answered as `answer` says.
  async function throughTheClient(answer: () => Response) {
    const network: typeof fetch = async (url) => {
      if (new Request(url).url.endsWith("/api/upload/image"))
        return Response.json({ name: "up.png" });
      return answer();
    };
    const deps = depsFor(makeComfyClient("key-for-the-stand-in", network));
    const request = await requestFor("kling-4-0");
    const still = join(request.outDir, "still.png");
    await writeFile(still, "png");
    return { deps, request: { ...request, still } };
  }

  it("keeps the reservation when the answer is a success that names no prompt_id", async () => {
    const { deps, request } = await throughTheClient(() =>
      Response.json({ job_id: "j-17" }, { status: 202 }),
    );
    const error: unknown = await generateVideo(request, deps).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : "";
    expect(message).toMatch(/may be running/);
    expect(message).toContain('{"job_id":"j-17"}');
    expect(message).toMatch(/stay reserved/);
    expect(deps.ledger.totalCredits).toBeGreaterThan(0);
  });

  it("keeps the reservation when the answer is not JSON, a redirect, or a server's error", async () => {
    const answers = [
      () => new Response("<html>accepted</html>", { status: 200 }),
      () => new Response(null, { status: 302, headers: { location: "https://elsewhere" } }),
      () => new Response("bad gateway", { status: 502 }),
      () => new Response("conflict with a job in the queue", { status: 409 }),
    ];
    for (const answer of answers) {
      const { deps, request } = await throughTheClient(answer);
      await expect(generateVideo(request, deps)).rejects.toThrow(/may be running/);
      expect(deps.ledger.totalCredits).toBeGreaterThan(0);
    }
  });

  it("names what came back", async () => {
    const { deps, request } = await throughTheClient(
      () => new Response("<html>accepted</html>", { status: 200 }),
    );
    await expect(generateVideo(request, deps)).rejects.toThrow(/<html>accepted<\/html>/);
    const conflict = await throughTheClient(
      () => new Response("conflict with a job in the queue", { status: 409 }),
    );
    await expect(generateVideo(conflict.request, conflict.deps)).rejects.toThrow(
      /HTTP 409.*conflict with a job in the queue/,
    );
  });

  it("releases the reservation on a clear refusal", async () => {
    const { deps, request } = await throughTheClient(
      () => new Response('{"error":"invalid prompt"}', { status: 400 }),
    );
    await expect(generateVideo(request, deps)).rejects.toThrow(/rejected the submission/);
    expect(deps.ledger.totalCredits).toBe(0);
  });
});

describe("a job that is given up on", () => {
  it.each<[string, Script, boolean]>([
    ["over when Comfy says that it stopped", {}, true],
    ["not over when the cancel failed", { cancelError: new Error("HTTP 504") }, false],
    ["not over when it runs on after the cancel", { afterCancel: "running" }, false],
    ["not over when Comfy says nothing", { statusError: new Error("HTTP 503") }, false],
  ])("is %s", async (_what, script, over) => {
    const { client } = standIn(script);
    const made = generateVideo(await requestFor("minimax-h3-open"), depsFor(client));
    const error: unknown = await made.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof VideoOverError).toBe(over);
  });

  it("gives its video when it had ended just before it was told to stop", async () => {
    const { client, calls } = standIn({ afterCancel: "succeeded" });
    const request = await requestFor("minimax-h3-open");
    const outcome = await generateVideo(request, depsFor(client));
    expect(outcome).toMatchObject({ kind: "accepted", file: join(request.outDir, "hand.mp4") });
    expect(calls.slice(-2)).toEqual([
      "cancel job-1",
      `download ${join(request.outDir, "hand.mp4")}`,
    ]);
  });

  it("is told to stop when its status cannot be read, and the error says what is known", async () => {
    const { client, calls } = standIn({ statusError: new Error("HTTP 503") });
    const deps = depsFor(client);
    await expect(generateVideo(await requestFor("minimax-h3-open"), deps)).rejects.toThrow(
      /lost contact with MiniMax.* after 5 status checks,.*HTTP 503; it was told to stop, and Comfy does not say that job job-1 did/,
    );
    expect(calls).toContain("cancel job-1");
    expect(deps.ledger.totalCredits).toBeGreaterThan(0);
  });

  it("says so when the cancel failed as well, and names the job", async () => {
    const { client, calls } = standIn({
      statusError: new Error("HTTP 503"),
      cancelError: new Error("HTTP 504"),
    });
    const deps = depsFor(client);
    await expect(generateVideo(await requestFor("minimax-h3-open"), deps)).rejects.toThrow(
      /CANCELLING FAILED, cancel job job-1 by hand: HTTP 504/,
    );
    expect(calls).toContain("cancel job-1");
    expect(deps.ledger.totalCredits).toBeGreaterThan(0);
  });

  it("says so when the cancel at the deadline failed", async () => {
    const { client } = standIn({ cancelError: new Error("HTTP 504") });
    const error: unknown = await generateVideo(
      await requestFor("minimax-h3-open"),
      depsFor(client),
    ).catch((caught: unknown) => caught);
    // It may still end with a video: it is not over, as one that was cancelled is.
    expect(error).not.toBeInstanceOf(VideoOverError);
    expect(error instanceof Error && error.message).toMatch(
      /CANCELLING FAILED, cancel job job-1 by hand: HTTP 504/,
    );
  });

  it("asks for no status once a wait has carried it past the deadline", async () => {
    let statusChecks = 0;
    const { client, calls } = standIn({ onStatus: () => (statusChecks += 1) });
    const start = Date.parse("2026-12-16T12:00:00.000Z");
    let clock = start;
    const deps: VideoDeps = {
      ...depsFor(client),
      now: () => clock,
      // A machine that was asleep: the first wait ends long after it was due.
      sleep: async (ms) => {
        clock += ms + 3_600_000;
      },
    };
    await expect(generateVideo(await requestFor("minimax-h3-open"), deps)).rejects.toThrow(
      DeadlineError,
    );
    // One, after the cancel: whether it stopped.
    expect(statusChecks).toBe(1);
    expect(calls).toContain("cancel job-1");
  });

  it("never waits past the deadline, and cancels at it", async () => {
    const start = Date.parse("2026-12-16T12:00:00.000Z");
    let clock = start;
    let cancelledAt = 0;
    const waits: number[] = [];
    // Each status check takes a second and a half, so the turns do not divide
    // the deadline: 92 of them end 2 s short of it.
    const { client } = standIn({ onStatus: () => (clock += 1500) });
    const cancel = client.cancel.bind(client);
    client.cancel = async (jobId) => {
      cancelledAt = clock;
      await cancel(jobId);
    };
    const deps: VideoDeps = {
      ...depsFor(client),
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    };
    await expect(generateVideo(await requestFor("minimax-h3-open"), deps)).rejects.toThrow(
      /still running after 600 s; it was cancelled/,
    );
    expect(cancelledAt - start).toBe(600_000);
    expect(Math.max(...waits)).toBe(5000);
    expect(waits.at(-1)).toBe(2000);
  });
});

describe("isModelRefusal", () => {
  it("tells a refusal from a breakdown", () => {
    expect(isModelRefusal(SEEDANCE_REFUSAL)).toBe(true);
    expect(isModelRefusal("If it is flagged as protected real-person-related content")).toBe(true);
    expect(isModelRefusal("CUDA out of memory")).toBe(false);
    expect(isModelRefusal("Polling aborted due to error: connection reset by peer")).toBe(false);
  });
});

describe("jobs", () => {
  it("cancels a job that passes its deadline and reports it as failed", async () => {
    const { client, calls } = standIn(); // The job runs for ever.
    const deps = depsFor(client);
    const request = await requestFor("minimax-h3-open");
    const jobs = new Jobs();
    const seen: string[] = [];
    jobs.subscribe((job) => seen.push(`${job.id} ${job.state}`));
    const job = jobs.add("video", "MiniMax H3", async () => {
      const outcome = await generateVideo(request, deps);
      return { refusedWith: null, result: outcome };
    });
    const ended = await jobs.settled(job.id);
    expect(ended.state).toBe("failed");
    expect(ended.error).toMatch(/still running after 600 s; it was cancelled/);
    expect(calls).toContain("cancel job-1");
    expect(seen).toEqual(["job-1 queued", "job-1 running", "job-1 failed"]);
    expect(deps.ledger.totalCredits).toBeGreaterThan(0);
    await expect(generateVideo(request, depsFor(standIn().client))).rejects.toThrow(DeadlineError);
  });

  it("runs five videos at once and stills beside them, and starts the next as one ends", async () => {
    const jobs = new Jobs();
    const gates: PromiseWithResolvers<JobEnd>[] = [];
    const add = (kind: "stills" | "video"): Job => {
      const gate = Promise.withResolvers<JobEnd>();
      gates.push(gate);
      return jobs.add(kind, kind, () => gate.promise);
    };
    const videos = Array.from({ length: 7 }, () => add("video"));
    const stills = add("stills");
    const states = () => jobs.list().map((job) => job.state);
    expect(states()).toEqual([...Array<string>(5).fill("running"), "queued", "queued", "running"]);
    gates[0]?.resolve({ refusedWith: null, result: "a.mp4" });
    gates[1]?.resolve({ refusedWith: "not this one", result: null });
    gates[2]?.reject(new Error("broke"));
    const first = videos[0];
    const third = videos[2];
    if (first === undefined || third === undefined) throw new Error("seven videos were added");
    expect(await jobs.settled(first.id)).toMatchObject({ state: "done", result: "a.mp4" });
    expect(await jobs.settled(third.id)).toMatchObject({ state: "failed", error: "broke" });
    expect(jobs.get(videos[1]?.id ?? "")).toMatchObject({
      state: "refused",
      words: "not this one",
    });
    expect(states()).toEqual([
      "done",
      "refused",
      "failed",
      "running",
      "running",
      "running",
      "running",
      "running",
    ]);
    expect(jobs.get(stills.id)?.state).toBe("running");
    expect(jobs.get("job-99")).toBeNull();
  });
});

describe("the bake-off", () => {
  const MODELS = ["seedance-2-5", "kling-4-0", "wan-3-0-prime"];

  it("uploads once and runs each ticked model as its own job, refusals included", async () => {
    const { client, calls } = standIn({
      ends: { "*": "succeeded", ByteDance2FirstLastFrameNode: "failed" },
      errorText: SEEDANCE_REFUSAL,
    });
    const deps = depsFor(client);
    const jobs = new Jobs();
    const request = { ...(await requestFor("unused")), modelIds: MODELS };
    const started = await startBakeoff(jobs, request, deps);
    expect(started.map((job) => job.label)).toEqual(["Seedance 2.5", "Kling 4.0", "Wan 3.0 Prime"]);
    const ended = await Promise.all(started.map((job) => jobs.settled(job.id)));
    expect(ended.map((job) => job.state)).toEqual(["refused", "done", "done"]);
    expect(ended[0]?.words).toBe(SEEDANCE_REFUSAL);
    expect(ended[1]?.result).toMatchObject({
      kind: "accepted",
      file: join(request.outDir, "hand_kling-4-0.mp4"),
    });
    expect(calls.filter((call) => call.startsWith("upload"))).toHaveLength(1);
    expect(calls.filter((call) => call.startsWith("submit"))).toHaveLength(3);
  });

  it("sends nothing when the set does not fit under the ceiling", async () => {
    const { client, calls } = standIn({ ends: { "*": "succeeded" } });
    const deps = depsFor(client, 1000);
    const request = { ...(await requestFor("unused")), modelIds: MODELS };
    await expect(startBakeoff(new Jobs(), request, deps)).rejects.toThrow(CeilingError);
    expect(calls).toEqual([]);
    expect(deps.ledger.totalCredits).toBe(0);
    await expect(
      startBakeoff(new Jobs(), { ...request, modelIds: ["kling-4-0", "kling-4-0"] }, deps),
    ).rejects.toThrow(/listed twice/);
  });
});

describe("the Comfy key", () => {
  it("is read from dotenv text, quoted or exported or plain", () => {
    expect(keyFromDotenv("# c\nOTHER=1\nCOMFY_CLOUD_API_KEY=abc\n")).toBe("abc");
    expect(keyFromDotenv('export COMFY_CLOUD_API_KEY="a b"\n')).toBe("a b");
    expect(keyFromDotenv("COMFY_CLOUD_API_KEY=\nOTHER=2")).toBeNull();
  });

  it("comes from the environment first, then the secrets file, else an error without it", async () => {
    expect(await loadApiKey({ COMFY_CLOUD_API_KEY: "from-env" })).toBe("from-env");
    const config = await mkdtemp(join(tmpdir(), "yarpod-config-"));
    await expect(loadApiKey({ XDG_CONFIG_HOME: config })).rejects.toThrow(/cannot be read/);
    await expect(loadApiKey({})).rejects.toThrow(/XDG_CONFIG_HOME is unavailable/);
  });

  it("is struck out of every error, and a refused submission is a ComfyRejection", async () => {
    const key = "secret-key-123";
    const echo: typeof fetch = async (_url, init) => {
      const sent = new Headers(init?.headers).get("X-API-Key");
      return new Response(`bad request from ${String(sent)}`, { status: 400 });
    };
    const error: unknown = await makeComfyClient(key, echo)
      .submit({})
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ComfyRejection);
    expect(error instanceof Error && error.message).toContain("bad request from <redacted>");
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(key);
    const down: typeof fetch = async () => {
      throw new Error(`connect failed with ${key}`);
    };
    await expect(makeComfyClient(key, down).cancel("job-1")).rejects.toThrow(/<redacted>/);
  });
});
