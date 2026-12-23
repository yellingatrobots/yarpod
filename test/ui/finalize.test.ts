// Deliver the job separately from the decision revision, without a microphone or a prep process.
import { afterEach, expect, it, vi } from "vitest";
import { listen, type Job } from "../../src/ui/api.ts";
import { jobBook } from "../../src/ui/jobs.ts";
import { deviceId, finalizer } from "../../src/ui/voice.ts";
import { closing, media, segment, voiceOver } from "../core/scenario.ts";

afterEach(() => vi.unstubAllGlobals());

const devices = [
  { id: "4", name: "Webcam" },
  { id: "7", name: "Studio" },
];
it("restores by name, never the number, and uses the default when the name is gone", () => {
  expect(deviceId(devices, "Studio")).toBe("7");
  expect(deviceId(devices, "4")).toBe("");
  expect(deviceId(devices, null)).toBe("");
  expect(deviceId(devices.slice(0, 1), "Studio")).toBe("");
});
const take = voiceOver(media("/raw.wav", 100, "audio"));
const done = media("/final.wav", 100, "audio");
const slot = segment("a #2", 200, { voiceOver: take });
const finished = segment(slot.id, 200, { voiceOver: { ...take, finalized: done } });
function session(failure?: Error) {
  const requests: string[] = [];
  const finishes: ((job: Job) => void)[] = [];
  const changes: string[] = [];
  const jobs = finalizer(
    {
      async start(kind, url, body, watch) {
        requests.push(`${kind} ${url}`);
        expect(body).toEqual({});
        if (failure) throw failure;
        finishes.push(watch!.finish);
        return "finalize-1";
      },
      subscribe: (_job, finish) => finishes.push(finish),
    },
    (id) => changes.push(id),
  );
  return { jobs, requests, finishes, changes };
}
it("offers one Finalize, shows progress, then reports bleeps only for the file that job made", async () => {
  const { jobs, requests, finishes, changes } = session();
  expect(jobs.view(slot)).toContain("Not finalized");
  expect(jobs.view(slot)).toContain(">Finalize</button>");
  await Promise.all([jobs.start(slot), jobs.start(slot)]);
  expect(requests).toEqual(["finalize /api/slots/a%20%232/voice-over/finalize"]);
  expect(jobs.view(slot)).toContain("Finalizing");
  expect(jobs.view(slot)).not.toContain(">Finalize</button>");
  finishes[0]!({
    type: "job",
    job: "1",
    kind: "finalize",
    state: "done",
    result: { media: done, bleeps: 2 },
  });
  expect(changes).toEqual([slot.id, slot.id]);
  // The job can end while the slot revision is still being fetched.
  expect(jobs.view(slot)).not.toContain("button");
  const retake = segment(slot.id, 200, { voiceOver: voiceOver(media("/new.wav", 50, "audio")) });
  expect(jobs.view(retake)).toContain(">Finalize</button>");
  expect(jobs.view(finished)).toContain("Finalized · 2 words bleeped");
  expect(jobs.view(finished)).not.toContain("button");
  expect(jobs.view(slot)).not.toContain("bleeped");
  expect(session().jobs.view(finished)).toContain("Finalized");
  expect(session().jobs.view(finished)).not.toContain("bleeped");
});
it("reads jobs at startup and on reconnect so a missed failure releases Finalize", async () => {
  const stream = { readyState: 0, onopen() {}, onerror() {} };
  vi.stubGlobal(
    "EventSource",
    class {
      static readonly CLOSED = 2;
      constructor() {
        return stream;
      }
    },
  );
  const book = jobBook();
  const { jobs, finishes } = session();
  const running: Job = { type: "job", job: "1", kind: "finalize", state: "running" };
  let snapshot = running;
  const refresh = vi.fn();
  const refreshJobs = vi.fn(() => book.receive(snapshot, true));
  listen(
    refresh,
    () => {},
    (job) => book.receive(job),
    refreshJobs,
  );
  expect(book.latest.get("1")).toEqual(running);
  stream.onopen();
  await jobs.start(slot);
  book.subscribe("1", finishes[0]!);
  expect(jobs.view(slot)).toContain("Finalizing");
  stream.onerror();
  snapshot = { ...running, state: "failed", message: "podio failed" };
  stream.onopen();
  expect(refresh).toHaveBeenCalledTimes(2);
  // Once before any stream, and once for each that opens.
  expect(refreshJobs).toHaveBeenCalledTimes(3);
  expect(jobs.view(slot)).toContain("podio failed");
  expect(jobs.view(slot)).toContain(">Finalize</button>");
});

it("recognizes a live completion after reloading mid-job, even when the revision came first", () => {
  const { jobs } = session();
  expect(jobs.view(finished)).not.toContain("bleeped");
  jobs.observe({
    type: "job",
    job: "first",
    kind: "finalize",
    state: "done",
    result: { media: done, bleeps: 1 },
  });
  expect(jobs.view(finished)).toContain("Finalized · 1 word bleeped");
  expect(jobs.view(slot)).not.toContain("bleeped");
});
it("reports a failed closing job or refused start with its reason and offers another attempt", async () => {
  const last = closing({ voiceOver: take });
  const { jobs, finishes } = session();
  await jobs.start(last);
  finishes[0]!({
    type: "job",
    job: "1",
    kind: "finalize",
    state: "failed",
    message: "podio <failed>",
  });
  expect(jobs.view(last)).toContain("podio &lt;failed&gt;");
  expect(jobs.view(last)).toContain(">Finalize</button>");
  const refused = session(Error("Original gone")).jobs;
  await refused.start(last);
  expect(refused.view(last)).toContain("Original gone");
  expect(refused.view(last)).toContain(">Finalize</button>");
});

it("goes on with a Finalize that runs after the page was loaded again", () => {
  const { jobs, finishes } = session();
  jobs.adopt(slot, "finalize-1");
  expect(jobs.view(slot)).toContain("Finalizing");
  jobs.adopt(slot, "finalize-1");
  expect(finishes).toHaveLength(1);
  finishes[0]!({ type: "job", job: "1", kind: "finalize", state: "failed", message: "no words" });
  expect(jobs.view(slot)).toContain("no words");
});
