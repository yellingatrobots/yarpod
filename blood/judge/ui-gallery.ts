import { PREFERENCES_DEFAULT } from "../../src/core/editor.ts";
import type { Decision } from "../../src/core/types.ts";
import type { StillsSet } from "../../src/ui/api.ts";
import type { ArtKind, Pending } from "../../src/ui/art.ts";
import type { Videos } from "../../src/ui/videos.ts";
import type { CountPreference } from "../../src/ui/stills.ts";
import type { Variety } from "../../src/core/variety.ts";
import { show } from "../../test/ui/stage.ts";
import { galleryHandles, patchTiles } from "../ui/host.js";
import { desk } from "./ui-desk.ts";
import { elapsed, reader } from "./ui-reader.ts";
import { instance } from "./ui-wasm.ts";

function pictures() {
  const wasm = instance();
  return <T>(cmd: unknown) => wasm.probe<T>({ Pictures: { cmd } });
}
const ask = pictures();
export const arrowTo = (key: string, at: number, n: number) =>
  ask<number | null>({ Arrow: { key, at, n } });
export const pickedFile = (sets: readonly StillsSet[], job: string | undefined, index: number) =>
  ask<string | null>({ File: { sets, job: job ?? null, index } });
export const planOf = (sets: readonly StillsSet[], count: number, variety: Variety) =>
  ask({ Plan: { sets, count, variety } });
export const stillsBusy = (set: StillsSet) => ask<boolean>({ Busy: { set } });
export const validCount = (value: unknown) => ask<boolean>({ Count: { value: value ?? null } });
export const stillTiles = (set: StillsSet) => ask<string[]>({ StillTiles: { set, state: show } });
export const artTiles = (set: StillsSet, busy: boolean) =>
  ask<string[]>({ ArtTiles: { set, busy, state: show } });
export const artFiled = (key: ArtKind, file: string | null) =>
  ask<string>({ Filed: { key, file: file ?? "" } });
export const artPrompt = (decisions: readonly Decision[], key: ArtKind) =>
  ask<string>({ Prompt: { decisions, key } });
export const artWithPrompt = (decisions: readonly Decision[], key: ArtKind, text: string) =>
  ask<Decision>({ Rewrite: { decisions, key, text } });

// A stand-in's pending set identifies one panel. Send all its clicks to
// the same editor, including those while the injected save/start waits.
const panels = new WeakMap<Set<Pending>, ReturnType<typeof desk>>();
export async function startStillsOnce(
  pending: Set<Pending>,
  steps: {
    save(): Promise<boolean>;
    start(): Promise<void>;
    changed(): void;
  },
) {
  const run = panels.get(pending) ?? desk();
  const reply = (msg: string, value: unknown, ok = true) =>
    run("jobs", "reply", {
      ...(panels.has(pending) ? {} : { state: show, place: { preferences: PREFERENCES_DEFAULT } }),
      event: { msg, value: JSON.stringify(value), ok },
    }).asks.flatMap((ask) => ("Host" in ask && ask.Host.name === "fetch" ? [ask.Host] : []));
  const save = reply("art-fields:cover:stills", { text: "A cover", number: 2 }).find(
    (ask) => ask.then === "saved",
  );
  if (!save) return false;
  panels.set(pending, run);
  pending.add("stills");
  steps.changed();
  try {
    const { ops } = JSON.parse(JSON.parse(save.body).body);
    const saved = await steps.save();
    const next = {
      ...show,
      revision: show.revision + 1,
      decisions: [...show.decisions, ops[0].decision],
    };
    const submit = reply(save.then, next, saved).find((ask) => ask.then.startsWith("submission:"));
    if (!submit) return false;
    try {
      await steps.start();
    } catch (error) {
      reply(submit.then, String(error), false);
      throw error;
    }
    reply(submit.then, { job: "art-job" });
    return true;
  } finally {
    panels.delete(pending);
    pending.delete("stills");
    steps.changed();
  }
}
interface Movie {
  job: string;
  model: string;
  time: string;
  file: string | null;
  words: string;
}
export function takesOf(videos: Videos, now: number) {
  const owner = videos.videos[0]?.slot ?? videos.bakeoffs[0]?.slot ?? "";
  return ask<Movie[]>({ Movies: { videos, owner } }).map((take) => ({
    ...take,
    file: take.file || null,
    // The test receives strings, not nodes for the clock to update.
    words: take.words.replace("</time>", elapsed(take.time, now) + "</time>"),
  }));
}
export function videoTiles(
  takes: Movie[],
  selected: string | null,
  nameOf: (model: string) => string,
) {
  return takes.map((take, i) =>
    ask<string>({
      MovieTile: {
        take: { ...take, file: take.file ?? "" },
        n: takes.length - i,
        selected,
        name: nameOf(take.model),
        stamp: when(Date.parse(take.time)),
      },
    }),
  );
}
function when(start: number) {
  return new Date(start).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function stillsStatus(set: StillsSet, now: number) {
  const start = Date.parse(set.time);
  return ask<string>({ Status: { set, stamp: when(start), start, now } });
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
    what: sets.what,
    refresh: sets.refresh,
    changed: sets.changed,
    tell: sets.tell,
    get stale() {
      return sets.stale;
    },
    get all() {
      return sets.list;
    },
    get count() {
      return preference.count;
    },
    get variety() {
      return preference.variety;
    },
    of(target: StillsSet["for"]) {
      return ask<number[]>({ Of: { sets: sets.list, target } }).map((i) => sets.list[i]);
    },
    take(input: HTMLInputElement) {
      if (!input.reportValidity() || !validCount(input.valueAsNumber)) return false;
      preference.prefer(input.valueAsNumber);
      sets.tell();
      return true;
    },
  };
}
// Each stand-in element, like each selector in the page, has its own set
// of retained handles and a corresponding Wasm history of written tiles.
export function tileDrawer() {
  const calls = new WeakMap<HTMLElement, ReturnType<typeof pictures>>();
  return (node: HTMLElement, owner: string, tiles: string[]) => {
    const call = calls.get(node) ?? pictures();
    calls.set(node, call);
    patchTiles(node, call({ Tiles: { owner, tiles } }));
  };
}
export function galleryDrawer() {
  const groups = new WeakMap<
    HTMLElement,
    { call: ReturnType<typeof pictures>; draw: ReturnType<typeof galleryHandles> }
  >();
  return (
    node: HTMLElement,
    owner: string,
    sets: StillsSet[],
    tilesOf: (set: StillsSet) => string[],
  ) => {
    const group = groups.get(node) ?? { call: pictures(), draw: galleryHandles() };
    groups.set(node, group);
    const plan = group.call({ Draw: { owner, sets, state: show, tiles: sets.map(tilesOf) } });
    group.draw({ selector: "", plan }, node);
  };
}
