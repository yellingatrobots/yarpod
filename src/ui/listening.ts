import {
  contains,
  FRAME_RATE,
  frameToSeconds,
  timecode,
  type Frame,
  type Range,
} from "../core/time.ts";
import type { CutDecision, Decision, SegmentDecision } from "../core/types.ts";
import { withoutCut } from "./api.ts";
import type { player } from "./player.ts";
import { stingReplay } from "./sting.ts";
import type { State } from "./timeline.ts";
import {
  audition,
  cutEdges,
  defaultRoll,
  el,
  errorText,
  icon,
  modeNames,
  type Mode,
} from "./view.ts";

interface Actions {
  show: () => State;
  selected: () => Decision;
  changed: () => void;
  /** Playback left the pass, by Esc or by going elsewhere. */
  ended: () => void;
  notify: (message: string) => void;
}
interface Pass {
  mode: Mode;
  cut: CutDecision;
  edges: Range;
  span: Range;
}
const sides = ["before", "after"] as const;
type RollGroup = "cut" | "transition";
const key = (group: RollGroup, side: (typeof sides)[number]) =>
  `yarpod.${group === "cut" ? "roll" : group}.${side}`;

function readRoll(group: RollGroup, notify: Actions["notify"]) {
  const roll = { ...defaultRoll };
  try {
    for (const side of sides) {
      const seconds = Number(localStorage.getItem(key(group, side)));
      if (seconds >= 0.25 && seconds <= 30 && Number.isInteger(seconds * 4))
        roll[side] = seconds * FRAME_RATE;
    }
  } catch (error) {
    notify(`Cannot read ${group} replay settings: ${errorText(error)}`);
  }
  return roll;
}

export function rollControls(label: "Play around" | "Replay") {
  const roll = sides.map(
    (side) =>
      `<label><input name="${side}Roll" type="number" min="0.25" max="30" step="0.25" required> s ${side}</label>`,
  );
  return `<div class="roll"><small>${label}</small>${roll.join("")}</div>`;
}

export function listenControls() {
  const button = (mode: Mode, shortcut: string) =>
    `<button data-act="${mode}">${modeNames[mode]} <kbd>${shortcut}</kbd></button>`;
  return `<section class="listen"><div>${button("uncut", "U")}${button("only", "C")}${button("around", "A")}</div>
    ${rollControls("Play around")}</section>`;
}

export function listening(preview: ReturnType<typeof player>, actions: Actions) {
  let pass: Pass | { mode: "transition"; source: Range; span: Range } | null = null;
  let pending: Mode | null = null;
  let serial = 0;
  const rolls = {
    cut: readRoll("cut", actions.notify),
    transition: readRoll("transition", actions.notify),
  };
  const currentGroup = () => (actions.selected().kind === "cut" ? "cut" : "transition");

  function bind() {
    if (!document.querySelector(".listen .roll")) return;
    const group = currentGroup();
    const roll = rolls[group];
    for (const side of sides) {
      const input = el<HTMLInputElement>(`[name="${side}Roll"]`);
      input.value = String(frameToSeconds(roll[side]));
      input.onchange = (event) => {
        event.stopPropagation();
        if (!input.reportValidity()) return;
        roll[side] = input.valueAsNumber * FRAME_RATE;
        try {
          localStorage.setItem(key(group, side), input.value);
        } catch (error) {
          actions.notify(`Cannot remember replay settings: ${errorText(error)}`);
        }
      };
    }
    buttons();
  }
  function buttons() {
    for (const button of document.querySelectorAll<HTMLButtonElement>(".listen button"))
      button.setAttribute("aria-pressed", String(button.dataset.act === (pending ?? pass?.mode)));
  }
  function draw() {
    buttons();
    const bar = el("#listening");
    const label = el("#pass");
    const video = el("#monitor video");
    if (!pass) {
      label.textContent = bar.textContent = "";
      video.setAttribute("aria-label", "Finished show");
      return;
    }
    const name = pass.mode === "transition" ? "Transition" : modeNames[pass.mode];
    const source = pass.mode === "transition" ? pass.source : pass.cut.range;
    const clock = pass.mode === "transition" ? "Take" : "Source";
    const [from, to] = pass.mode === "transition" ? ["In", "Out"] : ["Stop", "Start"];
    const timings = `${from} ${timecode(source.start)} · ${to} ${timecode(source.end)}`;
    label.textContent = `${name} · ${timings}`;
    video.setAttribute("aria-label", label.textContent);
    bar.innerHTML = `<b>${name}</b><span>${clock} · ${timings}</span><button data-act="leave" title="Return to finished show (Esc)">Show <kbd>Esc</kbd>${icon("close")}</button>`;
  }
  function transition(repeat = preview.looping) {
    // Revising a loop already restarted it before the save callback ran.
    if (repeat && preview.looping && pass?.mode === "transition") return;
    const d = actions.selected();
    if (!("slot" in d) || !d.slot.voiceOver) throw Error("No voice-over selected");
    if (d.kind === "segment" && !d.slot.video)
      return actions.notify("Add a video to hear this voice-over in the show.");
    const span = audition(actions.show(), d, "around", rolls.transition);
    if (!span) return actions.notify("The slot has no frames in the show.");
    pass = { mode: "transition", source: d.slot.voiceOver.range, span };
    preview.audition(span, repeat, true);
    actions.changed();
  }
  async function play(mode: Mode, repeat = preview.looping) {
    const cut = actions.selected();
    if (cut.kind !== "cut") return actions.notify("Select a cut first.");
    const request = ++serial;
    pending = mode;
    preview.pause();
    buttons();
    try {
      const show = actions.show();
      const restored = mode !== "around";
      const same = preview.state.without === (restored ? cut.id : undefined);
      const screen = same ? preview.state : restored ? await withoutCut(show, cut.id) : show;
      if (request !== serial) return;
      const span = audition(screen, cut, mode, rolls.cut)!;
      pass = { cut, mode, span, edges: cutEdges(screen, cut, mode) };
      if (!same) preview.replace(screen, restored ? cut.id : undefined);
      preview.audition(span, repeat, true);
      actions.changed();
    } catch (error) {
      if (request === serial) actions.notify(errorText(error));
    } finally {
      if (request === serial) {
        pending = null;
        buttons();
      }
    }
  }
  function clear() {
    serial++;
    pending = null;
    if (pass) {
      preview.pause();
      preview.setLoop(null);
      pass = null;
    }
  }
  /**
   * The show changed. A loop over the decision still selected goes on, from
   * the top; a pass played once ends, as does a loop over any other decision.
   */
  function revise(kept: boolean) {
    const mode = pass?.mode;
    const looping = kept && preview.looping;
    const show = actions.show();
    const selected = actions.selected();
    clear();
    preview.replace(show);
    if (!looping) return preview.setLoop(null);
    if (mode === "transition") {
      if ("slot" in selected && selected.slot.voiceOver) transition(true);
      return;
    }
    if (mode && selected.kind === "cut") return void play(mode, true);
    preview.setLoop(audition(show, selected, "around", rolls[currentGroup()]));
  }
  function leave() {
    if (!pass && !pending) return false;
    clear();
    if (preview.state.without) preview.replace(actions.show());
    actions.ended();
    actions.changed();
    return true;
  }
  /** Inside the span the pass goes on from there. Outside it the pass ends. */
  function seek(out: Frame) {
    const at = Math.max(0, Math.min(out, preview.state.timeline.frames - 1));
    if (pass && contains(pass.span, at)) return preview.seek(at, pass.span);
    preview.seek(at);
    leave();
  }
  function reverse(speed: number) {
    leave();
    preview.play(speed);
  }
  /** Plays a span of the finished show once, in place of any pass. */
  function hear(span: Range) {
    leave();
    preview.audition(span, false);
  }
  function replaySting(segment: SegmentDecision) {
    const repeat = preview.looping;
    leave();
    preview.audition(stingReplay(actions.show(), segment, rolls.transition), repeat, true);
  }
  return {
    bind,
    draw,
    transition,
    replaySting,
    play,
    seek,
    step(by: -1 | 1) {
      const out = preview.frame() + by;
      const frames = preview.state.timeline.frames;
      seek(out);
      // Leaving a restored pass may have put the playhead on a different output clock.
      if (out >= 0 && out < frames) preview.scrub();
    },
    reverse,
    hear,
    leave,
    revise,
    get roll() {
      return rolls[currentGroup()];
    },
    get mode() {
      return pending ?? (pass?.mode === "transition" ? undefined : pass?.mode);
    },
    get pass() {
      return pass?.mode === "transition" ? null : pass;
    },
  };
}
