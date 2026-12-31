// Test-only adapter for the share inspector. The editor owns the crop,
// conflict checks, save timer and revision handling; the test owns the clock.
import type { Decision, PictureDecision, ShareView, Timeline } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import { instance } from "./ui-wasm.ts";

const pure = instance();
const read = (op: string, state: State, decision: Decision, out = 0) =>
  pure.probe({ Frame: { cmd: { op, state, decision, out } } });
export const inspector = (s: State, d: Decision) => read("inspector", s, d);
export const framingRows = (s: State, d: Decision) => read("rows", s, d);
export const shareOf = (s: State, d: Decision) => read("share", s, d);
export const shareFrameAt = (s: State, d: Decision, out: number) => read("frame", s, d, out);
export const chunkKey = (timeline: Timeline, track: string, n: number) =>
  pure.probe<string>({ Chunk: { timeline, track, n } });
export const reposition = (before: State, after: State, out: number) =>
  pure.probe<number>({ Reposition: { before, after, out } });
export const ordered = (state: State, d?: Decision) =>
  pure.probe<number[]>({ Order: { state, selected: d?.id ?? "" } }).map((i) => state.decisions[i]);
export const openingPlace = (state: State, rows: Decision[]) =>
  pure.probe<number>({ Opening: { state, list: rows.map((d) => state.decisions.indexOf(d)) } });
interface Crop {
  asks: { After: { ms: number; then: string } }[];
  edit: PictureDecision | null;
  message: string | null;
  pending: string | null;
  lost: number;
}
export function framingMoves(actions: {
  state(): State;
  selected(): Decision;
  changed(): void;
  notify(message: string): void;
  save(edit: PictureDecision): Promise<PictureDecision | "busy" | undefined>;
}) {
  const wasm = instance();
  let pending: string | null = null,
    lost = 0;
  let saving: Promise<void> | undefined;
  const run = <T>(op: string, decision: Decision, extra = {}) =>
    wasm.probe<T>({ Frame: { cmd: { op, state: actions.state(), decision, ...extra } } });
  function send(op: string, decision = actions.selected(), extra = {}) {
    const r = run<Crop>(op, decision, extra);
    pending = r.pending;
    lost = r.lost;
    if (r.message !== null) actions.notify(r.message);
    for (const {
      After: { ms, then },
    } of r.asks)
      if (then.startsWith("frame-save:")) setTimeout(() => send(then), ms);
    if (r.edit)
      saving = actions.save(r.edit).then(
        (answer) => {
          saving = undefined;
          send("saved", decision, {
            accepted: !!answer && answer !== "busy",
            busy: answer === "busy",
          });
        },
        (error: Error) => {
          saving = undefined;
          actions.notify(error.message);
          send("saved", decision);
        },
      );
    actions.changed();
  }
  return {
    to: (d: Decision, next: ShareView, held = false) => send("to", d, { next, held }),
    view: (d: Decision) => run<ShareView>("view", d),
    letGo: () => send("release"),
    pending: () => pending !== null,
    isPending: (id: string) => pending === id,
    async drain() {
      const before = lost;
      send("drain");
      await saving;
      return before === lost;
    },
  };
}
