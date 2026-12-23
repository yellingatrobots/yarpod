// Goal: a listener hears of every accepted change and follows the final
// render from start to its end, good or bad.
// Method: a raw HTTP client reading the event stream, stand-in renderer.
import { afterEach, describe, expect, it } from "vitest";
import {
  cut,
  getJson,
  openEvents,
  postJson,
  startServer,
  type Harness,
  type HarnessOptions,
} from "./helpers.ts";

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

describe("events", () => {
  it("sends the revision on connecting and on every accepted change, and only then", async () => {
    const harness = await server();
    const events = await openEvents(harness);
    expect(await events.next()).toEqual({ type: "state", revision: 0 });

    const url = `${harness.url}/api/decisions`;
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: cut("a", 10, 20) }] });
    await postJson(url, { revision: 0, ops: [{ op: "remove", id: "a" }] }); // 409
    await postJson(url, { revision: 1, ops: [{ op: "remove", id: "show" }] }); // 422
    await postJson(url, { revision: 1, ops: [{ op: "remove", id: "a" }] });

    expect(await events.next()).toEqual({ type: "state", revision: 1 });
    expect(await events.next()).toEqual({ type: "state", revision: 2 });
    await expect(events.next()).rejects.toThrow("no event");
    events.close();
  });

  it("reports a final render as it runs and when it is done", async () => {
    const harness = await server({ showFrames: 100 });
    const events = await openEvents(harness);
    await events.next();

    const started = await postJson(`${harness.url}/api/render`, {});
    expect(started.status).toBe(200);
    expect(started.body).toEqual({ job: "render-1" });

    const job = { type: "job", job: "render-1", kind: "render" };
    expect(await events.next()).toEqual({ ...job, state: "running", progress: 0 });
    expect(await events.next()).toEqual({ ...job, state: "running", progress: 0.5 });
    expect(await events.next()).toEqual({ ...job, state: "running", progress: 1 });
    const done = await events.next();
    expect(done).toMatchObject({ ...job, state: "done", result: { revision: 0 } });
    expect(harness.calls.finals).toHaveLength(1);
    expect(harness.calls.finals[0]!.timeline.frames).toBe(100);
    expect(done.result.path).toBe(harness.calls.finals[0]!.outPath);
    expect(done.result.path).toMatch(/episode-99-revision-0\.mov$/);

    // A listener that connects afterwards is not told of it as if it ended now: the list has it.
    const late = await openEvents(harness);
    expect(await late.next()).toEqual({ type: "state", revision: 0 });
    await expect(late.next()).rejects.toThrow("no event");
    expect((await getJson(`${harness.url}/api/jobs`)).body).toEqual([
      { ...done, time: expect.stringMatching(/^2026-12-16T/) },
    ]);
    events.close();
    late.close();
  });

  it("reports a failed render with its message, and renders one at a time", async () => {
    let fail: (error: Error) => void = () => {};
    let called: () => void = () => {};
    const rendering = new Promise<void>((resolve) => (called = resolve));
    const harness = await server({
      overrides: {
        renderFinal: () =>
          new Promise<void>((_done, refuse) => {
            fail = refuse;
            called();
          }),
      },
    });
    const events = await openEvents(harness);
    await events.next();

    expect((await postJson(`${harness.url}/api/render`, {})).body).toEqual({ job: "render-1" });
    const second = await postJson(`${harness.url}/api/render`, {});
    expect(second.status).toBe(409);
    expect(second.body).toEqual({ error: "render-1 is still running" });
    expect((await getJson(`${harness.url}/api/render`)).status).toBe(405);

    expect(await events.next()).toMatchObject({ job: "render-1", state: "running" });
    // The job is announced before the renderer is called: failing it earlier fails nothing.
    await rendering;
    fail(new Error("ffmpeg exited with 1"));
    expect(await events.next()).toEqual({
      type: "job",
      job: "render-1",
      kind: "render",
      state: "failed",
      message: "ffmpeg exited with 1",
    });
    expect(harness.calls.log.join("\n")).toContain("render-1 failed");

    // The failure frees the renderer for the next try.
    expect((await postJson(`${harness.url}/api/render`, {})).body).toEqual({ job: "render-2" });
    events.close();
  });
});
