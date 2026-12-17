// Goal: `GET /api/peaks/fine` hands ingest the window it was asked for and answers what ingest
// measured; a window that is not one, or is longer than two minutes, is refused before any
// sound is decoded.
// sound is decoded. At most two windows are decoded at once, a window once however many ask for
// it, the last few are kept, and one whose asker has gone is not started.
// Method: a stand-in for ingest that records the windows it was asked for, real HTTP. For the
// bound, a stand-in that does not finish a window until the test lets it.
import { request as httpRequest } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import type { Range } from "../../src/core/time.ts";
import { FINE_PEAKS_FRAMES_MAX } from "../../src/server/app.ts";
import { getJson, startServer, type Harness, type HarnessOptions } from "./helpers.ts";

let open: Harness[] = [];
async function server(options?: HarnessOptions): Promise<Harness> {
  const harness = await startServer(options);
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

describe("fine peaks", () => {
  it("answers what ingest measured for the window", async () => {
    const harness = await server();
    const fine = await getJson(`${harness.url}/api/peaks/fine?start=10&end=13`);
    expect(fine.status).toBe(200);
    expect(fine.body).toEqual({
      peaksPerFrame: 1,
      range: { start: 10, end: 13 },
      hosts: { josh: [0.1, 0.11, 0.12], ian: [0.1, 0.11, 0.12] },
    });
    expect(harness.calls.finePeaks).toEqual([{ start: 10, end: 13 }]);
    // The coarse peaks are another route, and are not measured for this one.
    expect(harness.calls.peaks).toEqual([]);
  });

  it("takes a window of two minutes and one of nothing", async () => {
    expect(FINE_PEAKS_FRAMES_MAX).toBe(2880);
    const harness = await server();
    const longest = await getJson(`${harness.url}/api/peaks/fine?start=5&end=2885`);
    expect(longest.status).toBe(200);
    const none = await getJson(`${harness.url}/api/peaks/fine?start=7&end=7`);
    expect(none.status).toBe(200);
    expect(harness.calls.finePeaks).toEqual([
      { start: 5, end: 2885 },
      { start: 7, end: 7 },
    ]);
  });

  it("answers 400 to a window that is too long or is not one", async () => {
    const harness = await server();
    for (const query of [
      "start=5&end=2886",
      "start=0&end=999999999",
      "start=20&end=10",
      "start=20",
      "end=20",
      "",
      "start=a&end=20",
      "start=1.5&end=20",
      "start=-1&end=20",
      "start=1&end=1e3",
    ]) {
      const refused = await getJson(`${harness.url}/api/peaks/fine?${query}`);
      expect(refused.status, query).toBe(400);
      expect(typeof (refused.body as { error: unknown }).error, query).toBe("string");
    }
    expect(harness.calls.finePeaks).toEqual([]);
  });

  it("answers 500 with the message when the sound cannot be decoded, and 405 to a POST", async () => {
    const harness = await server({
      overrides: { finePeaksOf: () => Promise.reject(new Error("ffmpeg passed its deadline")) },
    });
    const failed = await getJson(`${harness.url}/api/peaks/fine?start=0&end=10`);
    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({ error: "ffmpeg passed its deadline" });
    const posted = await fetch(`${harness.url}/api/peaks/fine?start=0&end=10`, { method: "POST" });
    expect(posted.status).toBe(405);
  });
});

/** A stand-in decode that holds each window until `release` lets those started so far end. */
function held() {
  const asked: string[] = [];
  const gates: (() => void)[] = [];
  const state = { running: 0, most: 0 };
  return {
    asked,
    state,
    release: () => {
      for (const open of gates.splice(0)) open();
    },
    finePeaksOf: async (_episode: unknown, window: Range) => {
      asked.push(`${window.start}-${window.end}`);
      state.running += 1;
      state.most = Math.max(state.most, state.running);
      await new Promise<void>((open) => gates.push(open));
      state.running -= 1;
      return { peaksPerFrame: 1, range: window, hosts: { josh: [0.5], ian: [0.5] } };
    },
  };
}

/** Lets held decodes end until `done` settles; fails when it has not within two seconds. */
async function drain<T>(decodes: ReturnType<typeof held>, done: Promise<T>): Promise<T> {
  let settled = false;
  const watched = done.finally(() => (settled = true));
  for (let turn = 0; turn < 400 && !settled; turn += 1) {
    decodes.release();
    await sleep(5);
  }
  expect(settled, "the requests were answered").toBe(true);
  return watched;
}

describe("fine peaks, many at once", () => {
  it("decodes two windows at a time, each once, and keeps what it decoded", async () => {
    const decodes = held();
    const harness = await server({ overrides: { finePeaksOf: decodes.finePeaksOf } });
    const get = (start: number) =>
      getJson(`${harness.url}/api/peaks/fine?start=${start}&end=${start + 10}`);
    const starts = [0, 0, 100, 200, 300, 100, 400, 0];
    const asking = Promise.all(starts.map(get));
    // Long enough for every request to have arrived and started what it may.
    await sleep(150);
    expect(decodes.asked).toHaveLength(2);
    const answers = await drain(decodes, asking);
    for (const [at, answer] of answers.entries()) {
      expect(answer.status).toBe(200);
      const start = starts[at]!;
      expect((answer.body as { range: Range }).range).toEqual({ start, end: start + 10 });
    }
    expect(decodes.state.most).toBe(2);
    expect([...decodes.asked].sort()).toEqual(["0-10", "100-110", "200-210", "300-310", "400-410"]);

    // Drawn again: nothing is decoded.
    const again = await Promise.all(starts.map(get));
    expect(again.map((answer) => answer.status)).toEqual(starts.map(() => 200));
    expect(decodes.asked).toHaveLength(5);
  });

  it("does not start a window whose asker has gone", async () => {
    const decodes = held();
    const harness = await server({ overrides: { finePeaksOf: decodes.finePeaksOf } });
    const path = (start: number) => `/api/peaks/fine?start=${start}&end=${start + 10}`;
    const first = Promise.all([0, 100].map((start) => getJson(`${harness.url}${path(start)}`)));
    await sleep(100);
    expect(decodes.asked).toHaveLength(2);
    // Waits its turn behind the two, and hangs up before it comes.
    const gone = httpRequest({ host: "127.0.0.1", port: harness.port, path: path(200) });
    gone.on("error", () => {});
    gone.end();
    await sleep(100);
    gone.destroy();
    await sleep(100);
    await drain(decodes, first);
    const later = await drain(decodes, getJson(`${harness.url}${path(300)}`));
    expect(later.status).toBe(200);
    expect(decodes.asked).toEqual(expect.arrayContaining(["0-10", "100-110", "300-310"]));
    expect(decodes.asked).not.toContain("200-210");
  });
});
