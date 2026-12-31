import { instance } from "./ui-wasm.ts";
import type { Decision } from "../../src/core/types.ts";
import type { Preferences } from "../../src/core/editor.ts";
import type { Range } from "../../src/core/time.ts";
import type { State } from "../../src/ui/timeline.ts";
import { browser } from "../ui/host.js";

interface Answer {
  asks: ({ Host: { name: string; body: string; then: string } } | { After: object })[];
  frame: number;
  rate: number;
  looping: boolean;
  state: State;
  without: string;
  pass: { mode: string; cut: Decision; span: Range; edges: Range } | null;
  mode: string;
  was: boolean;
  note: string | null;
  problem: string | null;
}
interface Actions {
  show(): State;
  selected(): Decision;
  changed(): void;
  notify(message: string): void;
  places: { preferences: Preferences };
}

// A fresh instance per stand-in page. The only clock is the test's tick().
export function player(video: HTMLVideoElement, initial: State, report: (s: string) => void) {
  const host = browser(video);
  let value: Answer;
  const wasm = instance();
  let actions: Actions | undefined;
  function send(op: string, facts = {}): Promise<void> {
    const last = value;
    value = wasm.event<Answer>({ op, ...facts });
    if (value.note !== null) actions?.notify(value.note);
    if (value.problem !== null) report(value.problem);
    if (last && (last.pass?.mode !== value.pass?.mode || last.without !== value.without))
      actions?.changed();
    let pending = Promise.resolve();
    for (const ask of value.asks) {
      if ("After" in ask) continue; // the test observes notices, not their expiry
      const { name, body, then } = ask.Host;
      if (name === "frame") continue; // reach() supplies this
      const run = async () => {
        let answer;
        try {
          answer = await host[name](JSON.parse(body));
        } catch (error) {
          if (!then || !(error instanceof Error)) throw error;
          return send("reply", { event: { msg: then, ok: false, value: error.message } });
        }
        if (then) return send("reply", { event: { msg: then, value: JSON.stringify(answer) } });
      };
      const task = run();
      if (then.startsWith("restored:")) pending = task;
    }
    return pending;
  }
  send("open", { state: initial });
  return {
    frame: () => value.frame,
    get state() {
      return { ...value.state, without: value.without || undefined };
    },
    get rate() {
      return value.rate;
    },
    get looping() {
      return value.looping;
    },
    tick(stamp: number) {
      send("reply", {
        event: {
          msg: "tick",
          value: JSON.stringify({ stamp, time: video.currentTime, ended: video.ended }),
        },
      });
    },
    play(n = 1) {
      send("play", { n });
    },
    pause() {
      send("pause");
    },
    toggle() {
      send("toggle");
    },
    seek(n: number, span?: Range) {
      send("seek", { n, span });
    },
    audition(span: Range, repeat: boolean, stop = false) {
      send("audition", { span, repeat, stop });
    },
    stopRepeating() {
      send("stopRepeating");
    },
    bind(a: Actions) {
      actions = a;
      const selected = () => a.selected().id;
      send("bind", { selected: selected(), preferences: a.places.preferences });
      return {
        get pass() {
          return value.pass;
        },
        get mode() {
          return value.mode || undefined;
        },
        play(mode: string, repeat = value.looping) {
          return send(mode, { selected: selected(), repeat });
        },
        transition(repeat = value.looping) {
          send("transition", { selected: selected(), repeat });
        },
        revise(kept: boolean) {
          send("revise", { selected: selected(), state: a.show(), repeat: kept });
        },
        leave() {
          send("leave");
          return value.was;
        },
        seek(n: number) {
          send("move", { n });
        },
        step(n: number) {
          send("step", { n });
        },
        reverse(n: number) {
          send("reverse", { n });
        },
        hear(span: Range) {
          send("hear", { span });
        },
      };
    },
  };
}
export function listening(preview: ReturnType<typeof player>, actions: Actions) {
  return preview.bind(actions);
}
