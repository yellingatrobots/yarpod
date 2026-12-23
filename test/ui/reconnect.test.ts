// Drive the browser's stream and clock by hand. A 503 ends the stream;
// a broken connection leaves Firefox trying the same stream again.
import { fc, test } from "@fast-check/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { listen } from "../../src/ui/api.ts";
import { connectionStatus, withRetry } from "../../src/ui/connection.ts";
import { focusedAction } from "../../src/ui/keys.ts";

function page() {
  vi.useFakeTimers();
  const streams: Stream[] = [];
  class Stream {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;
    readyState: number = Stream.CONNECTING;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    constructor(url: string) {
      expect(url).toBe("/api/events");
      expect(streams.every((stream) => stream.readyState === Stream.CLOSED)).toBe(true);
      streams.push(this);
    }
    open() {
      this.readyState = Stream.OPEN;
      this.onopen?.();
    }
    message(data: object) {
      this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
    }
    close() {
      this.readyState = Stream.CLOSED;
    }
    fail(state: number) {
      this.readyState = state;
      this.onerror?.();
    }
  }
  vi.stubGlobal("EventSource", Stream);
  const refresh = vi.fn(async () => 6);
  const status = vi.fn();
  const job = vi.fn();
  const refreshJobs = vi.fn();
  const retry = listen(refresh, status, job, refreshJobs);
  return { streams, first: streams[0]!, refresh, status, job, refreshJobs, retry };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("names the missing updates and gives restart advice without declaring saves impossible", () => {
  vi.useFakeTimers();
  const banner = { hidden: true, classList: { toggle: vi.fn() } };
  const status = { textContent: "" };
  const retry = { hidden: true };
  const nodes: Record<string, object> = {
    "#connection": banner,
    "#status": status,
    "#retry": retry,
  };
  vi.stubGlobal("document", { querySelector: (selector: string) => nodes[selector] });
  vi.stubGlobal("window", { setTimeout });
  vi.stubGlobal("location", { origin: "http://127.0.0.1:4961" });
  const show = connectionStatus(29);
  const server = "the yarpod server for episode 29 at http://127.0.0.1:4961";
  for (const state of ["retrying", "stopped"] as const) {
    show(state);
    expect(banner.hidden).toBe(false);
    expect(retry.hidden).toBe(state !== "stopped");
    expect(status.textContent).toContain(`No live updates from ${server}.`);
    expect(status.textContent).toContain("Edits may not be saved.");
    expect(status.textContent).toContain(
      "If the server isn’t running, start yarpod again for this episode.",
    );
    expect(status.textContent).toContain(
      state === "retrying" ? "Retrying automatically" : "Try again or reload this page.",
    );
  }
  show("back");
  expect(status.textContent).toBe(`Live updates from ${server} are back.`);
  expect(retry.hidden).toBe(true);
  expect(banner.hidden).toBe(false);
  vi.advanceTimersByTime(4000);
  expect(banner.hidden).toBe(true);
});

it("leaves CONNECTING to the browser and replaces CLOSED only after a pause", () => {
  const { streams, first } = page();
  first.open();
  first.fail(EventSource.CONNECTING);
  vi.advanceTimersByTime(15_000);
  expect(streams).toHaveLength(1);
  expect(first.readyState).toBe(EventSource.CONNECTING);
  first.fail(EventSource.CLOSED);
  vi.advanceTimersByTime(4999);
  expect(streams).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(streams).toHaveLength(2);
});

test.prop([fc.array(fc.boolean(), { minLength: 24, maxLength: 24 })])(
  "leaves even an hour of browser retries alone after any mix of native retries and 503s",
  (closed) => {
    const { streams, status, retry, refreshJobs } = page();
    for (const fatal of closed) {
      const current = streams.at(-1)!;
      current.fail(fatal ? EventSource.CLOSED : EventSource.CONNECTING);
      retry(); // Pressing Y early must not bypass the pause or extend the deadline.
      vi.advanceTimersByTime(4999);
      expect(streams.at(-1)).toBe(current);
      expect(status).toHaveBeenLastCalledWith("retrying");
      vi.advanceTimersByTime(1);
      expect(streams.at(-1) !== current).toBe(fatal);
    }
    const current = streams.at(-1)!;
    current.fail(EventSource.CONNECTING);
    vi.advanceTimersByTime(3_600_000);
    expect(streams.at(-1)).toBe(current);
    expect(current.readyState).toBe(EventSource.CONNECTING);
    expect(status.mock.calls).toEqual([["retrying"]]);
    current.open();
    expect(status).toHaveBeenLastCalledWith("back");
    expect(refreshJobs).toHaveBeenCalledTimes(2);
  },
);

it("stops replacing refused streams and lets Y start a fresh run only once", () => {
  const { streams, first, status, retry } = page();
  const edit = vi.fn();
  const dispatch = withRetry(retry, edit);
  const key = focusedAction("y", {}, "page")!;
  first.fail(EventSource.CLOSED);
  vi.advanceTimersByTime(5000);
  for (let run = 0; run < 2; run++) {
    const firstReplacement = streams.length;
    for (let attempt = 1; attempt <= 24; attempt++) {
      streams.at(-1)!.fail(EventSource.CLOSED);
      retry();
      vi.advanceTimersByTime(5000);
      expect(streams).toHaveLength(firstReplacement + attempt);
      expect(status).toHaveBeenLastCalledWith("retrying");
    }
    streams.at(-1)!.fail(EventSource.CLOSED);
    expect(status).toHaveBeenLastCalledWith("stopped");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(streams).toHaveLength(firstReplacement + 24);
    dispatch(key, undefined, "y");
    dispatch(key, undefined, "y");
    expect(status).toHaveBeenLastCalledWith("retrying");
    expect(streams).toHaveLength(firstReplacement + 25);
  }
  expect(edit).not.toHaveBeenCalled();
  dispatch("select", "cut-1", "]");
  expect(edit).toHaveBeenCalledExactlyOnceWith("select", "cut-1", "]");
});

it("gives a late 503 its scheduled try, even if the pause crosses the deadline", () => {
  const { first, streams, status } = page();
  first.fail(EventSource.CLOSED);
  vi.advanceTimersByTime(5000);
  vi.advanceTimersByTime(119_999);
  streams[1]!.fail(EventSource.CLOSED);
  vi.advanceTimersByTime(5000);
  expect(streams).toHaveLength(3);
  expect(status.mock.calls).toEqual([["retrying"]]);
  streams[2]!.fail(EventSource.CLOSED);
  expect(status).toHaveBeenLastCalledWith("stopped");
  expect(vi.getTimerCount()).toBe(0);
});

it("uses the stream revision if the opening read leaves the page behind", async () => {
  const { first, refresh, refreshJobs } = page();
  first.open();
  first.fail(EventSource.CONNECTING);
  vi.clearAllMocks();
  const read = Promise.withResolvers<number>();
  refresh.mockImplementationOnce(() => read.promise);
  first.open();
  first.message({ type: "state", revision: 6 });
  expect(refresh.mock.calls).toEqual([[]]);
  read.resolve(5); // The read failed. The page still has revision 5.
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh.mock.calls).toEqual([[], [6]]);
  expect(refreshJobs).toHaveBeenCalledTimes(1);
});

it("does not retry a stale snapshot for a stream that has since closed", async () => {
  const { first, refresh } = page();
  first.open();
  first.message({ type: "state", revision: 7 });
  first.fail(EventSource.CLOSED);
  await vi.advanceTimersByTimeAsync(5000);
  expect(refresh.mock.calls).toEqual([[]]);
});

it("reads state and jobs once per recovery, then follows live changes", async () => {
  const { first, streams, status, refresh, refreshJobs, job } = page();
  first.open();
  expect(status).not.toHaveBeenCalled();
  // Before there is a stream, and when the first one opens: a job can end between the two.
  expect(refreshJobs).toHaveBeenCalledTimes(2);
  for (const failure of [EventSource.CONNECTING, EventSource.CLOSED]) {
    vi.clearAllMocks();
    streams.at(-1)!.fail(failure);
    vi.advanceTimersByTime(5000);
    const current = streams.at(-1)!;
    current.open();
    current.message({ type: "state", revision: 6 });
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh.mock.calls).toEqual([[]]);
    expect(refreshJobs).toHaveBeenCalledTimes(1);
    expect(status.mock.calls).toEqual([["retrying"], ["back"]]);
    current.message({ type: "state", revision: 7 });
    expect(refresh.mock.calls).toEqual([[], [7]]);
    const running = { type: "job", job: "new", kind: "render", state: "running" };
    current.message(running);
    expect(job).toHaveBeenCalledExactlyOnceWith(running);
    vi.advanceTimersByTime(120_000);
    expect(current.readyState).toBe(EventSource.OPEN);
  }
});

it("ignores callbacks already queued by a replaced stream", () => {
  const { streams, first, refresh, status, job, refreshJobs } = page();
  const message = first.onmessage!;
  const open = first.onopen!;
  const error = first.onerror!;
  first.fail(EventSource.CLOSED);
  vi.advanceTimersByTime(5000);
  streams[1]!.open();
  vi.clearAllMocks();
  message(new MessageEvent("message", { data: '{"type":"state","revision":4}' }));
  message(new MessageEvent("message", { data: '{"type":"job","job":"old"}' }));
  open();
  error();
  expect(refresh).not.toHaveBeenCalled();
  expect(job).not.toHaveBeenCalled();
  expect(refreshJobs).not.toHaveBeenCalled();
  expect(status).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(streams).toHaveLength(2);
});
