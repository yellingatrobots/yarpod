// The stills of the episode: every set that was ever asked for, as the server
// projects them from the event log. Nothing of a set is kept only in this
// page, so a page loaded again, or one that missed an event, still shows it.
import { STILLS_COUNT_MAX, STILLS_VARIETIES, type StillsVariety } from "../core/rules.ts";
import type { StillsSet, StillsTarget } from "./api.ts";
import { elapsed, reader } from "./reader.ts";
import { fileUrl } from "./models.ts";
import { el, esc } from "./view.ts";

export type StillSets = ReturnType<typeof stillSets>;

export function validCount(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= STILLS_COUNT_MAX
  );
}

function keyOf(target: StillsTarget) {
  return "slot" in target ? `slot:${target.slot}` : `art:${target.art}`;
}

export const COUNT_HELP = `Choose 1 to ${STILLS_COUNT_MAX} stills.`;

/** The picture that a click on a candidate means; null when it has none. */
export function pickedFile(sets: readonly StillsSet[], job: string | undefined, index: number) {
  const result = sets.find((set) => set.job === job)?.candidates[index];
  return result && "file" in result ? result.file : null;
}

/** Whether a set's agents have not all ended. */
export function stillsBusy(set: StillsSet) {
  return set.state === "waiting" || set.state === "running";
}

export function countField(count: number) {
  return `<label class="still-count">How many <input type="number" name="stillCount" min="1" max="${STILLS_COUNT_MAX}" step="1" value="${count}" required title="1 to ${STILLS_COUNT_MAX} stills, each made by its own agent"></label>`;
}

const VARIETIES: Readonly<Record<StillsVariety, readonly [label: string, help: string]>> = {
  high: ["High", "Each still is a scene from another film: other place, moment, light and camera"],
  medium: ["Medium", "The first is your prompt as written; the others see it from elsewhere"],
  low: ["Low", "All of them are your prompt as written"],
};

/** How much the stills are to differ: what other tools call temperature. */
export function varietyField(chosen: StillsVariety) {
  const options = Object.entries(VARIETIES).map(
    ([value, [label, help]]) =>
      `<option value="${value}" title="${help}"${value === chosen ? " selected" : ""}>${label}</option>`,
  );
  return `<label class="still-count" title="High: each still is a scene from another film. Medium: another camera and light. Low: your prompt as written, every time.">Variety <select name="stillVariety">${options.join("")}</select></label>`;
}

export function generateLabel(count: number, asking: boolean) {
  if (asking) return "Asking…";
  return `Generate ${count} ${count === 1 ? "still" : "stills"}`;
}

const day = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** When something was asked for, in the reader's own clock. */
export const when = (time: string) => day.format(new Date(time));

/** One line on where a set is: what its agents are doing, or how it ended and when it was asked for. */
export function stillsStatus(set: StillsSet, now: number) {
  const total = set.candidates.length;
  const agents = `${total} ${total === 1 ? "agent" : "agents"}`;
  const clock = `<time data-since="${esc(set.time)}">${elapsed(set.time, now)}</time>`;
  if (set.state === "waiting") return `${agents} waiting for a turn · ${clock}`;
  const ended = set.candidates.filter((candidate) => candidate !== null);
  if (set.state === "running")
    return `${total - ended.length} of ${agents} working · ${ended.length} finished · ${clock}`;
  const pictures = ended.filter((candidate) => "file" in candidate).length;
  const made = `${when(set.time)} · ${pictures} of ${total} made`;
  if (set.state === "failed") return `${made} · Failed: ${esc(set.error ?? "no reason given")}`;
  return set.state === "interrupted" ? `${made} · Interrupted` : made;
}

/** A picture of a set: a click on it shows it large, and the button under it takes it. */
export function pictureTile(
  set: StillsSet,
  index: number,
  picture: { file: string; reply: string },
  take: { label: string; pressed?: boolean; disabled?: boolean },
) {
  const { label, pressed = false, disabled = false } = take;
  return `<div class="still"><button data-large aria-label="Show still ${index + 1} large" title="Show large">
      <img src="${fileUrl(picture.file)}" alt="Still ${index + 1}"></button>
      <button data-candidate="${index}" data-job="${esc(set.job)}" aria-pressed="${pressed}" ${disabled ? "disabled " : ""}title="${esc(picture.reply)}"><b>${label}</b></button></div>`;
}

/** The place that an arrow key goes to from a place among `count`, round the ends; null for another key. */
export function arrowTo(key: string, at: number, count: number): number | null {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key];
  return by === undefined || count === 0 ? null : (at + by + count) % count;
}

/**
 * Show a picture over the whole page when it is clicked, until the next click
 * or Escape. The arrow keys go round all the pictures of its gallery.
 */
export function largeStill() {
  const dialog = el<HTMLDialogElement>("#large");
  const large = el<HTMLImageElement>("#large img");
  const count = el("#large small");
  const take = el<HTMLButtonElement>("#large .take");
  let gallery: Element | null = null;
  let shown: HTMLElement | undefined;
  // Asked each time: an agent can end, and add a picture, while one is shown.
  const all = () => [...(gallery?.querySelectorAll<HTMLElement>("[data-large]") ?? [])];
  const pictureOf = (button: HTMLElement) => button.querySelector("img")!;
  const takeOf = (button: HTMLElement) =>
    button.closest(".still")!.querySelector<HTMLButtonElement>("[data-candidate]")!;
  function show(button: HTMLElement) {
    const buttons = all();
    shown = button;
    large.src = pictureOf(button).src;
    large.alt = pictureOf(button).alt;
    // The button under the thumbnail, here as well: what it does is one thing.
    const own = takeOf(button);
    take.textContent = own.textContent;
    take.disabled = own.disabled || own.getAttribute("aria-pressed") === "true";
    count.textContent = `${buttons.indexOf(button) + 1} / ${buttons.length}`;
  }
  const open = (event: Event) => {
    const button =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-large]") : null;
    if (!button) return;
    // It is no action of the panel the picture is in.
    event.stopPropagation();
    gallery = button.closest("#candidates, .candidates");
    show(button);
    dialog.showModal();
  };
  document.addEventListener("click", open, { capture: true });
  dialog.onclick = (event) => {
    dialog.close();
    if (event.target === take && shown) takeOf(shown).click();
  };
  dialog.onkeydown = (event) => {
    const buttons = all();
    const at = buttons.findIndex((button) => pictureOf(button).src === large.src);
    const next = arrowTo(event.key, at, buttons.length);
    if (next === null) return;
    event.preventDefault();
    show(buttons[next]!);
  };
  // The page goes on at the picture he ended on, with its Pick beside it.
  dialog.onclose = () => shown?.focus();
}

/** The place of an alternate whose agent has not ended, or never will. */
export function agentTile(set: StillsSet, index: number) {
  const words =
    set.state === "waiting" ? "waiting" : set.state === "running" ? "working…" : "did not finish";
  return `<span class="agent ${set.state}"><b>Agent ${index + 1}</b>${words}</span>`;
}

/**
 * Put one element per tile in a gallery, replacing only the tiles that
 * changed, so a picture already shown is not loaded again when another agent
 * ends. A different `owner` (another set, another decision) starts over.
 */
export function tileDrawer() {
  const shown = new WeakMap<HTMLElement, { owner: string; tiles: readonly string[] }>();
  return function draw(gallery: HTMLElement, owner: string, tiles: readonly string[]) {
    const before = shown.get(gallery);
    shown.set(gallery, { owner, tiles });
    if (!before || before.owner !== owner || before.tiles.length !== tiles.length) {
      gallery.innerHTML = tiles.join("");
      return;
    }
    for (const [index, tile] of tiles.entries()) {
      if (tile === before.tiles[index]) continue;
      const old = gallery.children[index];
      if (!old) throw Error(`Missing still ${index + 1}`);
      old.outerHTML = tile;
    }
  };
}

function madeWith({ characters = [] }: StillsSet) {
  return characters.length ? ` · with the pictures of ${esc(characters.join(", "))}` : "";
}

/**
 * Show every set in a gallery, the newest first: its line, the prompt that
 * made it, and its tiles. A set keeps its element for as long as the gallery
 * shows the same `owner`, so an open prompt stays open and a picture that is
 * there is not loaded again.
 */
export function galleryDrawer() {
  const drawTiles = tileDrawer();
  const sections = new WeakMap<HTMLElement, { owner: string; of: Map<string, HTMLElement> }>();
  function sectionFor(set: StillsSet) {
    const section = document.createElement("section");
    section.className = "still-set";
    section.dataset.job = set.job;
    section.innerHTML = `<p class="stills-status" role="status"></p>
      <details><summary>Prompt${madeWith(set)}</summary><p>${esc(set.prompt)}</p></details>
      <div class="tiles"></div>`;
    return section;
  }
  return function draw(
    gallery: HTMLElement,
    owner: string,
    sets: readonly StillsSet[],
    tilesOf: (set: StillsSet) => readonly string[],
  ) {
    let shown = sections.get(gallery);
    if (shown?.owner !== owner) {
      gallery.replaceChildren();
      shown = { owner, of: new Map() };
      sections.set(gallery, shown);
    }
    for (const [index, set] of sets.entries()) {
      const section = shown.of.get(set.job) ?? sectionFor(set);
      shown.of.set(set.job, section);
      if (gallery.children[index] !== section)
        gallery.insertBefore(section, gallery.children[index] ?? null);
      const [status, , tiles] = section.children;
      status!.innerHTML = stillsStatus(set, Date.now());
      drawTiles(tiles as HTMLElement, set.job, tilesOf(set));
    }
    while (gallery.children.length > sets.length) gallery.lastElementChild!.remove();
  };
}

/** How many stills he asks for, and how different: the page shows both, and the log keeps them. */
export interface CountPreference {
  readonly count: number;
  prefer: (count: number) => void;
  readonly variety: StillsVariety;
  preferVariety: (variety: StillsVariety) => void;
}

export function stillSets(notify: (message: string) => void, preference: CountPreference) {
  const sets = reader<readonly StillsSet[]>({
    url: "/api/stills",
    what: "Stills",
    empty: [],
    busy: (list) => list.some(stillsBusy),
    notify,
  });
  return {
    refresh: sets.refresh,
    changed: (listener: () => void) => sets.changed(listener),
    what: sets.what,
    /** Why the list could not be read again, when it could not: it may be out of date. */
    get stale() {
      return sets.stale;
    },
    /** Every set for a target, the newest first. */
    of(target: StillsTarget) {
      const key = keyOf(target);
      return sets.list.filter((set) => keyOf(set.for) === key);
    },
    /** The number of stills the owner last chose: what a box shows before it is changed. */
    get count() {
      return preference.count;
    },
    get variety() {
      return preference.variety;
    },
    takeVariety(value: string) {
      const variety = STILLS_VARIETIES.find((one) => one === value);
      if (!variety) throw Error(`Unknown variety: ${value}`);
      preference.preferVariety(variety);
      sets.tell();
    },
    /** Take the number from its box. False, with the browser's own message, when it is none. */
    take(input: HTMLInputElement) {
      const value = input.valueAsNumber;
      if (!input.reportValidity() || !validCount(value)) return false;
      preference.prefer(value);
      sets.tell();
      return true;
    },
  };
}
