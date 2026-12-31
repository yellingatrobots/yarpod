import type { Decision } from "../../src/core/types.ts";
import type { Job, Lesson, Model } from "../../src/ui/api.ts";
import type { Jobs } from "../../src/ui/jobs.ts";
import { instance } from "./ui-wasm.ts";

const pure = instance();
export const deviceId = (devices: unknown[], name: string | null) =>
  pure.probe<string>({ Device: { devices, name } });
export const description = (decision: Decision) =>
  pure.probe<string>({ Description: { decision } });
export const lessonBody = (result: Lesson) => pure.probe<string>({ Lesson: { result } });
export const credited = (value: number) => pure.probe<string>({ Credited: { value } });
export const dollars = (value: number, ledger: object) =>
  pure.probe<string>({ Dollars: { value, ledger } });
export const afterCost = (price: number | null, left?: number) =>
  pure.probe<{ words: string; isShort: boolean } | null>({ Cost: { price, left: left ?? null } });
export const price = (model: Model, seconds: number) =>
  pure.probe<number | null>({ Price: { model, seconds } });
export function cheapest(models: Model[], seconds: number) {
  const index = pure.probe<number | null>({ Cheapest: { models, seconds } });
  return index === null ? undefined : models[index];
}

// Keep the event objects and callbacks supplied by the test. The Blood
// job book decides whether a list or stream event replaces what was there.
interface Entry {
  changed: boolean;
  terminal: boolean;
  slot: string;
  time: string;
}
type Finish = (event: Job) => void;
export function jobBook() {
  const wasm = instance(),
    latest = new Map<string, Job>(),
    listeners = new Map<string, Finish>();
  function update(id: string, event: Job | null, snapshot = false) {
    const entry = wasm.probe<Entry | null>({ Entry: { id, event, snapshot } });
    if (!entry) return false;
    const current = (entry.changed ? event : latest.get(id))!;
    const about = {
      ...(entry.slot && { slot: entry.slot }),
      ...(entry.time !== "9" && { time: entry.time }),
    };
    latest.set(id, { ...current, ...about });
    if (entry.terminal) {
      const finish = listeners.get(id);
      listeners.delete(id);
      finish?.(current);
    }
    return entry.changed;
  }
  return {
    latest,
    receive: (event: Job, snapshot = false) => update(event.job, event, snapshot),
    subscribe(id: string, finish: Finish) {
      listeners.set(id, finish);
      update(id, null);
    },
  };
}
interface Status {
  token: number | null;
  changed: string | null;
  asks: { Host: { name: string; body: string } }[];
}
export function finalizer(jobs: Pick<Jobs, "start" | "subscribe">, changed: (id: string) => void) {
  const wasm = instance();
  function run<T>(op: string, facts: object) {
    return wasm.probe<T>({ Final: { cmd: { op, ...facts } } });
  }
  function send(op: string, facts: object) {
    const result = run<Status>(op, facts);
    if (result.changed !== null) changed(result.changed);
    return result;
  }
  const finish = (token: number) => (event: Job) => {
    send("finish", { token, event });
  };
  return {
    view: (decision: Decision) => run<string>("view", { decision }),
    observe: (event: Job) => run<boolean>("observe", { event }),
    adopt(decision: Decision, job: string) {
      const { token } = send("begin", { decision, job });
      if (token !== null) jobs.subscribe(job, finish(token));
    },
    async start(decision: Decision) {
      const { asks, token } = send("begin", { decision });
      if (token === null) return;
      for (const {
        Host: { name, body },
      } of asks) {
        if (name !== "fetch") throw Error("Unexpected Finalize effect: " + name);
        const request = JSON.parse(body);
        try {
          await jobs.start("finalize", request.url, JSON.parse(request.body), {
            slot: decision.id,
            finish: finish(token),
          });
        } catch (e) {
          send("error", { token, why: e instanceof Error ? e.message : String(e) });
        }
      }
    },
  };
}
