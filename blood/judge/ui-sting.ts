// The original row supplies a preview clock, a saved projection, and a
// promise for the next save. Wasm decides which bumper and whether to write.
import type { Decision, SegmentDecision } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { Range } from "../../src/core/time.ts";
import { instance } from "./ui-wasm.ts";

interface Row {
  edit: SegmentDecision | null;
  message: string | null;
  frames: number;
  pending: boolean;
  asks: { After: { ms: number; then: string } }[];
}
interface Actions {
  preview: { state: State; frame(): number };
  state(): State;
  selected(): Decision;
  busy(): boolean;
  notify(message: string): void;
  save(next: SegmentDecision): Promise<Decision | "busy" | undefined>;
}
function stage() {
  const wasm = instance();
  return <T = Row>(op: string, state: State, selection?: Decision, facts = {}) =>
    wasm.probe<T>({ Sting: { cmd: { op, state, selected: selection?.id, ...facts } } });
}
const ask = stage();
export const inspector = (s: State, d: Decision) => ask<string>("view", s, d);
export const tracks = (s: State) => ({
  music: ask<{ decision: string | null; out: Range; label: string }[]>("music", s),
});
export function stingAt(s: State, d: Decision, frame: number) {
  const result = ask("key", s, d, { frame });
  return result.edit ?? result.message;
}
export async function moveSting(a: Actions) {
  const run = stage();
  const next = run("key", a.preview.state, a.selected(), { frame: a.preview.frame() });
  if (next.message !== null) a.notify(next.message);
  if (next.edit) {
    const saved = await a.save(next.edit);
    const state = a.state();
    // The reference checks object identity across this callback. Only JS
    // can tell whether a later projection replaced the accepted object.
    const accepted = !!saved && saved !== "busy" && state.decisions.includes(saved);
    const result = run("accepted", state, a.selected(), { accepted, busy: a.busy() });
    if (result.message !== null) a.notify(result.message);
  }
}
export function stingMoves(a: Actions & { changed(): void }) {
  const run = stage();
  function send(op: string, d = a.selected(), facts = {}) {
    const next = run(op, a.state(), d, { busy: a.busy(), ...facts });
    if (next.message !== null) a.notify(next.message);
    for (const {
      After: { ms, then },
    } of next.asks)
      if (then.startsWith("sting:")) setTimeout(() => send(then), ms);
    if (next.edit)
      void a.save(next.edit).then((answer) =>
        send("saved", a.selected(), {
          accepted: !!answer && answer !== "busy",
          waiting: answer === "busy",
        }),
      );
    if (op !== "read") a.changed();
    return next;
  }
  return {
    frames: (d: SegmentDecision) => send("read", d).frames,
    to: (d: SegmentDecision, frame: number) => send("to", d, { frame }),
    place: (d: SegmentDecision) => send("place", d, { frame: a.preview.frame() }),
    pending: () => send("read").pending,
  };
}
