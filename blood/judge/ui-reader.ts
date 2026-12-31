import { browser } from "../ui/host.js";
import type { Casts } from "../../src/ui/cast.ts";
import { instance } from "./ui-wasm.ts";

const pure = instance();
export const { READS_MAX, READ_AGAIN_MS, POLL_TICKS } =
  pure.probe<Record<string, number>>("Constants");
export function castLine(prompt: string, group: keyof Casts, casts: Casts) {
  return pure.probe<string>({ Cast: { prompt, group, casts } });
}
export function elapsed(since: string, now: number) {
  return pure.probe<string>({ Elapsed: { start: Date.parse(since), now } });
}
export function staleNotice({ what, stale }: { what: string; stale?: string }) {
  return pure.probe<string>({ Warning: { what: String(what), stale: stale ?? null } });
}
interface Plan {
  read: boolean;
  retry: number;
  clock: boolean | null;
  changed: boolean;
  pending: boolean;
  stale: string | null;
  notice: string | null;
}
// JavaScript owns the stand-ins and listener callbacks, just as the browser
// owns its handles. Only Blood decides when to read, retry, tick or publish.
export function reader<T>({
  url,
  what,
  empty,
  busy,
  notify,
}: {
  url: string;
  what: string;
  empty: T;
  busy: (list: T) => boolean;
  notify: (message: string) => void;
}) {
  const wasm = instance();
  const host = browser(new EventTarget());
  const ms = wasm.probe<number>({ Deadline: { url } });
  let list = empty,
    stale: string | undefined,
    clock: number | undefined;
  let reading: PromiseWithResolvers<void> | undefined;
  const listeners: (() => void)[] = [];
  function tell() {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        console.error(error);
        notify(`Showing ${what.toLowerCase()}: ${error.message}`);
      }
    }
  }
  function send(event: unknown) {
    const plan = wasm.probe<Plan>({ Read: { what, event } });
    stale = plan.stale ?? undefined;
    if (plan.clock === true) clock = window.setInterval(() => send("Tick"), 1000);
    if (plan.clock === false) clearInterval(clock);
    if (plan.notice !== null) notify(plan.notice);
    if (plan.changed) tell();
    if (plan.retry) setTimeout(() => send("Retry"), plan.retry);
    if (plan.read) {
      reading ??= Promise.withResolvers<void>();
      (host.fetch({ url, ms }) as Promise<T>).then(
        (next) => {
          list = next;
          send({ Received: { busy: busy(list) } });
        },
        (error) => {
          if (!(error instanceof Error)) throw error;
          send({ Failed: { reason: error.message } });
        },
      );
    }
    if (!plan.pending) {
      reading?.resolve();
      reading = undefined;
    }
  }
  function refresh() {
    send("Refresh");
    if (!reading) throw Error("Read was not started");
    return reading.promise;
  }
  document.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest(`[data-read="${what}"]`)) void refresh();
  });
  return {
    what,
    refresh,
    tell,
    get list() {
      return list;
    },
    get stale() {
      return stale;
    },
    changed(listener: () => void) {
      listeners.push(listener);
    },
  };
}
