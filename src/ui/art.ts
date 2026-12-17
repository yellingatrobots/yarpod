import { emptyArt } from "../core/defaults.ts";
import type { ArtDecision, Decision } from "../core/types.ts";
import { get, post, type Candidate, type Job } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import { failure, fileUrl } from "./models.ts";
import { el, errorText, esc, icon, panel } from "./view.ts";

export const ART_KINDS = ["cover", "thumbnail"] as const;
export type ArtKind = (typeof ART_KINDS)[number];
export type Pending = "enhance" | "stills" | "pick";
interface Part {
  /** The newest filed picture, as the server names it. */
  filed: string | null;
  candidates?: Candidate[];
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
}

/** A refusal or a failure takes the place of its picture. A filed candidate cannot be filed twice. */
export function artCandidates(
  candidates: readonly Candidate[],
  picks: ReadonlyMap<string, string>,
  busy: boolean,
) {
  return candidates
    .map((result, index) => {
      if (!("file" in result)) return `<span>${failure(result)}</span>`;
      const filed = picks.has(result.file);
      return `<button data-candidate="${index}" aria-pressed="${filed}" ${filed || busy ? "disabled" : ""} title="${esc(result.reply)}">
      <img src="${fileUrl(result.file)}" alt="Candidate ${index + 1}"><b>${filed ? "Filed" : `File ${index + 1}`}</b></button>`;
    })
    .join("");
}

export function artFiled(kind: ArtKind, filed: string | null) {
  if (filed === null) return `<small>No ${labels[kind].toLowerCase()} filed yet.</small>`;
  return `<img src="${fileUrl(filed)}" alt="Filed ${labels[kind].toLowerCase()}"><small>Filed at ${esc(filed)}</small>`;
}

function partMarkup(kind: ArtKind) {
  const id = `art-${kind}-prompt`;
  return `<section data-art="${kind}"><h3>${labels[kind]}</h3><div class="filed"></div>
    <div class="row"><label for="${id}">Prompt</label><span class="grow"></span>
    <button data-art-act="enhance">${icon("magic")}Enhance</button><button data-art-act="undo">Undo</button></div>
    <textarea id="${id}" maxlength="20000" rows="2"></textarea>
    <button class="soft" data-art-act="stills">Generate 3</button>
    <div class="candidates"></div><p class="message" role="status"></p></section>`;
}

/**
 * Start a part's stills job, once. Returns whether one was started. The part
 * is marked from the click, before the prompt is saved, so a second click
 * while the save is on its way starts nothing. The mark stays on the part
 * until its job ends; it is taken off here only when no job was started.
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
  let started = false;
  try {
    if (!(await steps.save())) return false;
    await steps.start();
    started = true;
    return true;
  } finally {
    if (!started) {
      pending.delete("stills");
      steps.changed();
    }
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
  body.innerHTML = ART_KINDS.map(partMarkup).join("");
  const parts: Record<ArtKind, Part> = {
    cover: { filed: null, picks: new Map(), stored: "", pending: new Set(), message: "" },
    thumbnail: { filed: null, picks: new Map(), stored: "", pending: new Set(), message: "" },
  };
  const shown = new Map<ArtKind, string>();
  const within = <T extends HTMLElement>(kind: ArtKind, selector: string) =>
    el<T>(`#artwork [data-art="${kind}"] ${selector}`);

  function draw(kind: ArtKind) {
    const part = parts[kind];
    const button = (act: string) => within<HTMLButtonElement>(kind, `[data-art-act="${act}"]`);
    const enhancing = part.pending.has("enhance");
    within<HTMLTextAreaElement>(kind, "textarea").readOnly = enhancing;
    button("enhance").innerHTML = `${icon("magic")}${enhancing ? "Enhancing…" : "Enhance"}`;
    button("enhance").disabled = button("undo").disabled = enhancing;
    button("stills").disabled = enhancing || part.pending.has("stills");
    button("stills").textContent = part.pending.has("stills") ? "Generating…" : "Generate 3";
    // The pictures are replaced only when they change, so they do not load again on every draw.
    const filed = artFiled(kind, part.filed);
    const gallery = artCandidates(part.candidates ?? [], part.picks, part.pending.has("pick"));
    const html = JSON.stringify([filed, gallery]);
    if (shown.get(kind) !== html) {
      within(kind, ".filed").innerHTML = filed;
      within(kind, ".candidates").innerHTML = gallery;
      shown.set(kind, html);
    }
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
  function finished(kind: ArtKind, job: Job) {
    const part = parts[kind];
    part.pending.delete("stills");
    if (job.state === "failed") part.message = job.message ?? "Job failed";
    if (job.state === "done" && job.kind === "stills") part.candidates = job.result.candidates;
    draw(kind);
  }
  async function stills(kind: ArtKind) {
    const part = parts[kind];
    const prompt = within<HTMLTextAreaElement>(kind, "textarea").value;
    if (!prompt.trim()) return notify("Write a prompt first.");
    try {
      await startStillsOnce(part.pending, {
        changed: () => draw(kind),
        // The prompt a picture was made from is the prompt that is kept.
        save: () => write(kind, prompt),
        start: async () => {
          part.message = "";
          draw(kind);
          await jobs.start(
            "stills",
            `/api/art/${kind}/stills`,
            { prompt, count: 3 },
            { finish: (job) => finished(kind, job) },
          );
        },
      });
    } catch (error) {
      part.message = errorText(error);
      draw(kind);
    }
  }
  async function pick(kind: ArtKind, index: number) {
    const part = parts[kind];
    const result = part.candidates?.[index];
    if (!result || !("file" in result) || part.picks.has(result.file) || part.pending.has("pick"))
      return;
    part.pending.add("pick");
    part.message = "Filing…";
    draw(kind);
    try {
      const { file } = await post<{ file: string }>(`/api/art/${kind}/pick`, {
        still: result.file,
      });
      part.picks.set(result.file, file);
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
    if (button.dataset.candidate !== undefined) void pick(kind, Number(button.dataset.candidate));
    else if (act === "enhance") void enhance(kind);
    else if (act === "stills") void stills(kind);
    else if (act === "undo") void undo(kind);
  };
  el("#art").onclick = () => {
    panel(root.hidden ? "artwork" : undefined);
    if (!root.hidden) void load();
  };
  for (const kind of ART_KINDS) draw(kind);
  sync();
  return { sync };
}
