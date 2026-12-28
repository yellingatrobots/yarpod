/**
 * Placing a screen share: a drag on the monitor moves it and the wheel zooms it, while the
 * picture decision that shows it is selected and the playhead is in it. The same is in the
 * inspector as sliders. What he drags is a still of the share laid over the video, around
 * the hosts, so it follows the pointer and the render comes after.
 */
import { assert } from "../core/assert.ts";
import { clipsIn } from "../core/clips.ts";
import { OUTPUT_HEIGHT, OUTPUT_WIDTH, SHARE_ZOOM_MAX } from "../core/rules.ts";
import {
  hostsArea,
  movedView,
  placeShare,
  PLAIN_VIEW,
  shareArea,
  viewOfShare,
  withView,
  zoomedView,
  zoomsOf,
  type Rect,
} from "../core/share.ts";
import type { Frame } from "../core/time.ts";
import type { Decision, PictureDecision, ShareLayout, ShareView } from "../core/types.ts";
import { shotAt, type State } from "./timeline.ts";
import { bursts } from "./trim.ts";
import { el } from "./view.ts";

type SharePicture = PictureDecision & { readonly layout: ShareLayout };
type Share = State["episode"]["parts"][number]["shares"][number];

const isSharePicture = (d: Decision): d is SharePicture =>
  d.kind === "picture" && d.layout.kind === "share";

const partOf = (state: State, { range: { start } }: PictureDecision) =>
  state.episode.parts.find((p) => p.offset <= start && start < p.offset + p.frames);

/** The share that a picture decision shows, with the size of its recording. */
export function shareOf(state: State, d: SharePicture): Share {
  const part = partOf(state, d);
  const share = part?.shares.find(({ id }) => id === d.layout.share);
  assert(share, "a picture decision shows a share of its part");
  return share;
}

/** The frame of a share's own recording that is on the monitor, when `d` is what shows it. */
export function shareFrameAt(state: State, d: Decision, out: Frame) {
  const shot = shotAt(state.timeline, out);
  if (!shot || shot.decision !== d.id || shot.source.kind !== "hosts") return null;
  const { part, start, layout } = shot.source;
  if (layout.kind !== "share") return null;
  return { part, share: layout.share, frame: start + out - shot.out.start };
}

const percent = (value: number) => Math.round(value * 100);

function slider(name: string, label: string, at: { value: number; min: number; max: number }) {
  return `<label><b>${label}</b><input type="range" name="${name}" min="${at.min}" max="${at.max}" step="any" value="${at.value}">
    <output>${name === "zoom" ? percent(2 ** at.value) : percent(at.value)}%</output></label>`;
}

/** The inspector's part of it. Zoom is on a scale where each step doubles. */
export function framingRows(state: State, d: PictureDecision): string {
  if (!isSharePicture(d)) return "";
  const view = viewOfShare(d.layout);
  const { whole } = zoomsOf(shareOf(state, d), d.layout.preset);
  const clips = clipsIn(state.decisions, d);
  const zoom = {
    value: Math.log2(view.zoom),
    min: Math.log2(whole),
    max: Math.log2(SHARE_ZOOM_MAX),
  };
  return `<section class="framing" aria-label="Where the share is in the frame">
    ${slider("zoom", "Zoom", zoom)}
    ${slider("x", "Left · right", { value: view.x, min: 0, max: 1 })}
    ${slider("y", "Up · down", { value: view.y, min: 0, max: 1 })}
    <div class="row"><button class="soft" data-frame="fills" title="As large as it takes to leave no edge, centred">Fill the frame</button>
      <button class="soft" data-frame="whole" title="All of the share, with an edge where its shape is another">Whole share</button></div>
    ${clips > 1 ? `<small>It shows in ${clips} clips, and all of them change. Adjust this clip only <kbd>P</kbd> gives the one at the playhead its own.</small>` : ""}
    <small>Or drag the share on the monitor, and zoom with the wheel.</small></section>`;
}

interface FramingEdits {
  preview: {
    readonly state: State & { without?: string };
    readonly rate: number;
    frame: () => Frame;
    pause: () => void;
  };
  selected: () => Decision;
  state: () => State;
  save: (next: PictureDecision) => Promise<PictureDecision | "busy" | undefined>;
  notify: (message: string) => void;
}

const sameView = (a: ShareView, b: ShareView) => a.zoom === b.zoom && a.x === b.x && a.y === b.y;

/** The moves of a share, saved in bursts: what is dragged in one go is one change to undo. */
export function framingMoves(actions: Omit<FramingEdits, "preview"> & { changed: () => void }) {
  /** Moves that were given up or refused. He has been told why. */
  let lost = 0;
  const batch = bursts<PictureDecision, { base: PictureDecision; view: ShareView }>({
    ...actions,
    notify(message) {
      lost += 1;
      actions.notify(message);
    },
    async save({ base, view }) {
      const now = actions.state().decisions.find((d) => d.id === base.id);
      if (!now || !isSharePicture(now) || !isSharePicture(base))
        throw Error("The share is not shown there any more. The move was given up.");
      const [is, was] = [now.layout, base.layout];
      const isSame =
        is.share === was.share &&
        is.preset === was.preset &&
        partOf(actions.state(), now) === partOf(actions.state(), base) &&
        sameView(viewOfShare(is), viewOfShare(was));
      if (!isSame)
        throw Error("The share was placed another way meanwhile. This move was given up.");
      if (sameView(viewOfShare(now.layout), view)) return;
      const accepted = await actions.save({ ...now, layout: withView(now.layout, view) });
      if (accepted === undefined) lost += 1;
      return accepted;
    },
  });
  /** Where the share is, with a move that is not saved yet. */
  function view(d: SharePicture): ShareView {
    const { draft } = batch;
    return draft?.base.id === d.id ? draft.view : viewOfShare(d.layout);
  }
  return {
    view,
    /** `isHeld`: the pointer still has it, and nothing is saved until it is let go. */
    to(d: SharePicture, next: ShareView, isHeld = false) {
      const { draft } = batch;
      if (draft && draft.base.id !== d.id) return actions.notify("Still saving another share.");
      if (sameView(next, view(d))) return;
      batch.set({ base: draft?.base ?? d, view: next }, isHeld ? "pointer" : undefined);
    },
    letGo: () => batch.release("pointer"),
    /** Save what waits; false when that failed, so that nothing is built on it. */
    async drain() {
      const before = lost;
      await batch.drain();
      return lost === before;
    },
    pending: () => batch.draft !== undefined,
    isPending: (id: string) => batch.draft?.base.id === id,
  };
}

/** Pixels that a press may wander and still be a click, which plays. */
const CLICK_PIXELS = 3;
/** How much one notch of a wheel, 100 or so, zooms. */
const WHEEL_ZOOM = 0.0015;
/** Pixels in a line, for a browser that counts a wheel in lines. */
const WHEEL_LINE = 33;

const across = (pixels: number) => `${(pixels / OUTPUT_WIDTH) * 100}%`;
const down = (pixels: number) => `${(pixels / OUTPUT_HEIGHT) * 100}%`;

/** All of an area but the hosts' pictures, which stay to be seen in the video beneath. */
function aroundHosts(area: Rect, hosts: Rect): string {
  const corner = (x: number, y: number) =>
    `${((x - area.x) / area.width) * 100}% ${((y - area.y) / area.height) * 100}%`;
  const [right, bottom] = [hosts.x + hosts.width, hosts.y + hosts.height];
  const hole = [
    corner(hosts.x, hosts.y),
    corner(right, hosts.y),
    corner(right, bottom),
    corner(hosts.x, bottom),
    corner(hosts.x, hosts.y),
  ];
  return `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${hole.join(", ")})`;
}

export function framing(actions: FramingEdits) {
  const { preview } = actions;
  const monitor = el("#monitor");
  const cover = el("#framing");
  const image = el<HTMLImageElement>("#framing img");
  const moves = framingMoves({ ...actions, changed: draw });
  let drag: { x: number; y: number; from: ShareView; moved: boolean } | undefined;
  /** What is laid over the video: which frame of which share, and all of its layout. */
  let laid: string | undefined;
  const nameOf = ({ d, at }: NonNullable<ReturnType<typeof target>>) =>
    JSON.stringify([d.id, at, withView(d.layout, moves.view(d))]);

  /** What the monitor shows, when that is a share that the selected decision places. */
  function target() {
    const d = actions.selected();
    if (!isSharePicture(d) || preview.state.without) return null;
    const out = preview.frame();
    const at = shareFrameAt(preview.state, d, out);
    return at && { d, at, size: shareOf(actions.state(), d) };
  }
  function load({ at }: NonNullable<ReturnType<typeof target>>) {
    const query = new URLSearchParams({ ...at, frame: String(at.frame) });
    const url = `/api/share?${query}`;
    if (image.getAttribute("src") !== url) image.src = url;
  }
  /** The still over the video goes once the show moves on, or the share is elsewhere again. */
  function track() {
    const now = target();
    const isAimed = now !== null && preview.rate === 0;
    monitor.classList.toggle("aimed", now !== null);
    if (laid !== undefined && !(isAimed && nameOf(now) === laid)) laid = undefined;
    cover.hidden = laid === undefined;
  }
  function show(now: NonNullable<ReturnType<typeof target>>) {
    const { layout } = now.d;
    const view = moves.view(now.d);
    const area = shareArea(layout.preset);
    const at = placeShare(now.size, layout.preset, view);
    load(now);
    Object.assign(cover.style, {
      left: across(area.x),
      top: down(area.y),
      width: across(area.width),
      height: down(area.height),
      clipPath: aroundHosts(area, hostsArea(layout)),
    });
    Object.assign(image.style, {
      left: `${((at.x - area.x) / area.width) * 100}%`,
      top: `${((at.y - area.y) / area.height) * 100}%`,
      width: `${(at.width / area.width) * 100}%`,
      height: `${(at.height / area.height) * 100}%`,
    });
    laid = nameOf(now);
    cover.hidden = false;
  }
  function move(d: SharePicture, view: ShareView, isHeld = false) {
    preview.pause();
    moves.to(d, view, isHeld);
    const now = target();
    if (now) show(now);
  }
  /** The pointer in pixels of the finished picture. */
  function point(event: MouseEvent) {
    const rect = monitor.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * OUTPUT_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * OUTPUT_HEIGHT,
    };
  }

  const isPicture = (event: Event) =>
    event.target instanceof Element && event.target.matches("video");
  monitor.addEventListener("pointerenter", () => {
    const now = target();
    if (now && preview.rate === 0) load(now);
  });
  monitor.addEventListener("pointerdown", (event) => {
    const now = target();
    if (event.button !== 0 || !now || !isPicture(event)) return;
    drag = { ...point(event), from: moves.view(now.d), moved: false };
  });
  monitor.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const now = target();
    // The button can have come up outside the monitor, before the drag held the pointer.
    if (!now || !(event.buttons & 1)) return letGo();
    const to = point(event);
    const by = { x: to.x - drag.x, y: to.y - drag.y };
    const scale = monitor.clientWidth / OUTPUT_WIDTH;
    if (!drag.moved && Math.hypot(by.x, by.y) * scale <= CLICK_PIXELS) return;
    if (!drag.moved) monitor.setPointerCapture(event.pointerId);
    drag.moved = true;
    move(now.d, movedView(now.size, now.d.layout.preset, drag.from, by), true);
  });
  function letGo() {
    drag = undefined;
    moves.letGo();
  }
  /** The click that ends a drag does not play the show. */
  let dragged = false;
  for (const type of ["pointerup", "pointercancel"] as const)
    monitor.addEventListener(type, () => {
      dragged = drag?.moved ?? false;
      letGo();
      // The click comes at once after the release, or not at all.
      if (dragged) setTimeout(() => (dragged = false), 0);
    });
  monitor.addEventListener(
    "click",
    (event) => {
      if (dragged) event.stopPropagation();
    },
    true,
  );
  monitor.addEventListener(
    "wheel",
    (event) => {
      const now = target();
      if (!now || !event.deltaY) return;
      event.preventDefault();
      const view = moves.view(now.d);
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1;
      const zoom = view.zoom * Math.exp(-event.deltaY * pixels * WHEEL_ZOOM);
      move(now.d, zoomedView(now.size, now.d.layout.preset, view, zoom, point(event)));
    },
    { passive: false },
  );

  function slide(d: SharePicture, name: string, value: number) {
    const view = moves.view(d);
    const size = shareOf(actions.state(), d);
    if (name === "zoom") move(d, zoomedView(size, d.layout.preset, view, 2 ** value), true);
    else move(d, { ...view, [name]: Math.round(value * 1e4) / 1e4 }, true);
  }
  /** The inspector's rows: bound when they are new, and moved along with a drag. */
  function draw() {
    track();
    const section = document.querySelector<HTMLElement>(".framing");
    const d = actions.selected();
    if (!section || !isSharePicture(d)) return;
    const view = moves.view(d);
    const { whole, fills } = zoomsOf(shareOf(actions.state(), d), d.layout.preset);
    for (const [name, value, shown] of [
      ["zoom", Math.log2(view.zoom), view.zoom],
      ["x", view.x, view.x],
      ["y", view.y, view.y],
    ] as const) {
      const input = section.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      input.value = String(value);
      input.parentElement!.querySelector("output")!.textContent = `${percent(shown)}%`;
    }
    section.oninput = (event) => {
      if (event.target instanceof HTMLInputElement)
        slide(d, event.target.name, event.target.valueAsNumber);
    };
    // Let go of. It is not a field of the inspector's to save.
    section.onchange = (event) => {
      event.stopPropagation();
      moves.letGo();
    };
    section.onclick = (event) => {
      event.stopPropagation();
      const button = event.target instanceof Element && event.target.closest("button");
      if (!button) return;
      const zoom = button.dataset.frame === "whole" ? whole : fills;
      const size = shareOf(actions.state(), d);
      move(d, { ...PLAIN_VIEW, zoom: zoomedView(size, d.layout.preset, view, zoom).zoom });
    };
  }
  // Wherever the pointer comes up, and whatever became of the slider it was on.
  for (const type of ["pointerup", "pointercancel"] as const)
    document.addEventListener(type, () => moves.letGo());
  window.addEventListener("blur", letGo);
  const { pending, isPending } = moves;
  return { draw, track, drain: () => moves.drain(), pending, isPending };
}
