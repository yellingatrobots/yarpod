import type { Decision } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { Jobs } from "../../src/ui/jobs.ts";
import { browser } from "../ui/host.js";
import { desk } from "./ui-desk.ts";
import { instance } from "./ui-wasm.ts";

const clock = instance();
export const elapsed = (ms: number) => clock.probe<string>({ Recorded: { ms } });
interface Owner {
  id: string;
  label: string;
}
interface Actions {
  draw(): void;
  pause(): void;
  now?(): number;
  devices?(): Promise<unknown>;
  apply(s: State): void;
  notify(message: string): void;
}
type Work = Pick<Jobs, "start" | "subscribe">;
type Change = (url: string, method: string) => Promise<State>;
interface Event {
  msg: string;
  key?: string;
  value?: string;
  ok?: boolean;
  disconnected?: boolean;
}

// Translate a recorder effect to the same stand-in used by the original
// tests. Keep the operation and its generation in the editor, not in JS.
function session(
  jobs: Work,
  actions: Actions,
  change?: Change,
  picker?: { selected(): Decision; state(): State },
) {
  const run = desk(),
    host = browser(Object.assign(new EventTarget(), { pause: actions.pause }));
  let current: ReturnType<typeof run>["recorder"] | undefined;
  function send(
    key: string,
    event: Event = { msg: "" },
    extra = {},
    answer?: unknown,
  ): Promise<void> {
    const result = run(picker ? "mic" : "recorder", key, { event, ...extra });
    const mic = (current = result.recorder);
    if (result.note !== null) actions.notify(result.note);
    if (mic.applied) actions.apply(answer as State);
    const finish = () => {
      void send("ended", undefined, { n: mic.session });
    };
    if (picker) {
      document.querySelector<HTMLElement>("#voice")!.innerHTML = mic.html;
      if (mic.ready) {
        const select = document.querySelector<HTMLSelectElement>("#voice select")!;
        select.onchange = () => send("pick", { msg: "", value: select.value });
        document.querySelector<HTMLButtonElement>("#record")!.onclick = () =>
          send("start", { msg: "", key: picker.selected().id });
      }
    } else actions.draw();
    let pending = Promise.resolve();
    for (const ask of result.asks) {
      if ("After" in ask) continue; // no page tick or notice expiry in this fixture
      if (!("Host" in ask)) throw Error("Unexpected recorder effect " + JSON.stringify(ask));
      const { name, body, then } = ask.Host;
      const req = JSON.parse(body);
      function reply(value: unknown) {
        return send("reply", { msg: then, value: JSON.stringify(value) }, {}, value);
      }
      function failed(error: Error) {
        return send("reply", {
          msg: then,
          value: error.message,
          ok: false,
          disconnected: error instanceof TypeError || error instanceof DOMException,
        });
      }
      if (name === "recordingTime") {
        jobs.subscribe(event.value!, finish);
        pending = reply({ now: actions.now!(), age: eventAge });
      } else if (name === "now") pending = reply(actions.now?.() ?? host.now());
      else if (name === "fetch" && then === "voice:start")
        pending = jobs
          .start("voice-over", req.url, JSON.parse(req.body), { slot: mic.owner, finish })
          .then((job) => reply({ job }), failed);
      else if (name === "fetch" && then === "voice:devices" && actions.devices)
        pending = actions.devices().then(reply, failed);
      else if (name === "fetch" && change)
        pending = change(req.url, req.method || "POST").then(reply, failed);
      else if (name === "fetch") pending = host.fetch(req).then(reply, failed);
      else host[name](req);
    }
    return pending;
  }
  let eventAge = 0;
  if (picker)
    void send("open", undefined, { state: { ...picker.state(), decisions: [picker.selected()] } });
  return {
    draw: () => send("draw"),
    start: (d: Decision, name: string | null) =>
      send("start", { msg: "", key: d.id, value: name ?? "" }),
    stop: () => send("stop"),
    remove: (d: Decision) => send("remove", { msg: "", key: d.id }),
    adopt: (owner: Owner, job: string, age: number) => {
      eventAge = age;
      return send("adopt", { msg: "", key: owner.id, value: job });
    },
    get operation() {
      return current?.phase
        ? { phase: current.phase, owner: { id: current.owner }, since: current.since ?? undefined }
        : undefined;
    },
  };
}
export function recorder(jobs: Work, actions: Actions, change: Change) {
  return session(jobs, actions, change);
}
export function voiceOver(jobs: Work, actions: Actions & { selected(): Decision; state(): State }) {
  return session(jobs, actions, undefined, actions);
}
