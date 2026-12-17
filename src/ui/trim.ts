import { contains, overlaps, timecode, type Range } from "../core/time.ts";
import type { CutDecision, Decision, Turn } from "../core/types.ts";
import { trimSteps } from "./keys.ts";
import { el } from "./view.ts";

export type Edge = "start" | "end";
type Move = { edge: Edge; held?: string } & ({ by: number } | { to: number });
interface Draft {
  base: CutDecision;
  range: Range;
}
interface Changes {
  save: (base: CutDecision, range: Range) => Promise<CutDecision | undefined>;
  notify: (message: string) => void;
  changed: () => void;
}

export function gather(actions: Changes) {
  let draft: Draft | undefined;
  let saving = false;
  let replay = false;
  const held = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    clearTimeout(timer);
    // Merge successive taps, but never start the timer during keyboard auto-repeat.
    if (draft && !saving && !held.size) timer = setTimeout(flush, 180);
  }
  async function flush() {
    if (!draft || saving) return;
    const { base, range } = draft;
    if (range.start === base.range.start && range.end === base.range.end) {
      draft = undefined;
      actions.changed();
      return;
    }
    saving = true;
    const accepted = await actions.save(base, range);
    saving = false;
    if (!accepted || draft.range === range) draft = undefined;
    else draft.base = accepted;
    actions.changed();
    schedule();
  }
  function move(cut: CutDecision, edit: Move) {
    if (draft && draft.base.id !== cut.id) return actions.notify("Still saving the previous cut.");
    const range = draft?.range ?? cut.range;
    const value = "by" in edit ? range[edit.edge] + edit.by : edit.to;
    if (value < 0) return actions.notify("Outside the recording");
    replay = true;
    draft ??= { base: cut, range };
    draft.range = { ...range, [edit.edge]: value };
    if (edit.held) held.add(edit.held);
    actions.changed();
    schedule();
  }
  return {
    move,
    release(key?: string) {
      if (key === undefined) held.clear();
      else if (!held.delete(key)) return;
      schedule();
    },
    silence() {
      replay = false;
    },
    get replay() {
      return replay;
    },
    get draft() {
      return draft;
    },
  };
}

// Turn order alone is not word order when both hosts talk at once.
export function edgeWords(turns: readonly Turn[]) {
  const words = turns.flatMap((turn) => turn.words).sort((a, b) => a.range.start - b.range.start);
  return (decisions: readonly Decision[], cut: CutDecision, range: Range) => {
    const section = decisions.find(
      (d) => (d.kind === "show" || d.kind === "coldOpen") && contains(d.range, cut.range.start),
    );
    if (!section || !("range" in section)) throw Error(`Missing recording section for ${cut.id}`);
    const others = decisions.flatMap((d) => (d.kind === "cut" && d.id !== cut.id ? [d.range] : []));
    const before: string[] = [],
      removed: string[] = [],
      after: string[] = [];
    for (const word of words) {
      if (!overlaps(word.range, section.range) || others.some((span) => overlaps(word.range, span)))
        continue;
      if (word.range.end <= range.start) before.push(word.text);
      else if (word.range.start < range.end) removed.push(word.text);
      else after.push(word.text);
      if (after.length === 3) break;
    }
    return {
      before: before.slice(-3).join(" "),
      first: removed.slice(0, 3).join(" "),
      last: removed.slice(-3).join(" "),
      after: after.join(" "),
    };
  };
}

interface Actions extends Omit<Changes, "changed"> {
  selected: () => Decision;
  decisions: () => Decision[];
  turns: Turn[];
  source: () => number | null;
  jump: (source: number) => void;
}

export function trimming(actions: Actions) {
  let edge: Edge = "start";
  let selected = "";
  const moves = gather({ ...actions, changed: draw });
  const words = edgeWords(actions.turns);
  function rangeOf(cut: CutDecision) {
    return moves.draft?.base.id === cut.id ? moves.draft.range : cut.range;
  }
  function draw() {
    const cut = actions.selected();
    if (cut.kind !== "cut") return;
    if (selected !== cut.id) edge = "start";
    selected = cut.id;
    const range = rangeOf(cut);
    const text = words(actions.decisions(), cut, range);
    for (const part of ["before", "first", "last", "after"] as const)
      el(`[data-words="${part}"]`).textContent = text[part] || "—";
    for (const side of ["start", "end"] as const) {
      const selector = `.editor .timing[data-field="${side}"]`;
      el(`${selector} .tc`).textContent = timecode(range[side]);
      el(`${selector} .pick-edge`).setAttribute("aria-pressed", String(side === edge));
      el(selector).classList.toggle("pending", range[side] !== cut.range[side]);
    }
  }
  function extend(cut: CutDecision) {
    const source = actions.source();
    if (source !== null) moves.move(cut, { edge, to: source });
  }
  function button(side: Edge, button: HTMLButtonElement) {
    const cut = actions.selected();
    if (cut.kind !== "cut") return;
    edge = side;
    draw();
    if (button.classList.contains("tc")) actions.jump(rangeOf(cut)[edge]);
    else if (button.classList.contains("here")) extend(cut);
    else if (button.dataset.delta) moves.move(cut, { edge, by: Number(button.dataset.delta) });
  }
  function key(action: string, held?: string) {
    const cut = actions.selected();
    if (cut.kind !== "cut") return actions.notify("Select a cut first.");
    if (action === "edge") {
      edge = edge === "start" ? "end" : "start";
      draw();
    } else if (action === "extend") extend(cut);
    else moves.move(cut, { edge, by: trimSteps[action]!, held });
  }
  document.addEventListener("keyup", (event) => moves.release(event.key.toLowerCase()));
  window.addEventListener("blur", () => moves.release());
  return {
    draw,
    key,
    button,
    silence: () => moves.silence(),
    get replay() {
      return moves.replay;
    },
  };
}
