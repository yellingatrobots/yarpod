import { COVER_LEG_FRAMES_DEFAULT, MUSIC_HEAD_FRAMES_MIN } from "../core/rules.ts";
import { FRAME_RATE, timecode } from "../core/time.ts";
import type { Decision, Layout, Slot } from "../core/types.ts";
import { listenControls, rollControls } from "./listening.ts";
import type { State } from "./timeline.ts";
import type { Edge } from "./trim.ts";
import { esc, icon } from "./view.ts";

type Endpoint = "start" | "end" | "at";
type Prompt = "stillPrompt" | "motionPrompt";
export type History = Map<string, Partial<Record<Prompt, string>>>;
interface Actions {
  put: (decision: Decision) => Promise<Decision | undefined>;
  jump: (source: number) => void;
  source: () => number | null;
  trim: (edge: Edge, button: HTMLButtonElement) => void;
  notify: (text: string) => void;
  slot: (button: HTMLButtonElement, decision: Extract<Decision, { slot: Slot }>) => void;
}

function timing(label: string, field: Endpoint, value: number, cut = false) {
  const nudge = (delta: number, text: string, title: string) =>
    `<button data-delta="${delta}" title="${title}" aria-label="${label} ${title}">${text}</button>`;
  const tag = cut
    ? `<button class="pick-edge" title="Trim ${label} (T switches edges)">${label}</button>`
    : `<span>${label}</span>`;
  return `<div class="timing" data-field="${field}">${tag}
    ${nudge(-FRAME_RATE, "−1s", "One second earlier")}${nudge(-1, icon("left"), "One frame earlier")}
    <button class="tc" title="Seek to this source time">${timecode(value)}</button>
    ${nudge(1, icon("right"), "One frame later")}${nudge(FRAME_RATE, "+1s", "One second later")}
    <button class="here" title="Set to playhead" aria-label="Set ${label} to playhead">${icon("pin")}</button></div>`;
}
function cutTimings(cut: Extract<Decision, { kind: "cut" }>) {
  return `<div class="trim-controls">
    ${timing("In", "start", cut.range.start, true)}
    <div class="edge-words"><span data-words="before" title="Kept before"></span><del data-words="first" title="First removed"></del></div>
    ${timing("Out", "end", cut.range.end, true)}
    <div class="edge-words"><del data-words="last" title="Last removed"></del><span data-words="after" title="Kept after"></span></div>
    <small><kbd>T</kbd> Switch edge <kbd>Alt + ← →</kbd> Trim <kbd>E</kbd> Set here</small>
  </div>`;
}
function numberField(name: string, label: string, value: number, min = 0) {
  return `<label>${label}<input type="number" name="${name}" value="${value}" min="${min}" step="1" required></label>`;
}
function choice(name: string, label: string, options: readonly string[], selected: string) {
  return `<label class="row"><b>${label}</b><select name="${name}">${options.map((value) => `<option ${selected === value ? "selected" : ""}>${esc(value)}</option>`).join("")}</select></label>`;
}
function slotEditor(slot: Slot) {
  const prompt = (
    name: Prompt,
    label: string,
  ) => `<div class="row"><label for="${name}">${label}</label><span class="grow"></span>
    <button data-slot="${name}">${icon("magic")}Enhance</button><button data-undo="${name}">Undo</button></div>
    <textarea id="${name}" name="${name}" maxlength="20000" rows="2">${esc(slot[name])}</textarea>`;
  return `<section id="voice" aria-label="Voice-over"></section>
    ${slot.voiceOver ? `<section class="listen">${rollControls("Replay")}</section>` : ""}
    <section class="slot"><div id="setup"></div>${prompt("stillPrompt", "Still prompt")}
    <button class="soft" data-slot="stills">Generate 3 stills</button>
    <div id="candidates"></div>
    ${prompt("motionPrompt", "Motion prompt")}
    <div class="row"><b>Video length</b><div id="seconds"></div></div>
    <button class="soft" data-slot="models"></button>
    <div class="generation"><button class="primary" data-slot="video"></button><button data-slot="bakeoff" class="soft">Bake-off…</button></div>
    <div id="outcome"></div>
    ${numberField("musicHeadFrames", "Sting · frames into bumper", slot.musicHeadFrames, MUSIC_HEAD_FRAMES_MIN)}</section>`;
}
const presets = ["overlay", "rail", "shelf", "loupe"] as const;
const corners = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;
function layouts(state: State, d: Decision): [string, Layout][] {
  if (d.kind !== "picture") return [];
  const list: [string, Layout][] = [
    ["Two-up", { kind: "twoUp" }],
    ["Josh", { kind: "single", host: "josh" }],
    ["Ian", { kind: "single", host: "ian" }],
  ];
  const part = state.episode.parts.find(
    (p) => p.offset <= d.range.start && d.range.end <= p.offset + p.frames,
  );
  for (const { id } of part?.shares ?? [])
    list.push([
      `Share · ${id}`,
      { kind: "share", share: id, preset: "overlay", corner: "bottomRight" },
    ]);
  return list;
}
function controls(state: State, d: Decision) {
  switch (d.kind) {
    case "cut": {
      const order = d.cover
        ? d.cover.before.host === "josh"
          ? "Josh → Ian"
          : "Ian → Josh"
        : "Off";
      return (
        choice("certainty", "Review", ["certain", "judgment"], d.certainty) +
        choice("cover", "Cover", ["Off", "Josh → Ian", "Ian → Josh"], order) +
        (d.cover
          ? `<div class="legs">${numberField("before", "Before · frames", d.cover.before.frames)}${numberField("after", "After · frames", d.cover.after.frames)}</div>`
          : "")
      );
    }
    case "picture": {
      const options = layouts(state, d);
      const layout = d.layout;
      const active =
        layout.kind === "twoUp"
          ? "Two-up"
          : layout.kind === "single"
            ? layout.host === "josh"
              ? "Josh"
              : "Ian"
            : `Share · ${layout.share}`;
      return (
        choice(
          "layout",
          "Layout",
          options.map(([label]) => label),
          active,
        ) +
        (layout.kind === "share"
          ? choice("preset", "Preset", presets, layout.preset) +
            choice("corner", "Corner", corners, layout.corner)
          : "")
      );
    }
    case "closing":
    case "segment":
      return slotEditor(d.slot);
    default:
      return "";
  }
}

export function inspector(state: State, d: Decision, extras = "") {
  const title =
    d.kind === "segment"
      ? `<input name="title" aria-label="Segment title" value="${esc(d.title)}">`
      : "";
  const positions =
    d.kind === "segment"
      ? timing("At", "at", d.at)
      : d.kind === "cut"
        ? cutTimings(d)
        : "range" in d
          ? timing("In", "start", d.range.start) + timing("Out", "end", d.range.end)
          : "";
  const preview =
    d.kind === "cut" ? "" : `<button data-act="preview">${icon("play")}Preview</button>`;
  return `<div class="editor">${d.reason ? `<p>${esc(d.reason)}</p>` : ""}${title}${d.kind === "cut" ? listenControls() : ""}${positions}${extras}${controls(state, d)}
    <div class="actions">${preview}<button data-act="loop" title="Loop (R)"></button>
    ${d.kind === "show" ? "" : `<button data-act="remove" title="Remove decision">${icon("trash")}${d.kind === "cut" ? "Restore" : "Remove"}</button>`}</div></div>`;
}

function change(
  state: State,
  d: Decision,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  history: History,
): Decision {
  const { name, value } = input;
  if (d.kind === "segment" && name === "title") return { ...d, title: value };
  if (d.kind === "cut") {
    const cover = d.cover;
    if (name === "certainty")
      return { ...d, certainty: value === "certain" ? "certain" : "judgment" };
    if (name === "cover") {
      const josh = input instanceof HTMLSelectElement && input.selectedIndex === 1;
      return {
        ...d,
        cover:
          value === "Off"
            ? null
            : {
                before: {
                  host: josh ? "josh" : "ian",
                  frames: cover?.before.frames ?? COVER_LEG_FRAMES_DEFAULT,
                },
                after: {
                  host: josh ? "ian" : "josh",
                  frames: cover?.after.frames ?? COVER_LEG_FRAMES_DEFAULT,
                },
              },
      };
    }
    if (cover && (name === "before" || name === "after"))
      return { ...d, cover: { ...cover, [name]: { ...cover[name], frames: Number(value) } } };
  }
  if ("slot" in d) {
    if (name === "musicHeadFrames")
      return { ...d, slot: { ...d.slot, musicHeadFrames: Number(value) } };
    if (name === "stillPrompt" || name === "motionPrompt") {
      history.set(d.id, { ...history.get(d.id), [name]: d.slot[name] });
      return { ...d, slot: { ...d.slot, [name]: value } };
    }
  }
  if (d.kind === "picture" && input instanceof HTMLSelectElement) {
    const i = input.selectedIndex;
    if (name === "layout") return { ...d, layout: layouts(state, d)[i]![1] };
    if (d.layout.kind === "share") {
      if (name === "preset") return { ...d, layout: { ...d.layout, preset: presets[i]! } };
      if (name === "corner") return { ...d, layout: { ...d.layout, corner: corners[i]! } };
    }
  }
  throw Error(`Unexpected ${name} on ${d.kind}`);
}

export function bindInspector(
  root: HTMLElement,
  state: State,
  selected: Decision,
  history: History,
  actions: Actions,
) {
  let fieldSave: Promise<Decision | undefined> | undefined;
  root.onchange = (event) => {
    const input = event.target;
    if (!(
      input instanceof HTMLInputElement ||
      input instanceof HTMLTextAreaElement ||
      input instanceof HTMLSelectElement
    ))
      return;
    if (!input.reportValidity()) return;
    fieldSave = actions.put(change(state, selected, input, history));
  };
  root.onclick = async (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button");
    if (!button) return;
    const d = fieldSave ? await fieldSave : selected;
    if (!d) return;
    if ("slot" in d && button.closest(".slot") && !button.dataset.undo)
      return actions.slot(button, d);
    const undo = button.dataset.undo;
    if ((undo === "stillPrompt" || undo === "motionPrompt") && "slot" in d) {
      const value = history.get(d.id)?.[undo];
      if (value === undefined) return actions.notify("No prompt edit to undo");
      if (await actions.put({ ...d, slot: { ...d.slot, [undo]: value } }))
        delete history.get(d.id)?.[undo];
      return;
    }
    const field = button.closest<HTMLElement>(".timing")?.dataset.field;
    if (field !== "at" && field !== "start" && field !== "end") return;
    if (d.kind === "cut" && field !== "at") return actions.trim(field, button);
    return move(d, field, button);
  };
  async function move(d: Decision, field: Endpoint, button: HTMLButtonElement) {
    const current =
      d.kind === "segment" ? d.at : "range" in d && field !== "at" ? d.range[field] : null;
    if (current === null) throw Error("Missing decision endpoint");
    if (button.classList.contains("tc")) return actions.jump(current);
    const value = button.dataset.delta ? current + Number(button.dataset.delta) : actions.source();
    if (value === null) return;
    if (value < 0 || value > state.episode.frames) return actions.notify("Outside the recording");
    if (d.kind === "segment") await actions.put({ ...d, at: value });
    else if ("range" in d) await actions.put({ ...d, range: { ...d.range, [field]: value } });
  }
}
