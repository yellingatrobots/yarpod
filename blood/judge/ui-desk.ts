// The original tests supply DOM handles, EventSource, promises and a clock.
// This adapter translates the public calls and effects of those components;
// there is no template, timeline playback or real server in these tests.
import type { Place, Preferences } from "../../src/core/editor.ts";
import type { Connection, Job } from "../../src/ui/api.ts";
import { show } from "../../test/ui/stage.ts";
import { browser, eventStreams } from "../ui/host.js";
import { instance } from "./ui-wasm.ts";

type Effect =
  | { Host: { name: string; body: string; then: string } }
  | { After: { ms: number; then: string } }
  | { Reflect: { selector: string; name: string; value: string } }
  | { Focus: { selector: string } };
interface Result {
  recorder: {
    phase: string;
    owner: string;
    since: number | null;
    session: number;
    html: string;
    applied: boolean;
    ready: boolean;
  };
  asks: Effect[];
  edit: import("../../src/core/types.ts").Decision | null;
  voice: {
    base: import("../../src/core/types.ts").Decision;
    take: import("../../src/core/types.ts").VoiceOver;
  } | null;
  part: string;
  note: string | null;
  status: Connection | null;
  job: Job | null;
  revision: number | null;
  place: Place;
  selections: number;
  dismissed: boolean;
}
type Event = { msg: string; value?: string; ok?: boolean; checked?: boolean; x?: number };
export function desk() {
  const wasm = instance();
  return (op: string, key = "", facts = {}) =>
    wasm.probe<Result>({ Desk: { cmd: { op, key, ...facts } } });
}
export function project(ask: Effect) {
  if ("Focus" in ask) {
    document.querySelector<HTMLElement>(ask.Focus.selector)?.focus();
    return;
  }
  if (!("Reflect" in ask)) throw Error("Not a page projection: " + JSON.stringify(ask));
  const { selector, name, value } = ask.Reflect;
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) return;
  if (name.startsWith(".class.")) node.classList.toggle(name.slice(7), value === "true");
  else if (name.startsWith("."))
    Reflect.set(
      node,
      name.slice(1),
      [".hidden", ".disabled", ".open"].includes(name) ? value === "true" : value,
    );
  else if (node.setAttribute) node.setAttribute(name, value);
  else Reflect.set(node, name, value);
}
export const { STEP_MS } = instance().probe<{ STEP_MS: number }>("Constants");
export function places(
  initial: Place,
  notify: (message: string) => void,
  post: (url: string, body: object) => Promise<unknown>,
) {
  const run = desk();
  let result = run("place", "initial", { place: initial });
  let pending = Promise.resolve();
  function send(key: string, event: Event = { msg: "" }, extra = {}) {
    result = run("place", key, { event, ...extra });
    if (result.note !== null) notify(result.note);
    for (const ask of result.asks) {
      if ("After" in ask) {
        const { then, ms } = ask.After;
        setTimeout(() => send("reply", { msg: then }), ms);
      } else if ("Host" in ask && ask.Host.name === "fetch") {
        const { then, body } = ask.Host;
        const request = JSON.parse(body);
        pending = post(request.url, JSON.parse(request.body)).then(
          () => send("reply", { msg: then }),
          (error) => send("reply", { msg: then, ok: false, value: error.message }),
        );
      } else throw Error("Unexpected place effect " + JSON.stringify(ask));
    }
  }
  window.addEventListener("pagehide", () => send("reply", { msg: "pagehide" }));
  return {
    get preferences() {
      return result.place.preferences;
    },
    select(value: string) {
      send("select", { msg: "", value });
    },
    changing() {
      const n = result.selections;
      return (value: string) => send("changed", { msg: "", value }, { n });
    },
    mark(marks: Place["marks"]) {
      send("mark", undefined, { json: JSON.stringify(marks) });
    },
    look(at: Partial<Pick<Place, "view" | "script" | "panel">>) {
      send("look", undefined, { json: JSON.stringify({ ...result.place, ...at }) });
    },
    prefer<K extends keyof Preferences>(key: K, value: Preferences[K]) {
      send(
        "prefer",
        { msg: "", key, value: JSON.stringify(value) },
        { json: JSON.stringify({ ...result.place.preferences, [key]: value }) },
      );
    },
    flush() {
      send("flush");
      return pending;
    },
  };
}
export function listen(
  refresh: (revision?: number) => Promise<number>,
  status: (state: Connection) => void,
  job: (event: Job) => void,
  refreshJobs: () => void,
) {
  const connect = eventStreams(),
    run = desk();
  function send(event: Event, op = "stream") {
    const result = run(op, "", { event });
    if (result.status !== null) status(result.status);
    if (result.job !== null) job(result.job);
    if (result.revision !== null) void refresh(result.revision);
    for (const ask of result.asks) {
      if ("After" in ask) {
        const { ms, then } = ask.After;
        if (!then.startsWith("connection:hide:")) setTimeout(() => send({ msg: then }), ms);
      } else if ("Host" in ask) {
        const { name, body, then } = ask.Host;
        if (name === "events") connect(JSON.parse(body).url, send);
        else if (name === "now") send({ msg: then, value: String(performance.now()) });
        else if (then.startsWith("snapshot:"))
          void refresh()?.then((value) => send({ msg: then, value: String(value) }));
        // The reference's refreshJobs callback reads jobs, ledger and balance as a group.
        else if (then === "jobs") refreshJobs();
        else if (then !== "ledger" && then !== "balance")
          throw Error("Unexpected stream request " + then);
      } else throw Error("Unexpected stream effect " + JSON.stringify(ask));
    }
  }
  send({ msg: "" }, "start");
  return () => send({ msg: "" }, "retry");
}
export function connectionStatus(n: number) {
  const run = desk();
  function show(key: string, event: Event) {
    for (const ask of run("banner", key, { n, event }).asks) {
      if ("After" in ask) setTimeout(() => show("", { msg: ask.After.then }), ask.After.ms);
      else project(ask);
    }
  }
  return (state: Connection) => show(state, { msg: "", value: location.origin });
}
export function withRetry(
  retry: () => void,
  edit: (action: string, id?: string, key?: string) => void,
) {
  return (action: string, id?: string, key?: string) =>
    action === "retry" ? retry() : edit(action, id, key);
}
const overlays = new WeakMap<Document, () => boolean>();
export function dismissOverlay() {
  return overlays.get(document)!();
}
export function jobs(notify: (message: string) => void) {
  const run = desk(),
    host = browser(new EventTarget());
  let pending = Promise.resolve();
  function send(key: string, extra = {}) {
    const result = run("jobs", key, extra);
    if (result.note !== null) notify(result.note);
    for (const ask of result.asks) {
      if ("After" in ask) continue; // This page has no place keeper or notice timer.
      if ("Host" in ask) {
        const { name, body, then } = ask.Host;
        pending = host[name](JSON.parse(body)).then(
          (value: unknown) => {
            send("reply", { event: { msg: then, value: JSON.stringify(value) } });
          },
          (e: Error) => {
            send("reply", { event: { msg: then, ok: false, value: e.message } });
          },
        );
      } else project(ask);
    }
    return result;
  }
  send("", { state: show });
  for (const name of ["render", "save"])
    document.querySelector<HTMLButtonElement>("#" + name)!.onclick = () => {
      send(name);
      return pending;
    };
  document.querySelector<HTMLButtonElement>("#render-error button")!.onclick = () =>
    send("close-error");
  overlays.set(
    document,
    () =>
      send("dismiss", {
        event: {
          msg: "",
          checked: document.querySelector<HTMLDetailsElement>("#track-menu")!.open,
        },
      }).dismissed,
  );
  return {
    receive(job: Job) {
      send("receive", { json: JSON.stringify(job) });
    },
  };
}
