// Exercise the recorder with independently delivered job and HTTP completions, and inspect
// lesson markup without recording, running a model or writing instructions.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { defaultCutAudio, emptySlot } from "../../src/core/index.ts";
import type { ClosingDecision, SegmentDecision } from "../../src/core/types.ts";
import type { Job, Lesson } from "../../src/ui/api.ts";
import { lessonBody } from "../../src/ui/learn.ts";
import type { State } from "../../src/ui/timeline.ts";
import { description } from "../../src/ui/view.ts";
import { elapsed, recorder } from "../../src/ui/voice.ts";

const base = { origin: "user", reason: "", slot: emptySlot() } as const;
const closing: ClosingDecision = { ...base, id: "last", kind: "closing" };
const segment: SegmentDecision = {
  ...base,
  id: "part #2",
  kind: "segment",
  title: "A",
  stop: 1,
  at: 1,
  audio: defaultCutAudio(),
};
const media = {
  path: "/take.wav",
  frames: 78,
  hasAudio: true,
  hasVideo: false,
  width: 0,
  height: 0,
};
const voiceOver = { recorded: media, finalized: null, range: { start: 0, end: 78 }, offset: 8 };
const filled = { ...segment, slot: { ...segment.slot, voiceOver } };
const saved: State = {
  revision: 3,
  undo: {},
  decisions: [filled, closing],
  episode: { number: 29, frames: 240, parts: [] },
  timeline: { frames: 240, markers: [], sounds: [], shots: [] },
};
const removed = { ...saved, revision: 4, decisions: [segment, closing] };
const failed: Job = {
  type: "job",
  job: "first",
  kind: "voice-over",
  state: "failed",
  message: "Device busy",
};
const done: Job = { ...failed, state: "done", kind: "voice-over", result: { media } };

function session(failure?: Error) {
  const requests: { url: string; method: string; body?: object }[] = [];
  const finishes: ((event: Job) => void)[] = [];
  const applied: State[] = [];
  const notices: string[] = [];
  const devices = [
    { id: "0", name: "Studio" },
    { id: "4", name: "Webcam" },
  ];
  const mic = recorder(
    {
      async start(kind, url, body, watch) {
        expect(kind).toBe("voice-over");
        requests.push({ url, method: "POST", body });
        finishes.push(watch!.finish);
        return "voice-over-1";
      },
      subscribe: (_job, finish) => finishes.push(finish),
    },
    {
      draw() {},
      pause() {},
      now: () => 100,
      devices: async () => structuredClone(devices),
      apply: (next) => applied.push(next),
      notify: (message) => notices.push(message),
    },
    async (url, method) => {
      requests.push({ url, method });
      if (failure) throw failure;
      return method === "DELETE" ? removed : saved;
    },
  );
  return { mic, requests, finishes, applied, notices, devices };
}

it("asks for the microphone by its name, and records nothing when it is not there", async () => {
  const { mic, devices, notices, requests } = session();
  devices[0]!.id = "9";
  await mic.start(segment, "Studio");
  expect(requests[0]?.body).toEqual({ device: "Studio" });
  await mic.stop();
  const asked = requests.length;
  devices.splice(0, 1);
  await mic.start(segment, "Studio");
  expect(requests).toHaveLength(asked);
  expect(mic.operation).toBeUndefined();
  expect(notices).toEqual([expect.stringMatching(/Nothing was recorded.*Studio is not connected/)]);
});

test.prop([fc.integer({ min: 0, max: 300000 })])(
  "the displayed recording time round-trips to the last complete tenth, even across minutes",
  (ms) => {
    const display = elapsed(ms);
    expect(display).toMatch(/^\d\d:[0-5]\d\.\d$/);
    const [minutes, seconds, tenths] = display.split(/[:.]/).map(Number);
    expect(minutes! * 600 + seconds! * 10 + tenths!).toBe(Math.floor(ms / 100));
  },
);
it("closes over the original slot, excludes concurrent requests and applies Stop and Remove revisions", async () => {
  const { mic, requests, applied } = session();
  await Promise.all([mic.start(segment, "Studio"), mic.start(closing, "Webcam")]);
  expect(mic.operation).toMatchObject({
    phase: "recording",
    owner: { id: segment.id },
    since: 100,
  });
  await Promise.all([mic.stop(), mic.stop(), mic.remove(closing)]);
  expect(mic.operation).toBeUndefined();
  expect(description(filled)).toBe("Voice-over ready");
  await mic.remove(filled);
  expect(applied).toEqual([saved, removed]);
  const route = "/api/slots/part%20%232/voice-over";
  expect(requests).toEqual([
    { method: "POST", url: `${route}/start`, body: { device: "Studio" } },
    { method: "POST", url: `${route}/stop` },
    { method: "DELETE", url: route },
  ]);
});
it("an early failure cannot start the timer; a late completion cannot stop a retake", async () => {
  const { mic, finishes, requests } = session();
  const pending = mic.start(closing, null);
  await Promise.resolve(); // Device list resolved, POST still pending.
  finishes[0]!(failed);
  await pending;
  expect(mic.operation).toBeUndefined();
  expect(requests[0]).toEqual({
    url: "/api/slots/last/voice-over/start",
    method: "POST",
    body: {},
  });
  await mic.start(segment, "Webcam");
  await mic.stop();
  await mic.start(filled, "Webcam");
  finishes[1]!(done);
  expect(mic.operation?.phase).toBe("recording");
  finishes[2]!(failed);
  expect(mic.operation).toBeUndefined();
});
it("keeps Stop available on disconnect only while the recording job is still active", async () => {
  for (const finished of [true, false]) {
    const { mic, finishes, applied, notices } = session(new TypeError("Offline"));
    await mic.start(closing, null);
    const pending = mic.stop();
    if (finished) finishes[0]!(done);
    await pending;
    expect(applied).toEqual([]);
    expect(notices).toEqual(["Offline"]);
    expect(mic.operation?.phase).toBe(finished ? undefined : "recording");
  }
});

const empty: Lesson = { corrections: [], diff: "", lesson: "", reasons: [] };
it("keeps corrections and reasons visible even if the proposer has no edit", () => {
  expect(lessonBody(empty)).toContain("Nothing to learn.");
  const body = lessonBody({
    ...empty,
    corrections: ["Restored a cut."],
    reasons: ["One-off joke."],
  });
  expect(body).toContain("Restored a cut.");
  expect(body).toContain("One-off joke.");
  expect(body).not.toContain("Proposed instructions");
  expect(body).not.toContain("Replay");
});
it("renders a unified diff, literal sentences and multiline scores without interpolating markup", () => {
  const body = lessonBody({
    corrections: ["Kept <that> line."],
    reasons: ["A & B"],
    lesson: "3",
    diff: "--- proposer.md\n+++ proposer.md (proposed)\n@@ -1 +1 @@\n-<old>\n+</span><img src=x>\n",
    replay: { before: "cuts: 1\n<before>", after: "<after>", changes: ["<change>"] },
  });
  expect(body).toContain('class="file">--- proposer.md');
  expect(body).toContain('class="hunk">@@ -1 +1 @@');
  expect(body).toContain('class="removed">-&lt;old&gt;');
  expect(body).toContain('class="added">+&lt;/span&gt;&lt;img src=x&gt;');
  expect(body).toContain("Kept &lt;that&gt; line.");
  expect(body).toContain("A &amp; B");
  expect(body).toContain("cuts: 1\n&lt;before&gt;");
  expect(body).toContain("&lt;after&gt;");
  expect(body).toContain("&lt;change&gt;");
});

it("has the Stop of a recording that runs after the page was loaded again", async () => {
  const { mic, requests, applied, finishes } = session();
  mic.adopt({ id: segment.id, label: "Part" }, "voice-over-1", 40);
  expect(mic.operation).toMatchObject({ phase: "recording", since: 60 });
  // One microphone: nothing else is recorded, and nothing takes its place.
  await mic.start(closing, null);
  mic.adopt({ id: closing.id, label: "Closing" }, "voice-over-2", 0);
  expect(finishes).toHaveLength(1);
  await mic.stop();
  expect(requests).toEqual([{ url: "/api/slots/part%20%232/voice-over/stop", method: "POST" }]);
  expect(applied).toEqual([saved]);

  mic.adopt({ id: segment.id, label: "Part" }, "voice-over-3", 0);
  finishes.at(-1)!(failed);
  expect(mic.operation).toBeUndefined();
});
