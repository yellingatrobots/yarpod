import { contains, FRAME_RATE, isEmpty, timecode, type Frame, type Range } from "../core/time.ts";
import type { CutDecision, Decision } from "../core/types.ts";
import { withoutCut } from "./api.ts";
import { asCut, trimOf, type Join } from "./cut-audio.ts";
import type { player } from "./player.ts";
import type { Places } from "./place.ts";
import type { State } from "./timeline.ts";
import { audition, cutEdges, el, errorText, icon, modeNames, type Mode } from "./view.ts";

interface Actions {
  show: () => State;
  selected: () => Decision;
  changed: () => void;
  /** Playback left the pass, by Esc or by going elsewhere. */
  notify: (message: string) => void;
  places: Pick<Places, "preferences" | "prefer">;
}
interface Pass {
  mode: Mode;
  cut: CutDecision;
  edges: Range;
  span: Range;
}
const sides = ["before", "after"] as const;
type RollGroup = "cut" | "transition";
const preferenceOf = { cut: "cutRoll", transition: "transitionRoll" } as const;

export function rollControls() {
  const roll = sides.map(
    (side) =>
      `<label><input name="${side}Roll" type="number" min="0.25" max="30" step="0.25" required> s ${side}</label>`,
  );
  return `<div class="roll"><small>Play around</small>${roll.join("")}</div>`;
}

export function listenControls(join: Join) {
  const empty = isEmpty(asCut(join).range);
  const button = (mode: Mode, shortcut: string) =>
    `<button data-act="${mode}"${mode === "only" && empty ? ' disabled title="No frames removed"' : ""}>${modeNames[mode]} <kbd>${shortcut}</kbd></button>`;
  return `<section class="listen"><div>${button("uncut", "U")}${button("only", "C")}${button("around", "A")}</div>
    ${rollControls()}</section>`;
}

export function listening(preview: ReturnType<typeof player>, actions: Actions) {
  let pass: Pass | { mode: "transition"; source: Range; take: boolean; span: Range } | null = null;
  let pending: Mode | null = null;
  let serial = 0;
  const { places } = actions;
  /** The preference is in seconds; a pass is in frames. */
  const rollOf = (group: RollGroup) => {
    const { before, after } = places.preferences[preferenceOf[group]];
    return { before: before * FRAME_RATE, after: after * FRAME_RATE };
  };
  const currentGroup = () => (actions.selected().kind === "cut" ? "cut" : "transition");

  function bind() {
    if (!document.querySelector(".listen .roll")) return;
    const group = currentGroup();
    for (const side of sides) {
      const input = el<HTMLInputElement>(`[name="${side}Roll"]`);
      input.value = String(places.preferences[preferenceOf[group]][side]);
      input.onchange = (event) => {
        event.stopPropagation();
        if (!input.reportValidity()) return;
        const name = preferenceOf[group];
        places.prefer(name, { ...places.preferences[name], [side]: input.valueAsNumber });
      };
    }
    buttons();
  }
  function buttons() {
    const active = pending ?? (pass?.mode === "transition" ? "around" : pass?.mode);
    for (const button of document.querySelectorAll<HTMLButtonElement>(".listen button"))
      button.setAttribute("aria-pressed", String(button.dataset.act === active));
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
    const take = pass.mode === "transition" && pass.take;
    const clock = take ? "Take" : "Source";
    const [from, to] = take ? ["In", "Out"] : ["Stop", "Start"];
    const timings = `${from} ${timecode(source.start)} · ${to} ${timecode(source.end)}`;
    label.textContent = `${name} · ${timings}`;
    video.setAttribute("aria-label", label.textContent);
    bar.innerHTML = `<b>${name}</b><span>${clock} · ${timings}</span><button data-act="leave" title="Return to finished show (Esc)">Show <kbd>Esc</kbd>${icon("close")}</button>`;
  }
  function transition(repeat = preview.looping) {
    const d = actions.selected();
    if (!("slot" in d)) throw Error("No slot selected");
    if (d.kind === "segment" && !d.slot.video)
      return actions.notify("Add a video to hear this voice-over in the show.");
    const source = d.slot.voiceOver?.range ?? (d.kind === "segment" ? asCut(d).range : null);
    if (!source) throw Error("No voice-over selected");
    const show = actions.show();
    const span = audition(show, d, "around", rollOf("transition"));
    if (!span) return actions.notify("The slot has no frames in the show.");
    // Around must replace a restored pass, even if its request is still on the way.
    clear();
    if (preview.state.without) preview.replace(show);
    pass = { mode: "transition", source, take: !!d.slot.voiceOver, span };
    preview.audition(span, repeat, true);
    actions.changed();
  }
  async function play(mode: Mode, repeat = preview.looping) {
    const join = trimOf(actions.selected());
    if (!join) return actions.notify("Select a cut first.");
    if (mode === "around" && join.kind === "segment" && join.slot.video) return transition(repeat);
    const cut = asCut(join);
    if (mode === "only" && isEmpty(cut.range)) return actions.notify("No frames removed.");
    const request = ++serial;
    pending = mode;
    const wanted = preview.standBy();
    buttons();
    try {
      const show = actions.show();
      const restored = mode !== "around";
      const same = preview.state.without === (restored ? cut.id : undefined);
      const screen = same ? preview.state : restored ? await withoutCut(show, cut.id) : show;
      // Another pass was asked for, or playback was stopped meanwhile: this one does not start.
      if (request !== serial || !wanted()) return;
      const span = audition(screen, cut, mode, rollOf(currentGroup()))!;
      pass = { cut, mode, span, edges: cutEdges(screen, cut, mode) };
      if (!same) preview.replace(screen, restored ? cut.id : undefined);
      preview.audition(span, repeat, true);
      actions.changed();
    } catch (error) {
      if (request === serial) actions.notify(errorText(error));
    } finally {
      if (request === serial) {
        preview.standDown();
        pending = null;
        buttons();
      }
    }
  }
  function clear() {
    serial++;
    pending = null;
    preview.standDown();
    if (pass) {
      preview.pause();
      preview.setLoop(null);
      pass = null;
    }
  }
  /**
   * The show changed. A loop that runs over the decision still selected goes
   * on, from the top; a pass played once ends, as does a loop over any other
   * decision. One that was paused stays paused: no edit starts to play.
   */
  function revise(kept: boolean) {
    const mode = pass?.mode;
    const looping = kept && preview.looping;
    const running = preview.rate !== 0;
    const show = actions.show();
    const selected = actions.selected();
    clear();
    preview.replace(show);
    if (!looping) return preview.setLoop(null);
    const heard = "slot" in selected && (selected.slot.voiceOver || selected.slot.video);
    if (running && mode === "transition" && heard) return transition(true);
    if (running && mode && mode !== "transition" && trimOf(selected)) return void play(mode, true);
    // A loop without a pass, or one whose pass the change took away.
    const span = audition(show, selected, "around", rollOf(currentGroup()));
    if (running && span) preview.audition(span, true);
    else preview.setLoop(span);
  }
  function leave() {
    if (!pass && !pending) return false;
    clear();
    if (preview.state.without) preview.replace(actions.show());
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
  return {
    bind,
    draw,
    transition,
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
      return rollOf(currentGroup());
    },
    get mode() {
      return pending ?? (pass?.mode === "transition" ? undefined : pass?.mode);
    },
    get pass() {
      return pass?.mode === "transition" ? null : pass;
    },
  };
}
