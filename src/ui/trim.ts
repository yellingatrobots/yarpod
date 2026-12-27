import { assert } from "../core/assert.ts";
import { defaultCutAudio } from "../core/defaults.ts";
import { cutAudioInside } from "../core/parse.ts";
import { segmentWith } from "../core/segment-cut.ts";
import { contains, lengthOf, overlaps, timecode, type Range } from "../core/time.ts";
import {
  HOSTS,
  type CutAudio,
  type CutDecision,
  type Decision,
  type HostId,
  type SegmentDecision,
  type Turn,
} from "../core/types.ts";
import {
  asCut,
  audioLimits,
  heardTiming,
  inRoom,
  limitsFor,
  trimOf,
  within,
  type Join,
} from "./cut-audio.ts";
import { isEdge, pickEdge, picks, trimSteps, type Edge, type TrimFocus } from "./keys.ts";
import type { listening } from "./listening.ts";
import type { player } from "./player.ts";
import type { State } from "./timeline.ts";
import { forgetTyped, showPosition, takeTyped } from "./typed.ts";
import { audioFrame, el, errorText, hostName, marker, revealTrim, signedFrames } from "./view.ts";

type Move = { edge: Edge; held?: string } & ({ by: number } | { to: number });
type Timing = Pick<CutDecision, "range" | "audio">;
interface Draft {
  base: Join;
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
  /** Unlike a cut, this is a single put of the segment, never a request to merge cuts. */
  saveSegment: (segment: SegmentDecision) => Promise<SegmentDecision | "busy" | undefined>;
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

function withTiming(base: Join, { range, audio }: Timing): Join {
  if (base.kind === "segment") return segmentWith({ ...base, audio }, range.start, range.end);
  const frames = lengthOf(range);
  // The server refuses an empty or reversed cut.
  const fitted =
    frames <= 0
      ? audio
      : { josh: cutAudioInside(audio.josh, frames), ian: cutAudioInside(audio.ian, frames) };
  return { ...base, range, audio: fitted };
}

function draftTiming(draft: Draft | undefined) {
  if (!draft) return;
  return { base: draft.base, range: draft.range, audio: withTiming(draft.base, draft).audio };
}

function samePicture(a: Timing, b: Timing) {
  return a.range.start === b.range.start && a.range.end === b.range.end;
}

function finalAudio(draft: Draft, actions: Changes) {
  const { base, range } = draft;
  const current = withTiming(base, draft);
  const { audio } = current;
  if (sameAudio(draft.audio, defaultCutAudio())) return audio;
  const previous = withTiming(base, { range, audio: base.audio }).audio;
  const limits = audioLimits(actions.state(), current);
  const fit = (host: HostId) => {
    if (samePicture(asCut(base), draft) && same(base.audio[host], audio[host])) return audio[host];
    return inRoom(base.kind, limits[host], { audio: audio[host], unused: previous[host] });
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

function moveAudio(cut: Join, timing: Timing, edit: Move, actions: Changes) {
  const pick = picks[edit.edge];
  assert("host" in pick, "an audio step has a host");
  const { host, side } = pick;
  const label = `${hostName[host]} audio · ${side === "in" ? "Stop" : "Start"}`;
  const bounds = audioLimits(actions.state(), withTiming(cut, timing))[host];
  const limit = bounds[side];
  if (!limit) {
    const hint = cut.kind === "segment" ? " Adjust the preceding cut." : "";
    actions.notify(`${label} is not heard where cuts touch.${hint}`);
    return timing.audio;
  }
  const frames = Math.max(0, lengthOf(timing.range));
  const original = timing.audio[host];
  const requested = inRoom(cut.kind, bounds, {
    audio: original,
    unused: { in: -frames, out: frames },
  });
  const current = cutAudioInside(requested, frames);
  const at = current[side];
  const to = target(edit, at);
  const bounded =
    cut.kind === "segment"
      ? to
      : side === "in"
        ? Math.min(to, current.out, frames)
        : Math.max(to, current.in, -frames);
  const next = within(bounded, limit);
  if (next !== to) {
    const reason =
      cut.kind === "segment" && (side === "in" ? next === frames : next === -frames)
        ? `The segment removes ${frames} frames.`
        : next !== bounded
          ? "No more would be heard here."
          : stopReason(side, current, frames);
    actions.notify(`${label} held at ${signedFrames(next)}. ${reason}`);
  }
  if (next === at) return timing.audio;
  const moved =
    cut.kind === "segment"
      ? { ...original, [side]: next }
      : side === "in"
        ? { in: next, out: Math.max(original.out, next) }
        : { in: Math.min(original.in, next), out: next };
  return { ...timing.audio, [host]: moved };
}

function stopReason(side: keyof CutAudio, current: CutAudio, frames: number) {
  if (side === "in" ? current.out >= frames : current.in <= -frames)
    return `At the cut’s length (${frames} frames).`;
  return side === "in" ? "Move Start later first." : "Move Stop earlier first.";
}

function rebase(draft: Draft, now: Join) {
  const base = asCut(draft.base);
  const { range } = asCut(now);
  const at = (edge: keyof Range) =>
    draft.placed.has(edge) ? draft.range[edge] : range[edge] + draft.range[edge] - base.range[edge];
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

function pictureTarget(cut: Join, timing: Timing, edge: keyof Range, to: number, actions: Changes) {
  if (cut.kind === "cut") return to;
  const { range, audio } = timing;
  const segment = segmentWith({ ...cut, audio }, range.start, range.end);
  const limits = limitsFor(actions.state(), segment);
  const stop = edge === "start";
  const next = within(to, stop ? limits.stop : limits.at);
  if (next !== to) {
    const reason =
      stop && to > range.end
        ? "Stop cannot be after Start."
        : !stop && to < range.start
          ? "Start cannot be before Stop."
          : "At the edge of the show, a cut or another segment.";
    actions.notify(`${stop ? "Stop" : "Start"} held at ${timecode(next)}. ${reason}`);
  }
  return next;
}

export function gather(actions: Changes) {
  const batch = bursts<Join, Draft>({
    ...actions,
    // A cut that was combined with another is not where it was sent: the next save moves
    // the difference over to where it is now.
    basis: ({ range, audio }, accepted) =>
      accepted.kind === "segment" || samePicture({ range, audio }, accepted)
        ? accepted
        : { ...accepted, range, audio },
    async save(draft) {
      const now = actions.state().decisions.find((d) => d.id === draft.base.id);
      if (now?.kind !== draft.base.kind)
        throw Error(`The ${draft.base.kind} was removed while trimming. The move was given up.`);
      if (draft.base !== now) rebase(draft, now);
      const { range } = draft;
      const audio = finalAudio(draft, actions);
      if (samePicture(draft, asCut(now)) && sameAudio(audio, now.audio)) return;
      draft.audio = audio;
      if (now.kind === "cut") return actions.save(now, range, audio);
      return actions.saveSegment(segmentWith({ ...now, audio }, range.start, range.end));
    },
  });
  function editCut(cut: Join, edit?: Move) {
    const draft = batch.draft;
    if (draft && draft.base.id !== cut.id) return actions.notify("Still saving the previous cut.");
    const timing = draft ?? asCut(cut);
    const placed = new Set(draft?.placed);
    let { range, audio } = timing;
    if (!edit) audio = defaultCutAudio();
    else {
      const { edge } = edit;
      if (edge === "start" || edge === "end") {
        const to = pictureTarget(cut, timing, edge, target(edit, range[edge]), actions);
        if (to < 0) return actions.notify("Outside the recording");
        if (to === range[edge]) return;
        if ("to" in edit) placed.add(edge);
        range = { ...range, [edge]: to };
      } else audio = moveAudio(cut, timing, edit, actions);
    }
    if (range === timing.range && sameAudio(audio, timing.audio)) return;
    batch.set({ base: draft?.base ?? cut, range, audio, placed }, edit?.held);
  }
  return {
    reset: (cut: Join) => editCut(cut),
    move: (cut: Join, edit: Move) => editCut(cut, edit),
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
    const others = decisions.flatMap((d) => {
      const join = trimOf(d);
      return join && d.id !== cut.id ? [asCut(join).range] : [];
    });
    const before: string[] = [],
      removed: string[] = [],
      after: string[] = [];
    for (const word of words) {
      if (!overlaps(word.range, section.range) || others.some((span) => overlaps(word.range, span)))
        continue;
      if (word.range.end <= range.start) before.push(word.text);
      else if (overlaps(word.range, range)) removed.push(word.text);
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

interface Actions extends Pick<Changes, "state" | "notify" | "saveSegment"> {
  /** The one the voice-over's editor has too: a bumper shows both. */
  focus: TrimFocus;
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
  const { preview, hearing, focus } = actions;
  focus.onChange(draw);
  const moves = gather({
    state: actions.state,
    notify: actions.notify,
    changed: draw,
    saveSegment: actions.saveSegment,
    async save(base, range, audio) {
      if (actions.saving()) return "busy";
      // A move changes the value and plays nothing (the owner, 2026-12-22 and 23).
      const accepted = await actions.put({ ...base, range, audio });
      return accepted?.kind === "cut" ? accepted : undefined;
    },
  });
  const words = edgeWords(actions.turns);
  function timingOf(cut: Join) {
    const draft = moves.draft;
    const current = draft?.base.id === cut.id ? withTiming(cut, draft) : cut;
    return heardTiming(actions.state(), current);
  }
  function drawWords(cut: CutDecision, range: Range) {
    const state = actions.state();
    const text = marker(state, cut) === undefined ? undefined : words(state.decisions, cut, range);
    for (const part of ["before", "first", "last", "after"] as const)
      el(`[data-words="${part}"]`).textContent = text?.[part] || "—";
  }
  function draw() {
    const cut = trimOf(actions.selected());
    if (!cut) return;
    const timing = timingOf(cut);
    const saved = heardTiming(actions.state(), cut);
    const active = focus.active(cut) === "cut";
    drawWords(asCut(cut), timing.range);
    if (cut.kind === "segment") {
      const both = el('.trim-controls [data-field="at"]');
      showPosition(both.querySelector<HTMLInputElement>(".tc")!, timing.range.end);
      both.classList.toggle("pending", timing.range.end !== cut.at);
    }
    for (const field of Object.keys(picks)) {
      assert(isEdge(field), "each pick names an edge");
      const selector = `.trim-controls [data-field="${field}"]`;
      const at = value(timing, field);
      showPosition(el<HTMLInputElement>(`${selector} .tc`), at);
      el(`${selector} .pick-edge`).setAttribute("aria-pressed", String(active && field === edge));
      el(selector).classList.toggle("pending", at !== value(saved, field));
    }
  }
  function extend(cut: Join) {
    const to =
      edge === "start" || edge === "end"
        ? actions.source()
        : preview.frame() - audioFrame(preview.state, asCut(cut), picks[edge].side);
    if (to !== null) moves.move(cut, { edge, to });
  }
  function jump(cut: Join) {
    const at = value(timingOf(cut), edge);
    if (edge === "start" || edge === "end") {
      // A bumper has two sides on the output clock, even when it removes nothing.
      if (cut.kind === "segment" && !preview.state.without)
        return hearing.seek(audioFrame(preview.state, asCut(cut), edge === "start" ? "in" : "out"));
      actions.jump(at);
    } else hearing.seek(audioFrame(preview.state, asCut(cut), picks[edge].side) + at);
  }
  function inShow(d: Decision) {
    const cut = trimOf(d);
    if (!cut) return;
    if (marker(actions.state(), cut) !== undefined) return cut;
    actions.notify("This cut is not in the show.");
  }
  function button(side: Edge, button: HTMLElement) {
    const cut = inShow(actions.selected());
    if (!cut) return;
    edge = side;
    focus.pick("cut");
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
    focus.pick("cut");
    if (to !== null && to !== now) moves.move(cut, { edge, to });
    draw();
  }
  function key(action: string, held?: string) {
    const cut = trimOf(actions.selected());
    if (!cut)
      return actions.notify(
        isEdge(action) || action === "reset-audio"
          ? "Select a cut or a bumper first."
          : "Select a cut, a bumper or a recorded slot first.",
      );
    const picked = pickEdge(edge, action);
    if (picked) {
      edge = picked;
      focus.pick("cut");
      draw();
      revealTrim();
    } else if (inShow(cut)) edit(cut, action, held);
  }
  function edit(cut: Join, action: string, held?: string) {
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
    key,
    button,
    typed,
    drain: moves.drain,
    pending: () => moves.draft !== undefined,
  };
}
