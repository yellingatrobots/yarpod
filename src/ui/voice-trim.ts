import { lengthOf } from "../core/time.ts";
import type { Decision, Slot, VoiceOver } from "../core/types.ts";
import { isPart, trimSteps, voicePicks, type Part, type TrimFocus } from "./keys.ts";
import type { State } from "./timeline.ts";
import { bursts } from "./trim.ts";
import { positionBox, showPosition, takeTyped } from "./typed.ts";
import { icon, marker, revealTrim } from "./view.ts";

export type Slotted = Extract<Decision, { slot: Slot }>;
const parts = Object.keys(voicePicks).filter(isPart);
type Recorded = Slotted & { readonly slot: Slot & { readonly voiceOver: VoiceOver } };
export function hasRecording(d: Decision): d is Recorded {
  return "slot" in d && d.slot.voiceOver !== null;
}
interface Draft {
  base: Recorded;
  take: VoiceOver;
}
export interface VoiceEdits {
  /** The one the cut's editor has too: a bumper shows both. */
  focus: TrimFocus;
  selected: () => Decision;
  state: () => State;
  /** Null while the monitor is showing a pass without this slot. */
  frame: () => number | null;
  save: (d: Slotted) => Promise<Decision | "busy" | undefined>;
  notify: (message: string) => void;
}

export function moveVoice(take: VoiceOver, { part, by }: { part: Part; by: number }): VoiceOver {
  const { range, offset, recorded } = take;
  const { start, end } = range;
  switch (part) {
    case "In": {
      const delta = Math.max(-start, -offset, Math.min(by, end - start - 1));
      return { ...take, range: { start: start + delta, end }, offset: offset + delta };
    }
    case "Out":
      return {
        ...take,
        range: { start, end: Math.max(start + 1, Math.min(end + by, recorded.frames)) },
      };
    case "Position":
      return { ...take, offset: Math.max(0, offset + by) };
  }
}

function sameTiming(a: VoiceOver, b: VoiceOver) {
  return a.offset === b.offset && a.range.start === b.range.start && a.range.end === b.range.end;
}
function at(take: VoiceOver, part: Part) {
  return take.offset + (part === "Out" ? lengthOf(take.range) : 0);
}
function value(take: VoiceOver, part: Part) {
  if (part === "Position") return take.offset;
  return part === "In" ? take.range.start : take.range.end;
}

function limit(part: Part, by: number, take: VoiceOver) {
  if (part === "Out") return by < 0 ? "Out must be after In." : "End of the recording.";
  if (part === "In" && by > 0) return "In must be before Out.";
  return take.offset === 0 ? "Start of the slot." : "Start of the recording.";
}

export function voiceMoves(actions: VoiceEdits & { changed: () => void }) {
  let picked: Part = "In";
  let owner: string | undefined;
  const batch = bursts<Recorded, Draft>({
    ...actions,
    async save({ base, take }) {
      const now = actions.state().decisions.find((d) => d.id === base.id);
      if (!now || !("slot" in now) || now.slot.voiceOver?.recorded.path !== take.recorded.path)
        throw Error("The recording changed. The move was given up.");
      const current = now.slot.voiceOver;
      if (!sameTiming(current, base.slot.voiceOver))
        throw Error("The voice-over timing changed. The move was given up.");
      if (sameTiming(current, take)) return;
      // Finalize may have finished while the key was down. Only timing belongs to this edit.
      const voiceOver = { ...current, range: take.range, offset: take.offset };
      const accepted = await actions.save({ ...now, slot: { ...now.slot, voiceOver } });
      if (!accepted || accepted === "busy") return accepted;
      if (!hasRecording(accepted))
        throw Error("Expected a recording after saving voice-over timing");
      return accepted;
    },
  });
  function select(d: Slotted) {
    const path = d.slot.voiceOver?.recorded.path;
    if (path !== owner) picked = "In";
    owner = path;
  }
  function distanceAtPlayhead(d: Recorded, take: VoiceOver) {
    const start = marker(actions.state(), d);
    if (start === undefined) {
      actions.notify("The slot has no frames in the show.");
      return null;
    }
    const frame = actions.frame();
    if (frame === null) {
      actions.notify("Return to the finished show (Esc) to set the voice-over here.");
      return null;
    }
    const position = frame - start;
    if (picked === "In" && position >= at(take, "Out")) {
      actions.notify("In must be before Out. Move the playhead before Out.");
      return null;
    }
    if (picked === "Out" && position <= at(take, "In")) {
      actions.notify("Out must be after In. Move the playhead past In.");
      return null;
    }
    return position - at(take, picked);
  }
  function key(action: string, held?: string) {
    if (action !== "edge" && !isPart(action))
      return move((d, take) => {
        const by = action === "extend" ? distanceAtPlayhead(d, take) : trimSteps[action];
        if (by === undefined) throw Error(`Unknown voice-over action: ${action}`);
        return by;
      }, held);
    const d = actions.selected();
    if (!hasRecording(d)) return actions.notify("Select a recorded slot first.");
    select(d);
    picked = action === "edge" ? parts[(parts.indexOf(picked) + 1) % parts.length]! : action;
    actions.changed();
  }
  /** Move the picked part by what `distance` says; null, with the reason said, moves nothing. */
  function move(distance: (d: Recorded, take: VoiceOver) => number | null, held?: string) {
    const d = actions.selected();
    if (!hasRecording(d)) return actions.notify("Select a recorded slot first.");
    select(d);
    const draft = batch.draft;
    if (draft && (draft.base.id !== d.id || draft.take.recorded.path !== owner))
      return actions.notify("Still saving the previous voice-over.");
    const take = draft?.take ?? d.slot.voiceOver;
    const by = distance(d, take);
    if (by === null) return;
    const next = moveVoice(take, { part: picked, by });
    if (value(next, picked) - value(take, picked) !== by) actions.notify(limit(picked, by, next));
    if (!sameTiming(take, next)) batch.set({ base: draft?.base ?? d, take: next }, held);
  }
  return {
    key,
    move,
    release: batch.release,
    drain: batch.drain,
    select,
    pick(part: Part) {
      picked = part;
      actions.changed();
    },
    get picked() {
      return picked;
    },
    get draft() {
      return batch.draft;
    },
  };
}

function controls(part: Part) {
  const step = (action: string, text: string, title: string) =>
    `<button data-step="${action}" title="${title}" aria-label="${part} ${title}">${text}</button>`;
  return `<div class="timing" data-part="${part}">
    <button class="pick-edge" title="Pick ${part} (${voicePicks[part]})" aria-label="Voice-over ${part}"><kbd>${voicePicks[part]}</kbd>${part}</button>
    ${step("trim-back-five", "−5", "Five frames earlier")}${step("trim-back", icon("left"), "One frame earlier")}
    ${positionBox(`voice-${part}`, part, "clock", 0)}
    ${step("trim-forward", icon("right"), "One frame later")}${step("trim-forward-five", "+5", "Five frames later")}
    ${step("extend", icon("pin"), "Set to playhead (E)")}</div>`;
}

export function voiceTrimming(actions: VoiceEdits & { seek: (out: number) => void }) {
  const { focus } = actions;
  focus.onChange(draw);
  const moves = voiceMoves({ ...actions, changed: draw });
  document.addEventListener("keyup", (e) => moves.release(e.key.toLowerCase()));
  window.addEventListener("blur", () => moves.release());
  function timing(d: Recorded) {
    const draft = moves.draft;
    return draft?.base.id === d.id && draft.take.recorded.path === d.slot.voiceOver.recorded.path
      ? draft.take
      : d.slot.voiceOver;
  }
  function draw() {
    const d = actions.selected();
    if (!hasRecording(d)) return;
    const take = timing(d);
    const active = focus.active(d) === "voice";
    for (const part of parts) {
      const row = document.querySelector(`[data-part="${part}"]`);
      if (!row) continue;
      showPosition(row.querySelector<HTMLInputElement>(".tc")!, value(take, part));
      row
        .querySelector(".pick-edge")!
        .setAttribute("aria-pressed", String(active && part === moves.picked));
      row.classList.toggle("pending", value(take, part) !== value(d.slot.voiceOver, part));
    }
  }
  function bind(root: HTMLElement, d: Recorded) {
    moves.select(d);
    root.innerHTML = `${parts.map(controls).join("")}
      <small><kbd>T</kbd> Pick <kbd>Alt + ← →</kbd> Move <kbd>E</kbd> Set here</small>`;
    for (const part of parts) {
      const row = root.querySelector<HTMLElement>(`[data-part="${part}"]`)!;
      row.onchange = (event) => {
        // The inspector's own handler takes every other field for a field of the decision.
        event.stopPropagation();
        const input = event.target as HTMLInputElement;
        const now = value(timing(d), part);
        const to = takeTyped(input, now, actions.notify);
        focus.pick("voice");
        moves.pick(part);
        if (to !== null && to !== now) moves.move(() => to - now);
        draw();
      };
      row.onclick = (event) => {
        const button =
          event.target instanceof Element && event.target.closest<HTMLElement>("button, .tc");
        if (!button) return;
        focus.pick("voice");
        moves.pick(part);
        if (button.dataset.step) moves.key(button.dataset.step);
        if (button.matches(".tc")) {
          const start = marker(actions.state(), d);
          if (start !== undefined) actions.seek(start + at(timing(d), part));
        }
      };
    }
    draw();
  }
  return {
    key: (action: string, held?: string) => {
      moves.key(action, held);
      if ((action === "edge" || isPart(action)) && hasRecording(actions.selected())) {
        focus.pick("voice");
        revealTrim();
      }
    },
    bind,
    drain: moves.drain,
    pending: () => moves.draft !== undefined,
  };
}
