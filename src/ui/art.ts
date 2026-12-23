import { emptyArt } from "../core/defaults.ts";
import type { ArtDecision, Decision } from "../core/types.ts";
import { get, post, type StillsSet } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import { failure, fileUrl } from "./models.ts";
import {
  agentTile,
  countField,
  generateLabel,
  pickedFile,
  staleNotice,
  stillsStatus,
  tileDrawer,
  type StillSets,
} from "./stills.ts";
import { el, errorText, esc, icon, panel } from "./view.ts";

export const ART_KINDS = ["cover", "thumbnail"] as const;
export type ArtKind = (typeof ART_KINDS)[number];
export type Pending = "enhance" | "stills" | "pick";
interface Part {
  /** The newest filed picture, as the server names it. */
  filed: string | null;
  /** Where each candidate picked in this page was filed, by the candidate's file. */
  picks: Map<string, string>;
  /** The prompt as the art decision held it when the panel last looked. */
  stored: string;
  /** The prompt before the last Enhance. */
  before?: string;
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
  /** The sets of stills as the server holds them. */
  readonly stills: StillSets;
}

/**
 * One tile for each alternate of a set. A refusal or a failure takes the place
 * of its picture, and an agent still at work the place of what it will make.
 * A filed candidate cannot be filed twice.
 */
export function artTiles(set: StillsSet, picks: ReadonlyMap<string, string>, busy: boolean) {
  return set.candidates.map((result, index) => {
    if (result === null) return agentTile(set, index);
    if (!("file" in result)) return `<span>${failure(result)}</span>`;
    const filed = picks.has(result.file);
    return `<button data-candidate="${index}" data-job="${esc(set.job)}" aria-pressed="${filed}" ${filed || busy ? "disabled" : ""} title="${esc(result.reply)}">
      <img src="${fileUrl(result.file)}" alt="Candidate ${index + 1}"><b>${filed ? "Filed" : `File ${index + 1}`}</b></button>`;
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
    <button data-art-act="enhance">${icon("magic")}Enhance</button><button data-art-act="undo">Undo</button></div>
    <textarea id="${id}" maxlength="20000" rows="2"></textarea>
    <div class="stills-ask"><button class="soft" data-art-act="stills"></button>${countField(count)}</div>
    <p class="stills-status" role="status"></p>
    <div class="candidates"></div><p class="message" role="status"></p></section>`;
}

/**
 * Start a part's stills job, once. Returns whether one was started. The part
 * is marked from the click, before the prompt is saved, so a second click
 * while the save is on its way starts nothing. The mark is taken off when the
 * job was asked for or was not: from then on the server's set says whether
 * stills are being made, so nothing in this page can hold the button for
 * a job whose end it never hears of.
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
    cover: { filed: null, picks: new Map(), stored: "", pending: new Set(), message: "" },
    thumbnail: { filed: null, picks: new Map(), stored: "", pending: new Set(), message: "" },
  };
  const shown = new Map<ArtKind, string>();
  const drawTiles = tileDrawer();
  const within = <T extends HTMLElement>(kind: ArtKind, selector: string) =>
    el<T>(`#artwork [data-art="${kind}"] ${selector}`);

  function draw(kind: ArtKind) {
    const part = parts[kind];
    const button = (act: string) => within<HTMLButtonElement>(kind, `[data-art-act="${act}"]`);
    const enhancing = part.pending.has("enhance");
    within<HTMLTextAreaElement>(kind, "textarea").readOnly = enhancing;
    button("enhance").innerHTML = `${icon("magic")}${enhancing ? "Enhancing…" : "Enhance"}`;
    button("enhance").disabled = button("undo").disabled = enhancing;
    const set = actions.stills.of({ art: kind });
    const making = part.pending.has("stills") || actions.stills.making({ art: kind });
    button("stills").disabled = enhancing || making;
    button("stills").textContent = generateLabel(actions.stills.count, making);
    const count = within<HTMLInputElement>(kind, '[name="stillCount"]');
    count.disabled = making;
    if (document.activeElement !== count) count.value = String(actions.stills.count);
    // The pictures are replaced only when they change, so they do not load again on every draw.
    const filed = artFiled(kind, part.filed);
    if (shown.get(kind) !== filed) {
      within(kind, ".filed").innerHTML = filed;
      shown.set(kind, filed);
    }
    drawTiles(
      within(kind, ".candidates"),
      set?.job ?? "",
      set ? artTiles(set, part.picks, part.pending.has("pick")) : [],
    );
    within(kind, ".stills-status").innerHTML =
      staleNotice(actions.stills.stale) + stillsStatus(set, Date.now());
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
  async function load() {
    try {
      const filed = await get<Record<ArtKind, string | null>>("/api/art");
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
      const result = await post<{ text: string }>("/api/enhance", { text, target: "still" });
      part.before = text;
      box.value = result.text;
      await write(kind, result.text);
    } catch (error) {
      part.message = errorText(error);
    } finally {
      part.pending.delete("enhance");
      draw(kind);
    }
  }
  async function stills(kind: ArtKind) {
    const part = parts[kind];
    const prompt = within<HTMLTextAreaElement>(kind, "textarea").value;
    if (!prompt.trim()) return notify("Write a prompt first.");
    if (!actions.stills.take(within(kind, '[name="stillCount"]'))) return;
    // The number asked for is the one in the box at the click, whatever it is changed to after.
    const count = actions.stills.count;
    try {
      await startStillsOnce(part.pending, {
        changed: () => draw(kind),
        // The prompt a picture was made from is the prompt that is kept.
        save: () => write(kind, prompt),
        start: async () => {
          part.message = "";
          draw(kind);
          const job = await jobs.start("stills", `/api/art/${kind}/stills`, { prompt, count });
          // The set is the server's from here: its status line says how it goes and ends.
          actions.stills.expect({ art: kind }, job, prompt, count);
        },
      });
    } catch (error) {
      part.message = errorText(error);
      draw(kind);
    }
  }
  async function pick(kind: ArtKind, index: number, job: string | undefined) {
    const part = parts[kind];
    // A click that waited files nothing from a set that took the place of its own.
    const still = pickedFile(actions.stills.of({ art: kind }), job, index);
    if (still === null) return notify("These stills changed. Pick again.");
    if (part.picks.has(still) || part.pending.has("pick")) return;
    part.pending.add("pick");
    part.message = "Filing…";
    draw(kind);
    try {
      const { file } = await post<{ file: string }>(`/api/art/${kind}/pick`, { still });
      part.picks.set(still, file);
      part.filed = file;
      part.message = "";
    } catch (error) {
      part.message = errorText(error);
    } finally {
      part.pending.delete("pick");
      draw(kind);
    }
  }
  async function undo(kind: ArtKind) {
    const part = parts[kind];
    const before = part.before;
    if (before === undefined) return notify("No prompt edit to undo");
    if (!(await write(kind, before))) return;
    within<HTMLTextAreaElement>(kind, "textarea").value = before;
    part.before = undefined;
  }
  body.onchange = (event) => {
    const box = event.target;
    if (box instanceof HTMLInputElement && box.name === "stillCount")
      return void actions.stills.take(box);
    if (!(box instanceof HTMLTextAreaElement)) return;
    const kind = ART_KINDS.find((name) => box.closest(`[data-art="${name}"]`));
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
    else if (act === "stills") void stills(kind);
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
