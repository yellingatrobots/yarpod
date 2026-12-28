import { ART_ID, emptyArt } from "../core/defaults.ts";
import type { Undo } from "../core/editor.ts";
import { SHOW_TITLE } from "../core/rules.ts";
import { VARIETY_OFF } from "../core/variety.ts";
import type { ArtDecision, Decision } from "../core/types.ts";
import { get, post, type StillsSet } from "./api.ts";
import { CAST_LINE, castMark } from "./cast.ts";
import type { Jobs } from "./jobs.ts";
import { failure, fileUrl } from "./models.ts";
import {
  agentTile,
  countField,
  drawPlan,
  generateLabel,
  pickedFile,
  pictureTile,
  planField,
  planOf,
  galleryDrawer,
  type StillSets,
} from "./stills.ts";
import { staleNotice } from "./reader.ts";
import type { State } from "./timeline.ts";
import { VARIETY_FIELD } from "./variety.ts";
import { el, enhanceLabel, errorText, esc, panel } from "./view.ts";

export const ART_KINDS = ["cover", "thumbnail"] as const;
export type ArtKind = (typeof ART_KINDS)[number];
export type Pending = "enhance" | "stills" | "pick";
interface Part {
  /** The newest filed picture, as the server names it. */
  filed: string | null;
  /** The prompt as the art decision held it when the panel last looked. */
  stored: string;
  pending: Set<Pending>;
  message: string;
}
const labels: Record<ArtKind, string> = { cover: "Cover", thumbnail: "Thumbnail" };
const fields = { cover: "coverPrompt", thumbnail: "thumbnailPrompt" } as const;

/** A kind's prompt as the art decision holds it; empty while there is no art decision. */
export function artPrompt(decisions: readonly Decision[], kind: ArtKind): string {
  const art = decisions.find((d) => d.kind === "art");
  return art === undefined ? "" : art[fields[kind]];
}

/** The art decision with one prompt rewritten as given; it is made on first use. */
export function artWithPrompt(
  decisions: readonly Decision[],
  kind: ArtKind,
  text: string,
): ArtDecision {
  const art = decisions.find((d) => d.kind === "art") ?? emptyArt();
  return { ...art, [fields[kind]]: text };
}

export interface ArtActions {
  readonly notify: (message: string) => void;
  /** The decisions as they stand. */
  readonly decisions: () => readonly Decision[];
  /** Saves a decision. Nothing comes back when it was not saved; the reason has then been shown. */
  readonly put: (decision: Decision) => Promise<Decision | undefined>;
  /** What Undo puts in the prompts. */
  readonly undo: () => Undo;
  readonly apply: (next: State) => void;
  /** The sets of stills as the server holds them. */
  readonly stills: StillSets;
  /** Whether new pictures of a kind are to have the show's title: what its box says. */
  readonly title: (kind: ArtKind) => boolean;
  readonly preferTitle: (kind: ArtKind, titled: boolean) => void;
}

/**
 * One tile for each alternate of a set. A refusal or a failure takes the place
 * of its picture, and an agent still at work the place of what it will make.
 * A filed candidate cannot be filed twice.
 */
export function artTiles(set: StillsSet, busy: boolean) {
  return set.candidates.map((result, index) => {
    if (result === null) return agentTile(set, index);
    if (!("file" in result)) return `<span>${failure(result)}</span>`;
    const filed = result.filed !== undefined;
    return pictureTile(set, index, result, {
      label: filed ? "Filed" : `File ${index + 1}`,
      pressed: filed,
      disabled: filed || busy,
    });
  });
}

export function artFiled(kind: ArtKind, filed: string | null) {
  if (filed === null) return `<small>No ${labels[kind].toLowerCase()} filed yet.</small>`;
  return `<img src="${fileUrl(filed)}" alt="Filed ${labels[kind].toLowerCase()}"><small>Filed at ${esc(filed)}</small>`;
}

function partMarkup(kind: ArtKind, count: number) {
  const id = `art-${kind}-prompt`;
  return `<section data-art="${kind}"><h3>${labels[kind]}</h3><div class="filed"></div>
    <div class="row"><label for="${id}">Prompt</label><span class="grow"></span>
    <button data-art-act="enhance">${enhanceLabel(false)}</button><button data-art-act="undo">Undo</button></div>
    <textarea id="${id}" maxlength="20000" rows="2" ${castMark(kind === "cover" ? "plushies" : "normal")}></textarea>${CAST_LINE}
    <label class="art-title" title="Pictures that are there already do not change: Alter adds it to one"><input type="checkbox" name="showTitle"> Title “${SHOW_TITLE}” in the picture</label>
    <div class="stills-ask"><button class="soft" data-art-act="stills"></button>${countField(count)}</div>${planField('data-art-act="plain"')}${VARIETY_FIELD}
    <p class="stills-status stale-stills" role="status"></p>
    <div class="candidates"></div><p class="message" role="status"></p></section>`;
}

/**
 * Ask for a set of stills, once for each time the button is free. Returns
 * whether one was asked for. The part is marked from the click until the
 * server has taken the request, so a second click while the prompt is saved
 * starts nothing. Then the button is free: more can be asked for at any time.
 */
export async function startStillsOnce(
  pending: Set<Pending>,
  steps: {
    /** Saves the prompt; false when it was not saved. */
    readonly save: () => Promise<boolean>;
    readonly start: () => Promise<void>;
    /** The mark was put on or taken off. */
    readonly changed: () => void;
  },
): Promise<boolean> {
  if (pending.has("stills")) return false;
  pending.add("stills");
  steps.changed();
  try {
    if (!(await steps.save())) return false;
    await steps.start();
    return true;
  } finally {
    pending.delete("stills");
    steps.changed();
  }
}

/**
 * The prompts are the art decision's: read from it, and written to it when a
 * box is left, before stills are asked for, and after Enhance and Undo.
 */
export function art(jobs: Jobs, actions: ArtActions) {
  const { notify } = actions;
  const root = el("#artwork");
  const body = el("#art-parts");
  body.innerHTML = ART_KINDS.map((kind) => partMarkup(kind, actions.stills.count)).join("");
  const parts: Record<ArtKind, Part> = {
    cover: { filed: null, stored: "", pending: new Set(), message: "" },
    thumbnail: { filed: null, stored: "", pending: new Set(), message: "" },
  };
  const shown = new Map<ArtKind, string>();
  const drawGallery = galleryDrawer();
  const within = <T extends HTMLElement>(kind: ArtKind, selector: string) =>
    el<T>(`#artwork [data-art="${kind}"] ${selector}`);

  function draw(kind: ArtKind) {
    const part = parts[kind];
    const button = (act: string) => within<HTMLButtonElement>(kind, `[data-art-act="${act}"]`);
    const enhancing = part.pending.has("enhance");
    within<HTMLTextAreaElement>(kind, "textarea").readOnly = enhancing;
    button("enhance").innerHTML = enhanceLabel(enhancing);
    button("enhance").ariaBusy = String(enhancing);
    button("enhance").disabled = button("undo").disabled = enhancing;
    const asking = part.pending.has("stills");
    button("stills").disabled = enhancing || asking;
    button("stills").textContent = generateLabel(actions.stills.count, asking);
    const sets = actions.stills.of({ art: kind });
    const plan = planOf(sets, actions.stills.count, actions.stills.variety);
    drawPlan((selector) => within(kind, selector), plan, enhancing || asking);
    const count = within<HTMLInputElement>(kind, '[name="stillCount"]');
    if (document.activeElement !== count) count.value = String(actions.stills.count);
    within<HTMLInputElement>(kind, '[name="showTitle"]').checked = actions.title(kind);
    // The pictures are replaced only when they change, so they do not load again on every draw.
    const filed = artFiled(kind, part.filed);
    if (shown.get(kind) !== filed) {
      within(kind, ".filed").innerHTML = filed;
      shown.set(kind, filed);
    }
    drawGallery(within(kind, ".candidates"), kind, sets, (set) =>
      artTiles(set, part.pending.has("pick")),
    );
    within(kind, ".stale-stills").innerHTML = staleNotice(actions.stills);
    within(kind, ".message").textContent = part.message;
  }
  /**
   * Show the prompts the decisions hold. A box with text that was not saved
   * is left alone, so a save that failed loses nothing that was typed.
   */
  function sync() {
    for (const kind of ART_KINDS) {
      const part = parts[kind];
      const box = within<HTMLTextAreaElement>(kind, "textarea");
      const stored = artPrompt(actions.decisions(), kind);
      if (box.value === part.stored) box.value = stored;
      part.stored = stored;
    }
  }
  /** One write at a time: the next starts from the decisions the last one left. */
  let writing: Promise<boolean> = Promise.resolve(true);
  function write(kind: ArtKind, text: string): Promise<boolean> {
    const run = async () => {
      if (artPrompt(actions.decisions(), kind) === text) return true;
      const saved = await actions.put(artWithPrompt(actions.decisions(), kind, text));
      return saved !== undefined;
    };
    writing = writing.then(run, run);
    return writing;
  }
  /** How many candidates were filed from this page: a list read before the last one is out of date. */
  let filings = 0;
  async function load() {
    const before = filings;
    try {
      const filed = await get<Record<ArtKind, string | null>>("/api/art");
      if (before !== filings) return void load();
      for (const kind of ART_KINDS) {
        parts[kind].filed = filed[kind];
        draw(kind);
      }
    } catch (error) {
      notify(errorText(error));
    }
  }
  async function enhance(kind: ArtKind) {
    const part = parts[kind];
    const box = within<HTMLTextAreaElement>(kind, "textarea");
    const text = box.value;
    if (!text.trim()) return notify("Write a prompt first.");
    part.pending.add("enhance");
    part.message = "";
    draw(kind);
    try {
      // The box is saved first: the server puts the answer where it finds this text.
      if (!(await write(kind, text))) return;
      const { state } = await post<{ text: string; state?: State }>("/api/enhance", {
        text,
        target: "still",
        decision: ART_ID,
        prompt: fields[kind],
      });
      if (state) actions.apply(state);
    } catch (error) {
      part.message = errorText(error);
    } finally {
      part.pending.delete("enhance");
      draw(kind);
    }
  }
  /** `plain`: one still of the prompt as it is written. */
  async function stills(kind: ArtKind, plain = false) {
    const part = parts[kind];
    const prompt = within<HTMLTextAreaElement>(kind, "textarea").value;
    if (!prompt.trim()) return notify("Write a prompt first.");
    if (!plain && !actions.stills.take(within(kind, '[name="stillCount"]'))) return;
    // The number asked for is the one in the box at the click, whatever it is changed to after.
    const { count, variety } = plain ? { count: 1, variety: VARIETY_OFF } : actions.stills;
    const title = actions.title(kind);
    try {
      await startStillsOnce(part.pending, {
        changed: () => draw(kind),
        // The prompt a picture was made from is the prompt that is kept.
        save: () => write(kind, prompt),
        start: async () => {
          part.message = "";
          draw(kind);
          await jobs.start("stills", `/api/art/${kind}/stills`, {
            prompt,
            count,
            variety,
            title,
          });
          // The set is in the log from here: its line says how it goes and ends.
          void actions.stills.refresh();
        },
      });
    } catch (error) {
      part.message = errorText(error);
      draw(kind);
    }
  }
  async function pick(kind: ArtKind, index: number, job: string | undefined) {
    const part = parts[kind];
    const still = pickedFile(actions.stills.of({ art: kind }), job, index);
    if (still === null) return notify("That picture is no longer there.");
    if (part.pending.has("pick")) return;
    part.pending.add("pick");
    part.message = "Filing…";
    draw(kind);
    try {
      const { file } = await post<{ file: string }>(`/api/art/${kind}/pick`, { still });
      filings += 1;
      part.filed = file;
      void actions.stills.refresh();
      part.message = "";
    } catch (error) {
      part.message = errorText(error);
    } finally {
      part.pending.delete("pick");
      draw(kind);
    }
  }
  async function undo(kind: ArtKind) {
    const before = actions.undo()[ART_ID]?.[fields[kind]];
    if (before === undefined) return notify("No prompt edit to undo");
    if (!(await write(kind, before))) return;
    within<HTMLTextAreaElement>(kind, "textarea").value = before;
  }
  body.onchange = (event) => {
    const box = event.target;
    if (box instanceof HTMLInputElement && box.name === "stillCount")
      return void actions.stills.take(box);
    if (!(box instanceof HTMLElement)) return;
    const kind = ART_KINDS.find((name) => box.closest(`[data-art="${name}"]`));
    if (kind && box instanceof HTMLInputElement && box.name === "showTitle")
      return actions.preferTitle(kind, box.checked);
    if (!(box instanceof HTMLTextAreaElement)) return;
    if (kind) void write(kind, box.value);
  };
  body.onclick = (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    const kind = ART_KINDS.find((name) => button?.closest(`[data-art="${name}"]`));
    if (!button || !kind) return;
    const act = button.dataset.artAct;
    if (button.dataset.candidate !== undefined)
      void pick(kind, Number(button.dataset.candidate), button.dataset.job);
    else if (act === "enhance") void enhance(kind);
    else if (act === "stills" || act === "plain") void stills(kind, act === "plain");
    else if (act === "undo") void undo(kind);
  };
  el("#art").onclick = () => {
    panel(root.hidden ? "artwork" : undefined);
    if (!root.hidden) void load();
  };
  const drawAll = () => ART_KINDS.forEach(draw);
  drawAll();
  sync();
  return { sync, draw: drawAll };
}
