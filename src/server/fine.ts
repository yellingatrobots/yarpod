/**
 * Fine peaks as they are handed out: a window is decoded once however many
 * ask for it, a few windows at a time, and the last few are kept. Zooming and
 * dragging ask for many windows in quick succession and drop most of them;
 * each decode is two ffmpeg processes a part, and playback needs the machine.
 *
 * A window is in one of three places, or none: kept (decoded), decoding, or
 * waiting its turn. One that is waiting when its last asker goes is dropped
 * and never decoded. One that is decoding runs to its end and is kept.
 */
import { assert } from "../core/assert.ts";
import type { Range } from "../core/time.ts";
import { RequestError } from "./ops.ts";

/** Windows decoded at once. Two is the in and the out of the cut being tuned. */
export const FINE_DECODES_MAX = 2;
/** Windows kept. At most 2880 frames each, some 400 kB of numbers: a few megabytes in all. */
export const FINE_KEPT_MAX = 8;
/** Windows waiting. An interface asks for a handful; past this something is wrong with it. */
export const FINE_WAITING_MAX = 32;

export interface FineWindows<T> {
  /**
   * What `measure` makes of `window`. `gone` aborts when the asker no longer
   * waits for it. Fails with what the decode failed with, and with a
   * `RequestError` of 503 when the asker went before the window's turn came
   * or too many windows are waiting.
   */
  of(window: Range, gone: AbortSignal): Promise<T>;
}

interface Waiting<T> {
  readonly window: Range;
  /** Askers that have not gone. Never zero while the window waits. */
  askers: number;
  readonly promise: Promise<T>;
  readonly resolve: (value: Promise<T>) => void;
  readonly reject: (error: Error) => void;
}

function notWaitedFor(window: Range): RequestError {
  return new RequestError(503, `nobody waits for [${window.start}, ${window.end}) any more`);
}

export function createFineWindows<T>(measure: (window: Range) => Promise<T>): FineWindows<T> {
  /** By window, the one asked for longest ago first. */
  const kept = new Map<string, T>();
  const decoding = new Map<string, Promise<T>>();
  /** By window, in the order they came. Empty unless as many decode as may. */
  const waiting = new Map<string, Waiting<T>>();

  function keep(key: string, value: T): void {
    kept.delete(key);
    kept.set(key, value);
    if (kept.size <= FINE_KEPT_MAX) return;
    const oldest = kept.keys().next();
    assert(oldest.done !== true, "nothing is kept, yet too much is");
    kept.delete(oldest.value);
    assert(kept.size === FINE_KEPT_MAX, `${kept.size} windows are kept`);
  }

  function start(key: string, window: Range): Promise<T> {
    assert(decoding.size < FINE_DECODES_MAX, `${decoding.size} windows decode already`);
    assert(!decoding.has(key), `window ${key} decodes already`);
    // The executor also takes a `measure` that throws before it returns.
    const decoded = new Promise<T>((resolve) => resolve(measure(window)))
      .then((value) => {
        keep(key, value);
        return value;
      })
      .finally(() => {
        decoding.delete(key);
        startWaiting();
      });
    decoding.set(key, decoded);
    return decoded;
  }

  function startWaiting(): void {
    while (decoding.size < FINE_DECODES_MAX) {
      const first = waiting.entries().next();
      if (first.done === true) return;
      const [key, turn] = first.value;
      waiting.delete(key);
      assert(turn.askers > 0, `window ${key} waited with nobody asking`);
      turn.resolve(start(key, turn.window));
    }
  }

  function wait(key: string, window: Range, gone: AbortSignal): Promise<T> {
    let turn = waiting.get(key);
    if (turn === undefined) {
      if (waiting.size >= FINE_WAITING_MAX) {
        throw new RequestError(503, `${waiting.size} windows of fine peaks are waiting already`);
      }
      turn = { window, askers: 0, ...Promise.withResolvers<T>() };
      waiting.set(key, turn);
    }
    turn.askers += 1;
    const joined = turn;
    const leave = (): void => {
      // Started since, or dropped and asked for anew: then it is not this asker's to drop.
      if (waiting.get(key) !== joined) return;
      joined.askers -= 1;
      if (joined.askers > 0) return;
      waiting.delete(key);
      joined.reject(notWaitedFor(window));
    };
    gone.addEventListener("abort", leave, { once: true });
    return joined.promise;
  }

  return {
    of(window, gone) {
      if (gone.aborted) return Promise.reject(notWaitedFor(window));
      const key = `${window.start}-${window.end}`;
      if (kept.has(key)) {
        const value = kept.get(key) as T;
        keep(key, value);
        return Promise.resolve(value);
      }
      const decoded = decoding.get(key);
      if (decoded !== undefined) return decoded;
      if (decoding.size < FINE_DECODES_MAX) {
        assert(waiting.size === 0, "a window waits while fewer decode than may");
        return start(key, window);
      }
      try {
        return wait(key, window, gone);
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}
