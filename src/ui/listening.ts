import { FRAME_RATE, frameToSeconds, timecode, type Range } from "../core/time.ts";
import type { CutDecision, Decision } from "../core/types.ts";
import { withoutCut } from "./api.ts";
import type { player } from "./player.ts";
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
  notify: (message: string) => void;
}
interface Pass {
  mode: Mode;
  cut: CutDecision;
  edges: Range;
  span: Range;
}
const sides = ["before", "after"] as const;
const key = (side: string) => `yarpod.roll.${side}`;

export function listenControls() {
  const button = (mode: Mode, shortcut: string) =>
    `<button data-act="${mode}">${modeNames[mode]} <kbd>${shortcut}</kbd></button>`;
  const roll = sides.map(
    (side) =>
      `<label><input name="${side}Roll" type="number" min="0.25" max="30" step="0.25" required> s ${side}</label>`,
  );
  return `<section class="listen"><div>${button("uncut", "U")}${button("only", "C")}${button("around", "A")}</div>
    <div class="roll"><small>Play around</small>${roll.join("")}</div></section>`;
}

export function listening(preview: ReturnType<typeof player>, actions: Actions) {
  let pass: Pass | null = null;
  let pending: Mode | null = null;
  let serial = 0;
  const roll = { ...defaultRoll };
  try {
    for (const side of sides) {
      const seconds = Number(localStorage.getItem(key(side)));
      if (seconds >= 0.25 && seconds <= 30 && Number.isInteger(seconds * 4))
        roll[side] = seconds * FRAME_RATE;
    }
  } catch (error) {
    actions.notify(`Cannot read play-around settings: ${errorText(error)}`);
  }

  function bind() {
    if (actions.selected().kind !== "cut") return;
    for (const side of sides) {
      const input = el<HTMLInputElement>(`[name="${side}Roll"]`);
      input.value = String(frameToSeconds(roll[side]));
      input.onchange = (event) => {
        event.stopPropagation();
        if (!input.reportValidity()) return;
        roll[side] = input.valueAsNumber * FRAME_RATE;
        try {
          localStorage.setItem(key(side), input.value);
        } catch (error) {
          actions.notify(`Cannot remember play-around settings: ${errorText(error)}`);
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
    const name = modeNames[pass.mode];
    const source = pass.cut.range;
    const timings = `In ${timecode(source.start)} · Out ${timecode(source.end)}`;
    label.textContent = `${name} · ${timings}`;
    video.setAttribute("aria-label", label.textContent);
    bar.innerHTML = `<b>${name}</b><span>Source · ${timings}</span><button data-act="leave" title="Return to finished show (Esc)">Show <kbd>Esc</kbd>${icon("close")}</button>`;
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
      const span = audition(screen, cut, mode, roll)!;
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
  function leave() {
    if (!pass && !pending) return false;
    clear();
    if (preview.state.without) preview.replace(actions.show());
    actions.changed();
    return true;
  }
  return {
    bind,
    draw,
    play,
    leave,
    clear,
    roll,
    get mode() {
      return pending ?? pass?.mode;
    },
    get pass() {
      return pass;
    },
  };
}
