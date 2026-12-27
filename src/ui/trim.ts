import { assert } from "../core/assert.ts";
import { defaultCutAudio } from "../core/defaults.ts";
import { cutAudioInside } from "../core/parse.ts";
import { contains, lengthOf, overlaps, type Range } from "../core/time.ts";
import {
  HOSTS,
  type CutAudio,
  type CutDecision,
  type Decision,
  type HostId,
  type Turn,
} from "../core/types.ts";
import { audioLimits, heardTiming, inRoom, within } from "./cut-audio.ts";
import { isEdge, pickEdge, picks, trimSteps, type Edge } from "./keys.ts";
import type { listening } from "./listening.ts";
import type { player } from "./player.ts";
import type { State } from "./timeline.ts";
import { forgetTyped, showPosition, takeTyped } from "./typed.ts";
import { audioFrame, el, errorText, hostName, marker, signedFrames } from "./view.ts";

type Move = { edge: Edge; held?: string } & ({ by: number } | { to: number });
type Timing = Pick<CutDecision, "range" | "audio">;
interface Draft {
  base: CutDecision;
  range: Range;
  /** Explicit edits only. A shorter picture can temporarily hide part of an offset. */
  audio: CutDecision["audio"];
  /** Picture edges placed at a source frame stay there across revisions. */
  placed: Set<keyof Range>;
}
interface Changes {
  /** The finished show, even while previewing the restored cut. */
  state: () => State;
  /**
   * Resolves to the accepted cut; to "busy" when another save is in flight
   * and nothing was sent; to undefined when refused, the reason already said.
   */
  save: (
    base: CutDecision,
    range: Range,
    audio: CutDecision["audio"],
  ) => Promise<CutDecision | "busy" | undefined>;
  notify: (message: string) => void;
  changed: () => void;
}

const pauseMs = 180;
// Outlasts the 90 s deadline of the save being waited for.
const waitsMax = Math.ceil(100_000 / pauseMs);

/** Serialize bursts. A move during a save builds on the draft, then on the accepted revision. */
export function bursts<Base extends Decision, Edit extends { base: Base }>(actions: {
  save: (draft: Edit) => Promise<Base | "busy" | undefined>;
  /** What a later move that was drafted on `sent` starts from: the accepted decision when left out. */
  basis?: (sent: Edit, accepted: Base) => Base;
  changed: () => void;
  notify: (message: string) => void;
}) {
  let draft: Edit | undefined;
  let saving = false;
  let waits = 0;
  const held = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    clearTimeout(timer);
    // Merge successive taps, but never start the timer during keyboard auto-repeat.
    if (draft && !saving && !held.size) timer = setTimeout(flush, pauseMs);
  }
  async function flush() {
    if (!draft || saving) return;
    const sent = draft;
    saving = true;
    try {
      const accepted = await actions.save(sent);
      if (accepted === "busy") {
        if (++waits > waitsMax)
          throw Error("Another change is still saving. The move was given up.");
      } else {
        waits = 0;
        if (!accepted || draft === sent) draft = undefined;
        else draft.base = actions.basis?.(sent, accepted) ?? accepted;
      }
    } catch (error) {
      draft = undefined;
      waits = 0;
      actions.notify(errorText(error));
    } finally {
      saving = false;
      actions.changed();
      schedule();
    }
  }
  return {
    set(next: Edit, key?: string) {
      draft = next;
      if (key) held.add(key);
      actions.changed();
      schedule();
    },
    get draft() {
      return draft;
    },
    /** Save what waits now, without its pause. Resolves when nothing waits any more. */
    drain: async () => {
      held.clear();
      for (let turn = 0; draft || saving; turn++) {
        if (turn > waitsMax) throw Error("A move is still saving.");
        if (!saving) await flush();
        clearTimeout(timer);
        if (draft || saving) await new Promise((done) => setTimeout(done, pauseMs));
      }
    },
    /** Every trim key is a chord with Alt: letting go of Alt lets go of them all. */
    release: (key?: string) => {
      if (key === undefined || key === "alt") held.clear();
      else if (!held.delete(key)) return;
      schedule();
    },
  };
}

function same(a: CutAudio, b: CutAudio) {
  return a.in === b.in && a.out === b.out;
}
function sameAudio(a: Timing["audio"], b: Timing["audio"]) {
  return HOSTS.every((host) => same(a[host], b[host]));
}
function value(timing: Timing, edge: Edge) {
  if (edge === "start" || edge === "end") return timing.range[edge];
  const { host, side } = picks[edge];
  return timing.audio[host][side];
}

function fitAudio({ audio, range }: Timing) {
  const frames = lengthOf(range);
  if (frames <= 0) return audio; // The server refuses an empty or reversed cut.
  return { josh: cutAudioInside(audio.josh, frames), ian: cutAudioInside(audio.ian, frames) };
}

function draftTiming(draft: Draft | undefined) {
  if (!draft) return;
  return { base: draft.base, range: draft.range, audio: fitAudio(draft) };
}

function samePicture(a: Timing, b: Timing) {
  return a.range.start === b.range.start && a.range.end === b.range.end;
}

function finalAudio(draft: Draft, actions: Changes) {
  const { base, range } = draft;
  const audio = fitAudio(draft);
  if (sameAudio(audio, defaultCutAudio())) return audio;
  const previous = fitAudio({ range, audio: base.audio });
  const limits = audioLimits(actions.state(), { ...base, range, audio });
  const fit = (host: HostId) => {
    if (samePicture(base, draft) && same(base.audio[host], audio[host])) return audio[host];
    return inRoom(limits[host], { audio: audio[host], unused: previous[host] });
  };
  const result = { josh: fit("josh"), ian: fit("ian") };
  if (!sameAudio(audio, draft.audio))
    actions.notify(`Audio pulled in to fit the shorter cut (${lengthOf(range)} frames).`);
  else if (!sameAudio(result, audio)) actions.notify("Audio held to where it can be heard.");
  return result;
}

function target(edit: Move, from: number) {
  const to = "by" in edit ? from + edit.by : edit.to;
  assert(Number.isInteger(to), "trimming uses whole frames");
  return to;
}

function moveAudio(cut: CutDecision, edit: Move, actions: Changes) {
  const pick = picks[edit.edge];
  assert("host" in pick, "an audio step has a host");
  const { host, side } = pick;
  const label = `${hostName[host]} audio · ${side === "in" ? "Stop" : "Start"}`;
  const bounds = audioLimits(actions.state(), cut)[host];
  const limit = bounds[side];
  if (!limit) {
    actions.notify(`${label} is not heard where cuts touch.`);
    return cut.audio;
  }
  const frames = Math.max(0, lengthOf(cut.range));
  const requested = inRoom(bounds, {
    audio: cut.audio[host],
    unused: { in: -frames, out: frames },
  });
  const current = cutAudioInside(requested, frames);
  const at = current[side];
  const to = target(edit, at);
  const bounded =
    side === "in" ? Math.min(to, current.out, frames) : Math.max(to, current.in, -frames);
  const next = within(bounded, limit);
  if (next !== to) {
    const reason =
      next !== bounded ? "No more would be heard here." : stopReason(side, current, frames);
    actions.notify(`${label} held at ${signedFrames(next)}. ${reason}`);
  }
  if (next === at) return cut.audio;
  const moved =
    side === "in"
      ? { in: next, out: Math.max(cut.audio[host].out, next) }
      : { in: Math.min(cut.audio[host].in, next), out: next };
  return { ...cut.audio, [host]: moved };
}

function stopReason(side: keyof CutAudio, current: CutAudio, frames: number) {
  if (side === "in" ? current.out >= frames : current.in <= -frames)
    return `At the cut’s length (${frames} frames).`;
  return side === "in" ? "Move Start later first." : "Move Stop earlier first.";
}

function rebase(draft: Draft, now: CutDecision) {
  const { base } = draft;
  const at = (edge: keyof Range) =>
    draft.placed.has(edge)
      ? draft.range[edge]
      : now.range[edge] + draft.range[edge] - base.range[edge];
  const merge = (host: HostId) => {
    if (same(draft.audio[host], base.audio[host])) return now.audio[host];
    if (!same(now.audio[host], base.audio[host]))
      throw Error(`${hostName[host]} audio changed while trimming. The move was given up.`);
    return draft.audio[host];
  };
  const audio = { josh: merge("josh"), ian: merge("ian") };
  draft.range = { start: at("start"), end: at("end") };
  draft.audio = audio;
  draft.base = now;
}

export function gather(actions: Changes) {
  const batch = bursts<CutDecision, Draft>({
    ...actions,
    // A cut that was combined with another is not where it was sent: the next save moves
    // the difference over to where it is now.
    basis: ({ range, audio }, accepted) =>
      samePicture({ range, audio }, accepted) ? accepted : { ...accepted, range, audio },
    async save(draft) {
      const now = actions.state().decisions.find((d) => d.id === draft.base.id);
      if (now?.kind !== "cut")
        throw Error("The cut was removed while trimming. The move was given up.");
      if (draft.base !== now) rebase(draft, now);
      const { range } = draft;
      const audio = finalAudio(draft, actions);
      if (samePicture(draft, now) && sameAudio(audio, now.audio)) return;
      draft.audio = audio;
      return actions.save(now, range, audio);
    },
  });
  function editCut(cut: CutDecision, edit?: Move) {
    const draft = batch.draft;
    if (draft && draft.base.id !== cut.id) return actions.notify("Still saving the previous cut.");
    const timing = draft ?? cut;
    const placed = new Set(draft?.placed);
    let { range, audio } = timing;
    if (!edit) audio = defaultCutAudio();
    else {
      const { edge } = edit;
      if (edge === "start" || edge === "end") {
        const to = target(edit, range[edge]);
        if (to < 0) return actions.notify("Outside the recording");
        if ("to" in edit) placed.add(edge);
        range = { ...range, [edge]: to };
      } else audio = moveAudio({ ...cut, range, audio }, edit, actions);
    }
    if (range === timing.range && sameAudio(audio, timing.audio)) return;
    batch.set({ base: draft?.base ?? cut, range, audio, placed }, edit?.held);
  }
  return {
    reset: (cut: CutDecision) => editCut(cut),
    move: (cut: CutDecision, edit: Move) => editCut(cut, edit),
    release: batch.release,
    drain: batch.drain,
    get draft() {
      return draftTiming(batch.draft);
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

interface Actions extends Pick<Changes, "state" | "notify"> {
  selected: () => Decision;
  turns: Turn[];
  source: () => number | null;
  jump: (source: number) => void;
  preview: Pick<ReturnType<typeof player>, "frame" | "state">;
  hearing: Pick<ReturnType<typeof listening>, "seek">;
  saving: () => boolean;
  put: (cut: CutDecision) => Promise<Decision | undefined>;
}

export function trimming(actions: Actions) {
  let edge: Edge = "start";
  const { preview, hearing } = actions;
  const moves = gather({
    state: actions.state,
    notify: actions.notify,
    changed: draw,
    async save(base, range, audio) {
      if (actions.saving()) return "busy";
      // A move changes the value and plays nothing (the owner, 2026-12-22 and 23).
      const accepted = await actions.put({ ...base, range, audio });
      return accepted?.kind === "cut" ? accepted : undefined;
    },
  });
  const words = edgeWords(actions.turns);
  function timingOf(cut: CutDecision) {
    const draft = moves.draft;
    const current =
      draft?.base.id === cut.id ? { ...cut, range: draft.range, audio: draft.audio } : cut;
    return heardTiming(actions.state(), current);
  }
  function reveal() {
    if (actions.selected().kind === "cut")
      el(`.trim-controls [data-field="${edge}"]`).scrollIntoView({ block: "nearest" });
  }
  function drawWords(cut: CutDecision, range: Range) {
    const state = actions.state();
    const text = marker(state, cut) === undefined ? undefined : words(state.decisions, cut, range);
    for (const part of ["before", "first", "last", "after"] as const)
      el(`[data-words="${part}"]`).textContent = text?.[part] || "—";
  }
  function draw() {
    const cut = actions.selected();
    if (cut.kind !== "cut") return;
    const timing = timingOf(cut);
    const saved = heardTiming(actions.state(), cut);
    drawWords(cut, timing.range);
    for (const field of Object.keys(picks)) {
      assert(isEdge(field), "each pick names an edge");
      const selector = `.trim-controls [data-field="${field}"]`;
      const at = value(timing, field);
      showPosition(el<HTMLInputElement>(`${selector} .tc`), at);
      el(`${selector} .pick-edge`).setAttribute("aria-pressed", String(field === edge));
      el(selector).classList.toggle("pending", at !== value(saved, field));
    }
  }
  function extend(cut: CutDecision) {
    const to =
      edge === "start" || edge === "end"
        ? actions.source()
        : preview.frame() - audioFrame(preview.state, cut, picks[edge].side);
    if (to !== null) moves.move(cut, { edge, to });
  }
  function jump(cut: CutDecision) {
    const at = value(timingOf(cut), edge);
    if (edge === "start" || edge === "end") actions.jump(at);
    else hearing.seek(audioFrame(preview.state, cut, picks[edge].side) + at);
  }
  function inShow(cut: Decision) {
    if (cut.kind !== "cut") return;
    if (marker(actions.state(), cut) !== undefined) return cut;
    actions.notify("This cut is not in the show.");
  }
  function button(side: Edge, button: HTMLElement) {
    const cut = inShow(actions.selected());
    if (!cut) return;
    edge = side;
    draw();
    if (button.classList.contains("tc")) jump(cut);
    else if (button.classList.contains("here")) extend(cut);
    else if (button.dataset.delta) moves.move(cut, { edge, by: Number(button.dataset.delta) });
  }
  /** Put an edge where its box says. */
  function typed(side: Edge, input: HTMLInputElement) {
    const cut = inShow(actions.selected());
    if (!cut) return forgetTyped(input);
    edge = side;
    const now = value(timingOf(cut), side);
    const to = takeTyped(input, now, actions.notify);
    if (to !== null && to !== now) moves.move(cut, { edge, to });
    draw();
  }
  function key(action: string, held?: string) {
    const cut = actions.selected();
    if (cut.kind !== "cut")
      return actions.notify(
        isEdge(action) || action === "reset-audio"
          ? "Select a cut first."
          : "Select a cut or a recorded slot first.",
      );
    const picked = pickEdge(edge, action);
    if (picked) {
      edge = picked;
      draw();
      reveal();
    } else if (inShow(cut)) edit(cut, action, held);
  }
  function edit(cut: CutDecision, action: string, held?: string) {
    if (action === "reset-audio") {
      const { audio } = timingOf(cut);
      const before = HOSTS.map(
        (host) =>
          `${hostName[host]} Stop ${signedFrames(audio[host].in)}, Start ${signedFrames(audio[host].out)}`,
      );
      actions.notify(`Before: ${before.join(" · ")} frames.`);
      moves.reset(cut);
    } else if (action === "extend") extend(cut);
    else {
      const by = trimSteps[action];
      assert(by !== undefined, `unknown cut action: ${action}`);
      moves.move(cut, { edge, by, held });
    }
  }
  document.addEventListener("keyup", (event) => moves.release(event.key.toLowerCase()));
  window.addEventListener("blur", () => moves.release());
  return {
    draw,
    reveal,
    key,
    button,
    typed,
    drain: moves.drain,
    pending: () => moves.draft !== undefined,
  };
}
