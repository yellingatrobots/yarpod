import type { CutDecision, Decision, SegmentDecision, Turn } from "../../src/core/types.ts";
import type { Range } from "../../src/core/time.ts";
import type { State } from "../../src/ui/timeline.ts";
import { show } from "../../test/ui/stage.ts";
import { instance } from "./ui-wasm.ts";

const pure = instance();
type Timing = Pick<CutDecision, "audio" | "range">;
export const heardTiming = (state: State, decision: Decision) =>
  pure.probe<Timing>({ Heard: { state, decision } });
export function edgeWords(turns: Turn[]) {
  return (decisions: Decision[], cut: CutDecision, range: Range) => {
    const [before, first, last, after] = pure.probe<string[]>({
      Words: { turns, state: { ...show, decisions }, cut, range },
    });
    return { before, first, last, after };
  };
}
type Join = CutDecision | SegmentDecision;
type Saved = Join | "busy" | undefined;
interface Actions {
  state(): State;
  changed(): void;
  notify(message: string): void;
  save(base: CutDecision, range: Range, audio: CutDecision["audio"]): Promise<Saved>;
  saveSegment(next: SegmentDecision): Promise<Saved>;
}
interface Reply {
  edit: Join | null;
  draft: Timing | null;
  note: string | null;
  asks: { After: { ms: number; then: string } }[];
}
export function gather(a: Actions) {
  const wasm = instance();
  let draft: Timing | undefined;
  let saving: Promise<void> | undefined;
  function send(op: string, facts = {}) {
    const state = a.state();
    const reply = wasm.probe<Reply>({ Gather: { cmd: { op, state, ...facts } } });
    draft = reply.draft ?? undefined;
    if (reply.note !== null) a.notify(reply.note);
    for (const {
      After: { ms, then },
    } of reply.asks)
      if (then.startsWith("trim:")) setTimeout(() => send(then), ms);
    const edit = reply.edit;
    if (edit) {
      // The test checks identity as well as equality. Give its save callback
      // the actual object from its current projection, not a JSON copy.
      const base = state.decisions.find((d) => d.id === edit.id);
      const answer =
        edit.kind === "segment"
          ? a.saveSegment(edit)
          : a.save(base as CutDecision, edit.range, edit.audio);
      saving = answer.then(
        (saved) => {
          saving = undefined;
          send(saved === "busy" ? "busy" : saved ? "accepted" : "refused");
        },
        (error: Error) => {
          saving = undefined;
          a.notify(error.message);
          send("refused");
        },
      );
    }
    a.changed();
  }
  return {
    get draft() {
      return draft;
    },
    move: (decision: Join, edit: { edge: string; held?: string; by?: number; to?: number }) =>
      send("move", { decision, ...edit }),
    reset: (decision: Join) => send("reset", { decision }),
    release: (held?: string) => send("release", { held }),
    async drain() {
      send("drain");
      await saving;
    },
  };
}
