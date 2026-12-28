// The stills of the episode: every set that was ever asked for, as the server
// projects them from the event log. Nothing of a set is kept only in this
// page, so a page loaded again, or one that missed an event, still shows it.
import { STILLS_COUNT_MAX } from "../core/rules.ts";
import { isFirstSet } from "../core/generation.ts";
import { OFF, VARIETY_PARTS, type Variety } from "../core/variety.ts";
import type { StillsSet, StillsTarget } from "./api.ts";
import { elapsed, reader } from "./reader.ts";
import { fileUrl } from "./models.ts";
import { styleLine, type Style } from "./variety.ts";
import { el, errorText, esc } from "./view.ts";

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

export function generateLabel(count: number, asking: boolean) {
  if (asking) return "Asking…";
  return `Generate ${count} ${count === 1 ? "still" : "stills"}`;
}

/** Under the button that generates: what it makes, and one more of the prompt as it is written. */
export const planField = (button: string) =>
  `<p class="stills-plan"><span></span><button ${button} title="One still of your prompt as it is now, without Variety">One as written</button></p>`;

/**
 * What the next set will be. The first set of a place starts with the prompt as written;
 * nothing is said while variety is off, when they all are.
 */
export function planOf(
  sets: readonly StillsSet[],
  count: number,
  variety: Variety,
): { words: string; offersPlain: boolean } {
  if (VARIETY_PARTS.every((part) => variety[part] === OFF))
    return { words: "", offersPlain: false };
  if (!isFirstSet(sets)) return { words: "Each follows Variety.", offersPlain: true };
  const others =
    count === 1
      ? "The next ones follow"
      : `The other ${count === 2 ? "one follows" : `${count - 1} follow`}`;
  return { words: `The first is your prompt as written. ${others} Variety.`, offersPlain: false };
}

/** `find` gives an element of the place the plan is for. */
export function drawPlan(
  find: (selector: string) => HTMLElement,
  plan: ReturnType<typeof planOf>,
  disabled: boolean,
) {
  find(".stills-plan").hidden = plan.words === "";
  find(".stills-plan span").textContent = plan.words;
  const button = find(".stills-plan button") as HTMLButtonElement;
  button.hidden = !plan.offersPlain;
  button.disabled = disabled;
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
  /** `fixed`: it cannot be altered. */
  take: { label: string; pressed?: boolean; disabled?: boolean; fixed?: boolean },
) {
  const { label, pressed = false, disabled = false, fixed = false } = take;
  const style = set.styles?.[index];
  // A still that was altered was told what to change, and one from before 2026-12-24 is not known.
  const isWritten = set.from === undefined && style !== undefined && styleLine(style) === "";
  const caption = isWritten ? ' data-caption="Your prompt as written"' : "";
  return `<div class="still"><button data-large${caption} data-style="${esc(JSON.stringify(style ?? {}))}" aria-label="Show still ${index + 1} large" title="Show large">
      <img src="${fileUrl(picture.file)}" alt="Still ${index + 1}"></button>
      <button data-candidate="${index}" data-job="${esc(set.job)}" aria-pressed="${pressed}" ${disabled ? "disabled " : ""}title="${esc(picture.reply)}"><b>${label}</b></button>
      ${fixed ? "" : '<button data-alter title="Change something in this still">Alter</button>'}</div>`;
}

/** The place that an arrow key goes to from a place among `count`, round the ends; null for another key. */
export function arrowTo(key: string, at: number, count: number): number | null {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key];
  return by === undefined || count === 0 ? null : (at + by + count) % count;
}

/** What the large view asks of the page. */
interface LargeActions {
  /** Make more like a still. */
  like: (style: Style) => void;
  /** Something plays large: the show stops. */
  plays: () => void;
  /** How many a box asks for before it is changed. */
  count: () => number;
  /** Ask for a still with something changed in it. False when it was not asked for; why has been said. */
  alter: (still: { job: string; index: number; prompt: string; count: number }) => Promise<boolean>;
}

/**
 * Show a picture, or play a video, over the whole page when it is clicked,
 * until the next click or Escape. The arrow keys go round all of its gallery.
 */
export function largeView({ like, plays, count: countNow, alter }: LargeActions) {
  const dialog = el<HTMLDialogElement>("#large");
  const picture = el<HTMLImageElement>("#large img");
  const film = el<HTMLVideoElement>("#large video");
  const count = el("#large small");
  const take = el<HTMLButtonElement>("#large .use");
  const about = el("#large .style");
  const more = el<HTMLButtonElement>("#large .like");
  const form = el<HTMLFormElement>("#large form");
  const box = el<HTMLTextAreaElement>("#large textarea");
  const many = el<HTMLInputElement>("#large form input");
  const ask = el<HTMLButtonElement>("#large form button");
  const alterButton = el<HTMLButtonElement>("#large .alter");
  /** Show or hide where he says what to change: the picture has its room while it is hidden. */
  function ready(open: boolean) {
    form.hidden = !open;
    alterButton.setAttribute("aria-expanded", String(open));
    if (open) box.focus();
  }
  /** What was typed for each picture and not asked for yet. */
  const drafts = new Map<string, string>();
  const styleOf = (button: HTMLElement) => JSON.parse(button.dataset.style ?? "{}") as Style;
  let gallery: HTMLElement | null = null;
  /** Whose gallery it is: a slot's, or the cover's or the thumbnail's. Videos have none. */
  let owner: string | undefined;
  let shown: HTMLElement | undefined;
  let source = "";
  // Asked each time: one can be made, and added, while another is shown.
  const all = () => [...(gallery?.querySelectorAll<HTMLElement>("[data-large]") ?? [])];
  const mediaOf = (button: HTMLElement) =>
    button.querySelector<HTMLImageElement | HTMLVideoElement>("img, video")!;
  const takeOf = (button: HTMLElement) =>
    button.closest(".still")!.querySelector<HTMLButtonElement>("button:not([data-large])")!;
  /**
   * A button under a picture as it is in the page now: its gallery can have been made anew.
   * It is looked for in that gallery alone. The Art panel and a slot can both have the same
   * picture, and what their buttons do with it is not the same.
   */
  function nowOf(button: HTMLButtonElement) {
    if (button.isConnected) return button;
    const has = (name: string, value: string) => `[data-${name}="${CSS.escape(value)}"]`;
    const what = Object.entries(button.dataset).map(([name, value]) => has(name, value ?? ""));
    const place = owner === undefined ? "#videos" : has("owner", owner);
    return document.querySelector<HTMLButtonElement>(`${place} button${what.join("")}`) ?? button;
  }
  function rest() {
    film.pause();
    film.removeAttribute("src");
  }
  function show(button: HTMLElement) {
    const buttons = all();
    const media = mediaOf(button);
    shown = button;
    source = media.src;
    // It stays open from one still to the next. A video cannot be altered.
    alterButton.hidden = !button.parentElement?.querySelector("[data-alter]");
    if (alterButton.hidden) ready(false);
    box.value = drafts.get(source) ?? "";
    rest();
    const moves = media instanceof HTMLVideoElement;
    film.hidden = !moves;
    picture.hidden = moves;
    if (moves) {
      plays();
      film.poster = media.poster;
      film.src = source;
      // Left for another before it began: that is no fault of it.
      film.play().catch((error: unknown) => {
        if (source === media.src && dialog.open) about.textContent = errorText(error);
      });
    } else {
      picture.src = source;
      picture.alt = media.alt;
    }
    // The button under the thumbnail, here as well: what it does is one thing.
    const own = takeOf(button);
    take.textContent = own.textContent;
    take.disabled = own.disabled || own.getAttribute("aria-pressed") === "true";
    const style = styleLine(styleOf(button));
    more.hidden = style === "";
    about.textContent = button.dataset.caption ?? style;
    count.textContent = `${buttons.indexOf(button) + 1} / ${buttons.length}`;
  }
  const open = (event: Event) => {
    const clicked =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-large], [data-alter]")
        : null;
    const button = clicked?.closest(".still")?.querySelector<HTMLElement>("[data-large]");
    if (!clicked || !button) return;
    // It is no action of the panel the picture is in.
    event.stopPropagation();
    gallery = button.closest<HTMLElement>("#candidates, .candidates, #videos");
    owner = gallery?.dataset.owner;
    many.value = String(countNow());
    dialog.showModal();
    show(button);
    ready(clicked.matches("[data-alter]"));
  };
  document.addEventListener("click", open, { capture: true });
  box.oninput = () => drafts.set(source, box.value);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const { job, candidate } = shown ? takeOf(shown).dataset : {};
    const prompt = box.value.trim();
    if (job === undefined || candidate === undefined || prompt === "" || ask.disabled) return;
    const from = source;
    ask.disabled = true;
    try {
      const asked = { job, index: Number(candidate), prompt, count: many.valueAsNumber };
      if (!(await alter(asked))) return;
      // He can have gone on typing, or to another picture, while it was asked for.
      if (drafts.get(from)?.trim() === prompt) drafts.delete(from);
      if (source === from && box.value.trim() === prompt) dialog.close();
    } finally {
      ask.disabled = false;
    }
  };
  dialog.onclick = (event) => {
    if (event.target instanceof Element) {
      if (event.target.closest(".alter")) return ready(form.hidden !== false);
      // In the bar only its buttons do something; anywhere else a click closes.
      if (event.target.closest("form")) return;
      if (event.target.closest("#large > div") && !event.target.closest("button")) return;
    }
    dialog.close();
    if (event.target === take && shown) nowOf(takeOf(shown)).click();
    if (event.target === more && shown) like(styleOf(shown));
  };
  dialog.onkeydown = (event) => {
    if (event.target instanceof Element && event.target.closest("form")) {
      // Enter asks for it, as in a chat; with Shift it is a new line.
      if (event.key === "Enter" && event.target === box && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
      return;
    }
    const isPlain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key.toLowerCase() === "a" && isPlain && !alterButton.hidden) {
      event.preventDefault();
      if (!event.repeat) ready(form.hidden !== false);
      return;
    }
    const buttons = all();
    const at = buttons.findIndex((button) => mediaOf(button).src === source);
    const next = arrowTo(event.key, at, buttons.length);
    if (next === null) return;
    event.preventDefault();
    show(buttons[next]!);
  };
  // Escape in the box hides the box, with what was typed kept; the next one closes.
  dialog.oncancel = (event) => {
    if (form.hidden) return;
    event.preventDefault();
    ready(false);
    picture.closest("button")!.focus();
  };
  // The page goes on at the one he ended on, with its Pick beside it.
  dialog.onclose = () => {
    rest();
    shown?.focus();
  };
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

function madeWith({ characters = [], title }: StillsSet) {
  const titled = title === undefined ? "" : " · with the title";
  return `${titled}${characters.length ? ` · with the pictures of ${esc(characters.join(", "))}` : ""}`;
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
    const { from } = set;
    const prompt = `<p>${esc(set.prompt)}</p>`;
    section.innerHTML = `<p class="stills-status" role="status"></p>
      ${
        from === undefined
          ? `<details><summary>Prompt${madeWith(set)}</summary>${prompt}</details>`
          : `<details class="altered"><summary><b>Altered</b> · ${esc(set.prompt)}</summary>${prompt}<img src="${fileUrl(from)}" alt="The still before" loading="lazy"></details>`
      }
      <div class="tiles"></div>`;
    return section;
  }
  return function draw(
    gallery: HTMLElement,
    owner: string,
    sets: readonly StillsSet[],
    tilesOf: (set: StillsSet) => readonly string[],
    /** What a set is for, where the gallery has those of more than one place. */
    placeOf?: (set: StillsSet) => string,
  ) {
    let shown = sections.get(gallery);
    if (shown?.owner !== owner) {
      gallery.replaceChildren();
      gallery.dataset.owner = owner;
      shown = { owner, of: new Map() };
      sections.set(gallery, shown);
    }
    for (const [index, set] of sets.entries()) {
      const section = shown.of.get(set.job) ?? sectionFor(set);
      shown.of.set(set.job, section);
      if (gallery.children[index] !== section)
        gallery.insertBefore(section, gallery.children[index] ?? null);
      const [status, , tiles] = section.children;
      const place = placeOf ? `<b>${esc(placeOf(set))}</b> · ` : "";
      status!.innerHTML = place + stillsStatus(set, Date.now());
      drawTiles(tiles as HTMLElement, set.job, tilesOf(set));
    }
    while (gallery.children.length > sets.length) gallery.lastElementChild!.remove();
  };
}

/** How many stills he asks for, and how different: the page shows both, and the log keeps them. */
export interface CountPreference {
  readonly count: number;
  prefer: (count: number) => void;
  readonly variety: Variety;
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
    /** The owner set the variety: what the next set will be is drawn again. */
    tell: () => sets.tell(),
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
    /** Every set of the episode, the newest first. */
    get all() {
      return sets.list;
    },
    /** The set of a job, when it is there. */
    set: (job: string) => sets.list.find((set) => set.job === job),
    /** The number of stills the owner last chose: what a box shows before it is changed. */
    get count() {
      return preference.count;
    },
    get variety() {
      return preference.variety;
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
