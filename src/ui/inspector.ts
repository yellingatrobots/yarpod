import { outOfCuts } from "../core/around.ts";
import { segmentAt } from "../core/segment-cut.ts";
import {
  COVER_LEG_FRAMES_DEFAULT,
  EPISODE_TITLE_CHARS_MAX,
  SIGN_LEAD,
  SIGN_START,
  STILLS_COUNT_DEFAULT,
} from "../core/rules.ts";
import { plainShare } from "../core/share.ts";
import { FRAME_RATE, lengthOf } from "../core/time.ts";
import {
  HOSTS,
  type CutDecision,
  type Decision,
  type Layout,
  type OpeningDecision,
  type PictureDecision,
  type Slot,
} from "../core/types.ts";
import { CAST_LINE, castMark } from "./cast.ts";
import { heardTiming, trimOf } from "./cut-audio.ts";
import { framingRows } from "./framing.ts";
import { isEdge, picks, type Edge } from "./keys.ts";
import { listenControls, rollControls } from "./listening.ts";
import { VARIETY_FIELD } from "./variety.ts";
import { countField, planField } from "./stills.ts";
import { stingRow } from "./sting.ts";
import { openingOf, type State } from "./timeline.ts";
import { positionBox, takeTyped } from "./typed.ts";
import { enhanceLabel, esc, hostName, icon } from "./view.ts";

type Prompt = "stillPrompt" | "motionPrompt";
interface Actions {
  put: (decision: Decision) => Promise<Decision | undefined>;
  /** The selected decision once a move of its share is saved, while one waits to be; else null. */
  placing: () => Promise<Decision | undefined> | null;
  jump: (source: number) => void;
  source: () => number | null;
  trim: (edge: Edge, control: HTMLElement) => void;
  /** An edge of a cut was typed in its box. */
  typed: (edge: Edge, input: HTMLInputElement) => void;
  /** The sting's row: a control of it was clicked, or a position typed in its box. */
  sting: { button: (control: HTMLElement) => void; typed: (input: HTMLInputElement) => void };
  notify: (text: string) => void;
  /** `count` is the number of stills in its box when the button was clicked. */
  slot: (
    button: HTMLButtonElement,
    decision: Extract<Decision, { slot: Slot }>,
    count: number | undefined,
  ) => void;
}

function timing(label: string, field: Edge | "at", value: number, cut = false) {
  const nudge = (delta: number, text: string, title: string) =>
    `<button data-delta="${delta}" title="${title}" aria-label="${label} ${title}">${text}</button>`;
  const pick = cut && field !== "at" ? picks[field] : null;
  const tag = pick
    ? `<button class="pick-edge" title="Trim ${label} (${pick.key})" aria-label="${label}"><kbd>${pick.key}</kbd>${label}</button>`
    : `<span>${label}</span>`;
  const audio = pick && "host" in pick;
  const step = audio ? 5 : FRAME_RATE;
  const text = audio ? "5" : "1s";
  const amount = audio ? "Five frames" : "One second";
  return `<div class="timing" data-field="${field}">${tag}
    ${nudge(-step, `−${text}`, `${amount} earlier`)}${nudge(-1, icon("left"), "One frame earlier")}
    ${positionBox(field, label, audio ? "frames" : "clock", value)}
    ${nudge(1, icon("right"), "One frame later")}${nudge(step, `+${text}`, `${amount} later`)}
    <button class="here" title="Set to playhead" aria-label="Set ${label} to playhead">${icon("pin")}</button></div>`;
}
function cutTimings(cut: ReturnType<typeof heardTiming>, segment: boolean) {
  const audio = HOSTS.map(
    (host) => `<div class="audio-pair ${host}">
    ${timing(`${hostName[host]} audio · Stop`, `${host}-in`, cut.audio[host].in, true)}
    ${timing(`${hostName[host]} audio · Start`, `${host}-out`, cut.audio[host].out, true)}
  </div>`,
  );
  return `<div class="trim-controls">
    ${timing("Stop", "start", cut.range.start, true)}
    <div class="edge-words"><span data-words="before" title="Kept before"></span><del data-words="first" title="First removed"></del></div>
    ${timing("Start", "end", cut.range.end, true)}
    <div class="edge-words"><del data-words="last" title="Last removed"></del><span data-words="after" title="Kept after"></span></div>
    ${segment ? timing("Move both", "at", cut.range.end) : ""}
    <div class="row audio-heading"><small>Frames from the cut</small>
      <button data-act="reset-audio" title="Put both hosts’ audio back at the cut’s Stop and Start">Put audio back at the cut</button>
    </div>
    ${audio.join("")}
    <small><kbd>T</kbd> Switch edge <kbd>Alt + ← →</kbd> Trim <kbd>E</kbd> Set here</small>
  </div>`;
}
function numberField(name: string, label: string, value: number) {
  return `<label>${label}<input type="number" name="${name}" value="${value}" min="0" step="1" required></label>`;
}
function pictureChange(offset: number, most: number) {
  return `<label class="row" title="The picture changes this many frames after the sound of the cut. A minus changes it before."><b>Picture change</b>
    <span class="offset"><input type="number" name="coverOffset" value="${offset}" min="${-most}" max="${most}" step="1" required> frames ${offset < 0 ? "before" : "after"} the cut</span></label>`;
}
function choice(name: string, label: string, options: readonly string[], selected: string) {
  return `<label class="row"><b>${label}</b><select name="${name}">${options.map((value) => `<option ${selected === value ? "selected" : ""}>${esc(value)}</option>`).join("")}</select></label>`;
}
function slotEditor(d: Extract<Decision, { slot: Slot }>) {
  const { slot } = d;
  const prompt = (
    name: Prompt,
    label: string,
  ) => `<div class="row"><label for="${name}">${label}</label><span class="grow"></span>
    <button data-slot="${name}">${enhanceLabel(false)}</button><button data-undo="${name}">Undo</button></div>
    <textarea id="${name}" name="${name}" maxlength="20000" rows="2"${name === "stillPrompt" ? ` ${castMark("normal")}` : ""}>${esc(slot[name])}</textarea>${name === "stillPrompt" ? CAST_LINE : ""}`;
  return `<section id="voice" aria-label="Voice-over"></section>
    ${slot.voiceOver && !trimOf(d) ? `<section class="listen">${rollControls()}</section>` : ""}
    <section class="slot"><div id="setup"></div>${prompt("stillPrompt", "Still prompt")}
    <div class="stills-ask"><button class="soft" data-slot="stills"></button>${countField(STILLS_COUNT_DEFAULT)}</div>${planField('data-slot="plain"')}${VARIETY_FIELD}
    <p id="stills-status" class="stills-status" role="status"></p>
    <div id="candidates"></div>
    <details class="elsewhere"><summary></summary><div class="candidates"></div></details>
    <div class="seed"></div>
    ${prompt("motionPrompt", "Motion prompt")}
    <div class="row"><b>Video length</b><div id="seconds"></div></div>
    <button class="soft" data-slot="models"></button>
    <div class="generation"><button class="primary" data-slot="video"></button><button data-slot="bakeoff" class="soft">Bake-off…</button></div>
    <p class="cost" role="status"></p>
    <div id="videos" class="tiles"></div>
    <div id="outcome"></div></section>`;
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
  for (const { id } of part?.shares ?? []) list.push([`Share · ${id}`, plainShare(id)]);
  return list;
}
const credits = ["show", "coding"] as const;
const creditNames = { show: "Show credits", coding: "Coding credits" };
/** Late enough on the sign to be past the camera's move to it. */
const SIGN_SEEN = SIGN_START + FRAME_RATE;
function openingEditor(state: State, d: OpeningDecision) {
  const names = credits.map((name) => creditNames[name]);
  const start = openingOf(state)?.out.start ?? 0;
  const sign =
    d.credits === "coding"
      ? `<label class="sign"><b>Name of the episode</b>
    <input name="title" value="${esc(d.title)}" maxlength="${EPISODE_TITLE_CHARS_MAX}" placeholder="Big Pickling a Homepage" autocomplete="off"></label>
    <div class="row"><small>On the sign, under “${SIGN_LEAD}”</small>
    <button class="soft" data-act="seek" data-id="${start + SIGN_SEEN}">See the sign</button></div>`
      : "";
  return choice("credits", "Credits", names, creditNames[d.credits]) + sign;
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
          ? `<div class="legs">${numberField("before", "Before · frames", d.cover.before.frames)}${numberField("after", "After · frames", d.cover.after.frames)}</div>${pictureChange(d.cover.offset ?? 0, lengthOf(d.range))}`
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
            choice("corner", "Corner", corners, layout.corner) +
            framingRows(state, d)
          : "") +
        `<label class="covers" title="At a cut in this stretch, show the hosts alone on either side of it as its cover says"><input type="checkbox" name="covers" ${d.covers ? "checked" : ""}> Cuts in this stretch keep their covers</label>`
      );
    }
    case "opening":
      return openingEditor(state, d);
    case "closing":
    case "segment":
      return slotEditor(d);
    default:
      return "";
  }
}

const removeNames: Partial<Record<Decision["kind"], string>> = { cut: "Restore", mute: "Unmute" };

export function inspector(state: State, d: Decision, extras = "") {
  const title =
    d.kind === "segment"
      ? `<input name="title" aria-label="Segment title" value="${esc(d.title)}">`
      : "";
  const join = trimOf(d);
  const positions = join
    ? cutTimings(heardTiming(state, join), join.kind === "segment")
    : d.kind === "segment"
      ? timing("At", "at", d.at)
      : "range" in d
        ? timing("In", "start", d.range.start) + timing("Out", "end", d.range.end)
        : "";
  // The closing has the show's own sound under it, and no sting to place.
  const sting = d.kind === "segment" ? stingRow(d.slot.musicHeadFrames) : "";
  const preview =
    d.kind === "cut" ? "" : `<button data-act="preview">${icon("play")}Preview</button>`;
  return `<div class="editor">${d.reason ? `<p>${esc(d.reason)}</p>` : ""}${title}${join ? listenControls(join) : ""}${positions}${sting}${extras}${controls(state, d)}
    <div class="actions">${preview}<button data-act="loop" title="Loop (R)"></button>
    ${d.kind === "show" ? "" : `<button data-act="remove" title="Remove decision">${icon("trash")}${removeNames[d.kind] ?? "Remove"}</button>`}</div></div>`;
}

/** A cut with one of its own fields as typed; undefined for a field it does not have. */
function changeCut(d: CutDecision, name: string, value: string): CutDecision | undefined {
  const { cover } = d;
  if (name === "certainty")
    return { ...d, certainty: value === "certain" ? "certain" : "judgment" };
  if (name === "cover") {
    if (value === "Off") return { ...d, cover: null };
    const [before, after] = value === "Josh → Ian" ? HOSTS : HOSTS.toReversed();
    const frames = COVER_LEG_FRAMES_DEFAULT;
    return {
      ...d,
      cover: {
        ...cover,
        before: { frames, ...cover?.before, host: before! },
        after: { frames, ...cover?.after, host: after! },
      },
    };
  }
  if (!cover) return undefined;
  if (name === "coverOffset") {
    const { before, after } = cover;
    const offset = Number(value);
    return { ...d, cover: offset === 0 ? { before, after } : { before, after, offset } };
  }
  if (name === "before" || name === "after")
    return { ...d, cover: { ...cover, [name]: { ...cover[name], frames: Number(value) } } };
  return undefined;
}

/** A picture decision with one of its fields as chosen; undefined for a field it does not have. */
function changePicture(
  state: State,
  d: PictureDecision,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
): PictureDecision | undefined {
  if (input instanceof HTMLInputElement && input.name === "covers") {
    const { covers: _, ...rest } = d;
    return input.checked ? { ...rest, covers: true } : rest;
  }
  if (!(input instanceof HTMLSelectElement)) return undefined;
  const i = input.selectedIndex;
  if (input.name === "layout") return { ...d, layout: layouts(state, d)[i]![1] };
  if (d.layout.kind !== "share") return undefined;
  // A preset has an area of its own, and a share starts in it as the preset has it.
  if (input.name === "preset") {
    const { share, corner } = d.layout;
    return { ...d, layout: { ...plainShare(share), corner, preset: presets[i]! } };
  }
  if (input.name === "corner") return { ...d, layout: { ...d.layout, corner: corners[i]! } };
  return undefined;
}

function change(
  state: State,
  d: Decision,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
): Decision {
  const { name, value } = input;
  if (d.kind === "segment" && name === "title") return { ...d, title: value };
  if (d.kind === "cut") {
    const changed = changeCut(d, name, value);
    if (changed) return changed;
  }
  if ("slot" in d) {
    if (name === "stillPrompt" || name === "motionPrompt") {
      return { ...d, slot: { ...d.slot, [name]: value } };
    }
  }
  if (d.kind === "picture") {
    const changed = changePicture(state, d, input);
    if (changed) return changed;
  }
  if (d.kind === "opening") {
    if (name === "title") return { ...d, title: value };
    if (input instanceof HTMLSelectElement) return { ...d, credits: credits[input.selectedIndex]! };
  }
  throw Error(`Unexpected ${name} on ${d.kind}`);
}

export function bindInspector(
  root: HTMLElement,
  state: State,
  selected: Decision,
  actions: Actions,
) {
  let fieldSave: Promise<Decision | undefined> | undefined;
  /** An edit of the decision as it is, after a move of its share that waits to be saved. */
  async function settled(edit: (d: Decision) => Promise<Decision | undefined>) {
    const placing = actions.placing();
    const d = placing ? await placing : selected;
    return d?.id === selected.id ? edit(d) : undefined;
  }
  root.onchange = (event) => {
    const input = event.target;
    if (!(
      input instanceof HTMLInputElement ||
      input instanceof HTMLTextAreaElement ||
      input instanceof HTMLSelectElement
    ))
      return;
    if (!input.reportValidity()) return;
    if (input instanceof HTMLInputElement && input.matches(".tc")) return typed(input);
    fieldSave = settled((d) => actions.put(change(state, d, input)));
  };
  root.onclick = async (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>("button, .tc");
    if (!button) return;
    // The first click takes the whole position, to type over it; the next one a place in it.
    if (button instanceof HTMLInputElement && button.selectionStart === button.selectionEnd)
      button.select();
    // Read at the click: a box can be changed while the save before it is awaited.
    const count = root.querySelector<HTMLInputElement>('.slot [name="stillCount"]')?.valueAsNumber;
    // What the page does with the decision, such as to remove it, waits for no save of ours.
    const placing = button.dataset.act === undefined ? actions.placing() : null;
    const d = await (fieldSave ?? placing ?? selected);
    if (!d) return;
    if (
      button instanceof HTMLButtonElement &&
      "slot" in d &&
      button.closest(".slot") &&
      !button.dataset.undo
    )
      return actions.slot(button, d, count);
    const undo = button.dataset.undo;
    if ((undo === "stillPrompt" || undo === "motionPrompt") && "slot" in d) {
      const value = state.undo[d.id]?.[undo];
      if (value === undefined) return actions.notify("No prompt edit to undo");
      await actions.put({ ...d, slot: { ...d.slot, [undo]: value } });
      return;
    }
    const field = button.closest<HTMLElement>(".timing")?.dataset.field;
    if (field === "sting") return actions.sting.button(button);
    if (field !== undefined) return move(d, field, button);
  };
  const endpoint = (field: string) => {
    if (selected.kind === "segment") return selected.at;
    return "range" in selected && (field === "start" || field === "end")
      ? selected.range[field]
      : null;
  };
  function typed(input: HTMLInputElement) {
    const field = input.closest<HTMLElement>(".timing")?.dataset.field;
    if (field === undefined) return;
    if (field === "sting") return actions.sting.typed(input);
    if (trimOf(selected) && isEdge(field)) return actions.typed(field, input);
    const now = endpoint(field);
    if (now === null) throw Error(`Unexpected decision endpoint: ${field}`);
    const to = takeTyped(input, now, actions.notify);
    if (to !== null && to !== now) fieldSave = settled((d) => place(d, field, to));
  }
  async function place(d: Decision, field: string, to: number) {
    if (to < 0 || to > state.episode.frames) {
      actions.notify("Outside the recording");
      return undefined;
    }
    if (d.kind === "segment") {
      const at = outOfCuts(state.decisions, to);
      if (at !== to) actions.notify("That is inside a cut: the segment starts right at its Start.");
      // What it removes before it goes with it.
      return at === d.at ? d : actions.put(segmentAt(state.decisions, d, at));
    }
    if (!("range" in d)) throw Error("Missing decision endpoint");
    return actions.put({ ...d, range: { ...d.range, [field]: to } });
  }
  async function move(d: Decision, field: string, button: HTMLElement) {
    if (trimOf(d) && isEdge(field)) return actions.trim(field, button);
    if (field !== "at" && field !== "start" && field !== "end")
      throw Error(`Unexpected decision endpoint: ${field}`);
    const current =
      d.kind === "segment" ? d.at : "range" in d && field !== "at" ? d.range[field] : null;
    if (current === null) throw Error("Missing decision endpoint");
    if (button.classList.contains("tc")) return actions.jump(current);
    const value = button.dataset.delta ? current + Number(button.dataset.delta) : actions.source();
    if (value !== null) await place(d, field, value);
  }
}
