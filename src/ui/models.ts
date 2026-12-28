import { VIDEO_SECONDS, videoSecondsOf, type VideoSeconds } from "../core/rules.ts";
import type { Media } from "../core/types.ts";
import type { BakeResult, Ledger, Model } from "./api.ts";
import { afterCost, credited, dollars } from "./jobs.ts";
import { el, errorText, esc, panel } from "./view.ts";

export type Seconds = VideoSeconds;
export const fileUrl = (file: string) => `/api/file?path=${encodeURIComponent(file)}`;
export const price = (model: Model, seconds: Seconds) => model[`credits${seconds}`] ?? null;

/** The model that makes a video of this length for the least; the first of those that cost the same. */
export function cheapest(models: readonly Model[], seconds: Seconds): Model | undefined {
  let least: Model | undefined;
  for (const model of models) {
    const credits = price(model, seconds);
    if (credits === null) continue;
    if (least === undefined || credits < price(least, seconds)!) least = model;
  }
  return least;
}

export function lengths(seconds: Seconds) {
  return VIDEO_SECONDS.map(
    (n) => `<button data-seconds="${n}" aria-pressed="${seconds === n}">${n}s</button>`,
  ).join("");
}
function chip(model: Model) {
  return `<span class="gate ${model.gate}" title="${esc(model.gateNote)}">${esc(model.gate.replaceAll("-", " "))}</span>`;
}
export function modelLabel(model: Model) {
  return `<b>${esc(model.name)}</b>${chip(model)}`;
}

interface Selection {
  models: Model[];
  ledger: Ledger;
  /** The credits left in the Comfy account; undefined while that is not known. */
  left: () => number | undefined;
  seconds: Seconds;
  model: Model;
  select: (model: Model, seconds: Seconds) => void;
  bake?: (models: Model[], seconds: Seconds) => void;
}
export function picker(options: Selection) {
  const { models, ledger, select, bake } = options;
  const list = el("#models");
  const quote = el("#quote");
  const picked = new Set<Model>();
  let seconds = options.seconds;
  let shownLeft: number | undefined;
  function cost() {
    const left = (shownLeft = options.left());
    if (!bake) {
      const known = afterCost(null, left);
      quote.textContent = `${known ? `${known.words} · ` : ""}Select a model · Open a gate chip to read the provider’s terms.`;
      return;
    }
    const total = [...picked].reduce((sum, model) => sum + price(model, seconds)!, 0);
    const after = picked.size > 0 ? afterCost(total, left) : afterCost(null, left);
    quote.innerHTML = `<span>${picked.size} selected · ${credited(total)} · ${dollars(total, ledger)}${after ? `<small class="cost ${after.isShort ? "short" : ""}">${after.words}</small>` : ""}</span><button class="primary" ${picked.size < 2 || picked.size > 12 ? "disabled" : ""}>Run bake-off</button>`;
    el("#quote button").onclick = () => {
      panel();
      bake([...picked], seconds);
    };
  }
  function render() {
    el("#length").innerHTML = lengths(seconds);
    for (const button of document.querySelectorAll<HTMLButtonElement>("#length button"))
      button.onclick = () => {
        seconds = videoSecondsOf(Number(button.dataset.seconds)) ?? seconds;
        for (const m of picked) if (price(m, seconds) === null) picked.delete(m);
        render();
      };
    list.replaceChildren();
    for (const model of models) {
      const credits = price(model, seconds);
      const disabled = credits === null ? "disabled" : "";
      const label = `<span><b>${esc(model.name)}</b><small>${esc(model.provider)} · ${esc(model.output)}</small></span><strong>${credits === null ? "N/A" : `${credited(credits)}<small>${dollars(credits, ledger)}</small>`}</strong>`;
      const row = document.createElement("div");
      row.className = "model";
      row.innerHTML =
        (bake
          ? `<label><input type="checkbox" ${picked.has(model) ? "checked" : ""} ${disabled}>${label}</label>`
          : `<button aria-pressed="${model === options.model}" ${disabled}>${label}</button>`) +
        `<details><summary>${chip(model)}</summary><p>${esc(model.gateNote)}</p></details>`;
      if (bake) {
        const check = row.querySelector("input")!;
        check.onchange = () => {
          if (check.checked) picked.add(model);
          else picked.delete(model);
          cost();
        };
      } else
        row.querySelector("button")!.onclick = () => {
          panel();
          select(model, seconds);
        };
      list.append(row);
    }
    cost();
  }
  el("#picker h2").textContent = bake ? "Bake-off · pick 2–12 models" : "Video model";
  render();
  panel("picker");
  /** Draw what is left again when it was read anew, while the picker is open. */
  return () => {
    if (!el("#picker").hidden && options.left() !== shownLeft) cost();
  };
}

export function failure(result: { refused: string } | { failed: string }) {
  return "refused" in result ? `Refused: ${esc(result.refused)}` : `Failed: ${esc(result.failed)}`;
}

export function compareVideos(
  results: readonly BakeResult[],
  models: Model[],
  pick: (media: Media) => Promise<boolean>,
  notify: (message: string) => void,
) {
  const root = el("#comparisons");
  const replay = el<HTMLButtonElement>("#replay");
  root.replaceChildren();
  const videos: HTMLVideoElement[] = [];
  for (const entry of results) {
    const column = document.createElement("div");
    const model = models.find((m) => m.id === entry.model);
    column.innerHTML = model ? modelLabel(model) : esc(entry.model);
    if ("media" in entry) {
      const video = document.createElement("video");
      video.muted = video.loop = video.playsInline = true;
      video.src = fileUrl(entry.media.path);
      videos.push(video);
      const button = document.createElement("button");
      button.className = "primary";
      button.textContent = "Use this video";
      button.disabled = true;
      video.oncanplay = () => {
        if (!video.isConnected) return;
        button.disabled = false;
        ready();
      };
      video.onerror = () => {
        if (!video.isConnected) return;
        button.disabled = true;
        video.replaceWith("Cannot play this result");
        notify("Cannot play a bake-off result");
        ready();
      };
      button.onclick = async () => {
        button.disabled = true;
        try {
          if (await pick(entry.media)) panel();
        } catch (error) {
          notify(errorText(error));
        } finally {
          button.disabled = false;
        }
      };
      column.append(video, button);
    } else column.insertAdjacentHTML("beforeend", `<p>${failure(entry)}</p>`);
    root.append(column);
  }
  panel("results");
  replay.disabled = true;
  async function together() {
    const playable = videos.filter((video) => video.isConnected && !video.error);
    try {
      for (const video of playable) video.currentTime = 0;
      await Promise.all(playable.map((video) => video.play()));
    } catch (error) {
      if (!el("#results").hidden) notify(errorText(error));
    }
  }
  replay.onclick = together;
  function ready() {
    if (!videos.every((video) => video.readyState >= video.HAVE_FUTURE_DATA || video.error)) return;
    if (!replay.disabled || el("#results").hidden) return;
    replay.disabled = !videos.some((video) => !video.error);
    if (!replay.disabled) void together();
  }
}
