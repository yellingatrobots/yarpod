// The videos and bake-offs of the episode, as the server projects them from
// the event log: what is being made for a slot, and how the last one ended.
import type { BakeoffResult, BakeoffWork, VideoWork } from "../core/generation.ts";
import { elapsed, reader } from "./reader.ts";
import { failure, fileUrl } from "./models.ts";
import { when } from "./stills.ts";
import { esc } from "./view.ts";

export type Video = Pick<
  VideoWork,
  "job" | "slot" | "model" | "seconds" | "still" | "prompt" | "time" | "outcome"
> & {
  state: "running" | "stalled" | "done";
  error?: string;
  /** Its file, once there is one. Not there while an older server still runs. */
  file?: string | null;
};
export type Bakeoff = Pick<
  BakeoffWork,
  "job" | "slot" | "still" | "prompt" | "seconds" | "time" | "error"
> & {
  state: BakeoffWork["state"] | "stalled";
  models: readonly string[];
  results: readonly BakeoffResult[];
};
export interface Videos {
  videos: readonly Video[];
  bakeoffs: readonly Bakeoff[];
}

export function videoLists(notify: (message: string) => void) {
  const lists = reader<Videos>({
    url: "/api/videos",
    what: "Videos",
    empty: { videos: [], bakeoffs: [] },
    busy: ({ videos, bakeoffs }) =>
      [...videos, ...bakeoffs].some((work) => work.state === "running"),
    notify,
  });
  return {
    refresh: lists.refresh,
    changed: (listener: () => void) => lists.changed(listener),
    what: lists.what,
    get stale() {
      return lists.stale;
    },
    /** What was asked for a slot, the newest first. */
    of(slot: string): Videos {
      const { videos, bakeoffs } = lists.list;
      return {
        videos: videos.filter((video) => video.slot === slot),
        bakeoffs: bakeoffs.filter((bakeoff) => bakeoff.slot === slot),
      };
    },
  };
}
export type VideoLists = ReturnType<typeof videoLists>;

const since = (time: string, now: number) =>
  `<time data-since="${esc(time)}">${elapsed(time, now)}</time>`;

/** One video of the series, or the place of one: made by itself or in a bake-off. */
interface Take {
  readonly job: string;
  readonly model: string;
  /** Whether it is one of a bake-off, whose job alone does not say which. */
  readonly baked: boolean;
  readonly seconds: number;
  readonly time: string;
  readonly still: string;
  readonly prompt: string;
  readonly file: string | null;
  /** Why there is no video, or that it is being made. */
  readonly words: string;
}

function takeOfVideo(video: Video, now: number): Take {
  const { job, model, seconds, time, still, prompt, state, outcome, error } = video;
  const made = outcome !== null && "file" in outcome ? outcome.file : null;
  let words = error ?? "The video stalled.";
  if (state === "running") words = `making… ${since(time, now)}`;
  else if (outcome !== null && !("file" in outcome)) words = failure(outcome);
  else if (state === "stalled") words = esc(words);
  // One that is being made can have its file already: it is not in its slot yet.
  const file = state === "running" ? null : (made ?? video.file ?? null);
  return { job, model, baked: false, seconds, time, still, prompt, file, words };
}

function takesOfBakeoff(bakeoff: Bakeoff, now: number): Take[] {
  const { job, seconds, time, still, prompt, state, models, results, error } = bakeoff;
  return models.map((model) => {
    const result = results.find((each) => each.model === model);
    const made = result !== undefined && "media" in result ? result.media.path : null;
    let words =
      state === "running" ? `making… ${since(time, now)}` : esc(error ?? "No video was made.");
    if (result !== undefined && !("media" in result)) words = failure(result);
    return { job, model, baked: true, seconds, time, still, prompt, file: made, words };
  });
}

/** Every video of a slot, the newest first, whatever it was made by. */
export function takesOf({ videos, bakeoffs }: Videos, now: number): Take[] {
  return [
    ...videos.map((video) => takeOfVideo(video, now)),
    ...bakeoffs.flatMap((bakeoff) => takesOfBakeoff(bakeoff, now)),
  ].toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

/** A tile for each video: a click plays it large, and the button under it puts it in the slot. */
export function videoTiles(
  takes: readonly Take[],
  inSlot: string | null,
  nameOf: (model: string) => string,
): string[] {
  return takes.map((take, index) => {
    const about = `${esc(nameOf(take.model))} · ${take.seconds}s`;
    if (take.file === null) return `<span class="making"><b>${about}</b>${take.words}</span>`;
    const picked = take.file === inSlot;
    const number = takes.length - index;
    const model = take.baked ? ` data-model="${esc(take.model)}"` : "";
    return `<div class="still"><button data-large data-caption="${about} · ${esc(when(take.time))}" aria-label="Play video ${number} large" title="${esc(take.prompt)}">
      <video src="${fileUrl(take.file)}" poster="${fileUrl(take.still)}" preload="none" muted loop playsinline></video></button><small>${about}</small>
      <button data-slot="pick" data-job="${esc(take.job)}"${model} aria-pressed="${picked}"><b>${picked ? "In the show" : `Pick ${number}`}</b></button></div>`;
  });
}

/** That the last video of a slot stalled or failed, said in full: a tile has no room for it. */
export function videoStatus({ videos }: Videos) {
  const [last] = videos;
  if (!last || last.state === "running") return "";
  const { outcome } = last;
  if (outcome === null) return `<p role="alert">${esc(last.error ?? "The video stalled.")}</p>`;
  return "file" in outcome ? "" : `<p role="alert">${failure(outcome)}</p>`;
}

/** Every bake-off of a slot: the one that runs, and those with videos to compare. */
export function bakeoffStatus({ bakeoffs }: Videos, now: number) {
  return bakeoffs
    .map(({ job, state, time, models, results, error }) => {
      const made = results.filter((result) => "media" in result).length;
      if (state === "running") {
        const ended = `${results.length} of ${models.length} models ended`;
        return `<p>Bake-off · ${ended} · ${since(time, now)}</p>`;
      }
      const waits = state === "stalled" ? `<p role="alert">${esc(error ?? "")}</p>` : "";
      if (made === 0 && waits) return `<p>Bake-off · ${when(time)}</p>${waits}`;
      if (made === 0)
        return `<p>Bake-off · ${when(time)} · ${esc(error ?? "No video was made.")}</p>`;
      return `<button data-slot="compare" data-job="${esc(job)}">Compare bake-off · ${when(time)} · ${made} of ${models.length}</button>${waits}`;
    })
    .join("");
}
