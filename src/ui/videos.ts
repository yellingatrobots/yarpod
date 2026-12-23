// The videos and bake-offs of the episode, as the server projects them from
// the event log: what is being made for a slot, and how the last one ended.
import type { BakeoffResult, BakeoffWork, VideoWork } from "../core/generation.ts";
import { elapsed, reader } from "./reader.ts";
import { esc } from "./view.ts";

export type Video = Pick<
  VideoWork,
  "job" | "slot" | "model" | "seconds" | "still" | "prompt" | "time" | "outcome"
> & { state: "running" | "stalled" | "done"; error?: string };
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

/** How the last video of a slot ended when it gave none, or that it is being made. */
export function videoStatus({ videos }: Videos, now: number) {
  const [last] = videos;
  if (!last) return "";
  if (last.state === "running") return `<p>Making a video · ${since(last.time, now)}</p>`;
  const { outcome } = last;
  if (outcome === null) return `<p role="alert">${esc(last.error ?? "The video stalled.")}</p>`;
  if ("refused" in outcome) return `<p role="alert">Refused: ${esc(outcome.refused)}</p>`;
  return "failed" in outcome ? `<p role="alert">${esc(outcome.failed)}</p>` : "";
}

/** Every bake-off of a slot: the one that runs, and those with videos to compare. */
export function bakeoffStatus({ bakeoffs }: Videos, now: number, when: (time: string) => string) {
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
