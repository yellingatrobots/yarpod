// Goal: fine windows are decoded at most two at once and in the order they came, once each
// however many ask; the last few are kept and a failure is not; a window is dropped unstarted
// when its last asker goes, and only then.
// Method: a stand-in decode that ends when the test says so, and askers that leave by a signal.
import { describe, expect, it } from "vitest";
import { range, type Range } from "../../src/core/time.ts";
import {
  FINE_DECODES_MAX,
  FINE_KEPT_MAX,
  FINE_WAITING_MAX,
  createFineWindows,
} from "../../src/server/fine.ts";
import { RequestError } from "../../src/server/ops.ts";

const here = new AbortController().signal;
const windowAt = (start: number): Range => range(start, start + 10);

/** Decodes that end when told to, by the start of their window. */
function standIn() {
  const started: number[] = [];
  const ends = new Map<number, { resolve: (value: string) => void; reject: (e: Error) => void }>();
  const windows = createFineWindows<string>((window) => {
    started.push(window.start);
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    ends.set(window.start, { resolve, reject });
    return promise;
  });
  return {
    started,
    windows,
    ask: (start: number, gone: AbortSignal = here) => windows.of(windowAt(start), gone),
    end: (start: number) => ends.get(start)!.resolve(`peaks of ${start}`),
    fail: (start: number) => ends.get(start)!.reject(new Error(`short sound: /take/${start}`)),
  };
}

/** Long enough for every settled promise's reactions to have run. */
const settle = () => new Promise<void>((done) => setImmediate(done));

async function statusOf(asked: Promise<unknown>): Promise<number> {
  const error: unknown = await asked.then(
    () => expect.unreachable("the window was answered"),
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(RequestError);
  return (error as RequestError).status;
}

describe("fine windows", () => {
  it("decode two at once, the others in the order they came", async () => {
    expect(FINE_DECODES_MAX).toBe(2);
    const { started, ask, end } = standIn();
    const asked = [0, 100, 200, 300, 400].map((start) => ask(start));
    expect(started).toEqual([0, 100]);
    end(100);
    await settle();
    expect(started).toEqual([0, 100, 200]);
    end(0);
    end(200);
    await settle();
    expect(started).toEqual([0, 100, 200, 300, 400]);
    end(300);
    end(400);
    expect(await Promise.all(asked)).toEqual([0, 100, 200, 300, 400].map((s) => `peaks of ${s}`));
  });

  it("decode a window once for all who ask, decoding or waiting, and keep it", async () => {
    const { started, ask, end } = standIn();
    const asked = [ask(0), ask(0), ask(100), ask(200), ask(200), ask(0)];
    expect(started).toEqual([0, 100]);
    for (const start of [0, 100]) end(start);
    await settle();
    end(200);
    expect(await Promise.all(asked)).toEqual([0, 0, 100, 200, 200, 0].map((s) => `peaks of ${s}`));
    expect(started).toEqual([0, 100, 200]);
    expect(await ask(100)).toBe("peaks of 100");
    expect(started).toEqual([0, 100, 200]);
  });

  it("keep the last few asked for, and no failure", async () => {
    const { started, ask, end, fail } = standIn();
    for (let at = 0; at <= FINE_KEPT_MAX; at += 1) {
      const asked = ask(at);
      end(at);
      await asked;
      // Asked for again each time, window 0 is never the one asked for longest ago.
      await ask(0);
    }
    const before = started.length;
    expect(before).toBe(FINE_KEPT_MAX + 1);
    await ask(0);
    await ask(FINE_KEPT_MAX);
    expect(started).toHaveLength(before);
    // Window 1 was the one let go.
    const again = ask(1);
    expect(started).toHaveLength(before + 1);
    end(1);
    await again;

    const failing = ask(5000);
    fail(5000);
    await expect(failing).rejects.toThrow("short sound: /take/5000");
    const retried = ask(5000);
    expect(started.filter((start) => start === 5000)).toHaveLength(2);
    end(5000);
    expect(await retried).toBe("peaks of 5000");
  });

  it("drop a waiting window when its last asker goes, and start what follows", async () => {
    const { started, ask, end } = standIn();
    const first = [ask(0), ask(100)];
    const one = new AbortController();
    const other = new AbortController();
    const alone = ask(200, one.signal);
    const shared = [ask(300, one.signal), ask(300, other.signal)];
    const last = ask(400);
    one.abort();
    expect(await statusOf(alone)).toBe(503);
    end(0);
    end(100);
    await Promise.all(first);
    await settle();
    // 200 was not started; 300 still has an asker.
    expect(started).toEqual([0, 100, 300, 400]);
    end(300);
    end(400);
    expect(await Promise.all([...shared, last])).toEqual(
      [300, 300, 400].map((s) => `peaks of ${s}`),
    );
    // Going after the window has started changes nothing.
    other.abort();
    expect(await ask(300)).toBe("peaks of 300");
  });

  it("start nothing for an asker that has gone already, and refuse a wait that is too long", async () => {
    const { started, ask, end } = standIn();
    const gone = new AbortController();
    gone.abort();
    expect(await statusOf(ask(0, gone.signal))).toBe(503);
    expect(started).toEqual([]);

    const asked = [ask(0), ask(1)];
    for (let at = 0; at < FINE_WAITING_MAX; at += 1) asked.push(ask(100 + at));
    expect(await statusOf(ask(9000))).toBe(503);
    // One already waiting is joined, not refused.
    asked.push(ask(100));
    for (let turn = 0; turn < FINE_WAITING_MAX + 2; turn += 1) {
      for (const start of started) end(start);
      await settle();
    }
    expect(await Promise.all(asked)).toHaveLength(FINE_WAITING_MAX + 3);
    expect(started).not.toContain(9000);
    expect(started).toHaveLength(FINE_WAITING_MAX + 2);
  });
});
