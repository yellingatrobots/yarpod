// What is to differ between the stills of a set: a list for each part, under
// every button that makes stills. One setting for the episode, kept in the log.
import {
  entryName,
  OFF,
  RANDOM,
  VARIETY,
  VARIETY_OFF,
  VARIETY_PARTS,
  VARIETY_RANDOM,
  type Variety,
  type VarietyPart,
} from "../core/variety.ts";
import { esc } from "./view.ts";

export type Style = Partial<Record<VarietyPart, string>>;

/** One line on the setting, for when its lists are folded away. */
export function varietySummary(variety: Variety): string {
  const random = VARIETY_PARTS.filter((part) => variety[part] === RANDOM);
  const chosen = VARIETY_PARTS.filter((part) => variety[part] !== RANDOM && variety[part] !== OFF);
  if (random.length === VARIETY_PARTS.length) return "everything random";
  if (random.length + chosen.length === 0) return "off, your prompt as written";
  const names = random.map((part) => VARIETY[part].name.toLowerCase());
  return [
    ...(names.length ? [`random ${names.join(", ")}`] : []),
    ...chosen.map((part) => variety[part]),
  ].join(" · ");
}

function partField(part: VarietyPart) {
  const { name, entries } = VARIETY[part];
  const option = (value: string, label: string, title = "") =>
    `<option value="${esc(value)}"${title ? ` title="${esc(title)}"` : ""}>${esc(label)}</option>`;
  const own = entries.map((entry) => option(entryName(entry), entryName(entry), entry));
  return `<label>${name}<select data-variety="${part}">${option(OFF, "Off")}${option(RANDOM, "Random")}<hr>${own.join("")}</select></label>`;
}

/** The lists. What they are set to is drawn by `varietyControls`. */
export const VARIETY_FIELD = `<details class="variety"><summary>Variety: <b></b></summary>
  <div class="parts">${VARIETY_PARTS.map(partField).join("")}</div>
  <div class="all"><button data-variety-all="${RANDOM}">All random</button><button data-variety-all="${OFF}">All off</button></div></details>`;

/** What a still was made with, in one line. */
export const styleLine = (style: Style): string =>
  VARIETY_PARTS.flatMap((part) => style[part] ?? []).join(" · ");

/** The setting that makes more like a still: its own entries, and off what it had none of. */
export const varietyLike = (style: Style): Variety => ({ ...VARIETY_OFF, ...style });

export interface VarietyPreference {
  readonly variety: Variety;
  prefer: (variety: Variety) => void;
}

export function varietyControls(preference: VarietyPreference) {
  let open = false;
  function draw() {
    const { variety } = preference;
    for (const field of document.querySelectorAll<HTMLDetailsElement>("details.variety")) {
      field.open = open;
      field.querySelector("summary b")!.textContent = varietySummary(variety);
      for (const list of field.querySelectorAll<HTMLSelectElement>("[data-variety]"))
        list.value = variety[list.dataset.variety as VarietyPart];
    }
  }
  function set(variety: Variety) {
    preference.prefer(variety);
    draw();
  }
  // Ahead of the panels' own handlers, which take every field for one of the decision.
  document.addEventListener(
    "change",
    (event) => {
      const list = event.target;
      if (!(list instanceof HTMLSelectElement) || !list.dataset.variety) return;
      event.stopPropagation();
      set({ ...preference.variety, [list.dataset.variety]: list.value });
    },
    { capture: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>("[data-variety-all]");
      if (button) {
        event.stopPropagation();
        set(button.dataset.varietyAll === RANDOM ? VARIETY_RANDOM : VARIETY_OFF);
      }
      const summary = event.target.closest(".variety > summary");
      if (!summary) return;
      event.preventDefault();
      event.stopPropagation();
      open = !open;
      draw();
    },
    { capture: true },
  );
  return { draw, set };
}
