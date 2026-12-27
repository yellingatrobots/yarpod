import { FRAME_RATE, frameToSeconds, lengthOf, timecode, type Range } from "../core/time.ts";
import { HOSTS, type Decision, type HostId, type Peaks } from "../core/types.ts";
import type { Tone } from "./bleeps.ts";
import { inspector } from "./inspector.ts";
import { openingOf, outAtOrAfter, shotAt, type State } from "./timeline.ts";
import { drawTracks, type TrackPreference } from "./tracks.ts";
import { fit, focusPass, frameAt, position, reveal, ticks, zoom, type Viewport } from "./zoom.ts";
import { clock, description, el, esc, icon, layoutName, marker, nameOf, ordered } from "./view.ts";

export function watch(state: State, current: Decision) {
  const decisions = ordered(state, current);
  const opening = openingPlace(state, decisions);
  el("#stack").innerHTML = decisions
    .flatMap((d, index) => {
      const out = marker(state, d);
      const active = d === current;
      const row = `<article class="${d.kind} ${active ? "active" : ""}">
      <button class="item" data-act="select" data-id="${esc(d.id)}"><span class="symbol">${icon(d.kind)}</span>
      <span><b>${esc(nameOf(d))}</b><small>${out === undefined ? "Not in show" : clock(out)} · ${description(d)}</small></span>
      ${icon(active ? "down" : "right")}</button>${active ? inspector(state, d) : ""}</article>`;
      return index === opening ? [openingRow, row] : [row];
    })
    .concat(closingRow(state))
    .join("");
}
/**
 * Before which of the listed decisions the opening credits play: the show has them before
 * there is a decision about them, which a click makes. -1 once there is one.
 */
export function openingPlace(state: State, decisions: readonly Decision[]): number {
  if (decisions.some((d) => d.kind === "opening")) return -1;
  const start = openingOf(state)?.out.start;
  if (start === undefined) return -1;
  return decisions.findIndex(
    (d) => (marker(state, d) ?? Infinity) >= start && d.kind !== "coldOpen",
  );
}
const openingRow = `<article class="opening"><button class="item" data-act="opening"><span class="symbol">${icon("opening")}</span>
      <span><b>Opening</b><small>Show credits · or a coding episode’s</small></span>${icon("plus")}</button></article>`;
/** Every show has an ending: it is in the list before it has a slot of its own, which a click makes. */
function closingRow(state: State) {
  if (state.decisions.some((d) => d.kind === "closing")) return [];
  return [
    `<article class="closing"><button class="item" data-act="closing"><span class="symbol">${icon("closing")}</span>
      <span><b>Closing</b><small>Stock credits · make a video for the ending</small></span>${icon("plus")}</button></article>`,
  ];
}

function scale(state: State, view: Viewport) {
  const label = view.span < 20 * FRAME_RATE ? timecode : clock;
  const width = el("#scrub").clientWidth;
  el("#ticks").innerHTML = ticks(view, width)
    .map(({ frame, x, major }) => {
      const left = `left:${x * 100}%`;
      const mark = `<i style="${left}"></i>`;
      if (!major) return mark;
      const shift = x * width < 32 ? 0 : (1 - x) * width < 32 ? -100 : -50;
      return `${mark}<span style="${left};transform:translateX(${shift}%)">${label(frame)}</span>`;
    })
    .join("");
  const flags = ordered(state).flatMap((d) => {
    const out = marker(state, d);
    if (out === undefined || out < view.left || out >= view.left + view.span) return [];
    return [{ d, out, position: position(view, out) * 100 }];
  });
  // Alternate flag rows: a cut and its following segment often share a frame.
  el("#flags").innerHTML = flags
    .map(({ d, out, position }, i) => {
      const next = flags[i + 2]?.position ?? 100;
      const previous = flags[i - 2]?.position ?? 0;
      const flip = position > 90;
      const space = flip ? (position - previous) / 2 : next - position;
      const width = !flip && next > 90 && flags[i + 2] ? space / 2 : space;
      return `<button data-act="select" data-id="${esc(d.id)}" class="flag ${d.kind} ${flip ? "flip" : ""}" style="left:${position}%;--flag-row:${i % 2};--space:${width}cqw" title="${esc(nameOf(d))} · ${clock(out)}"><span>${icon(d.kind)}<em>${esc(nameOf(d))}</em></span></button>`;
    })
    .join("");
}

interface CutWindow {
  edges: Range;
  span: Range;
}
function showEdges(view: Viewport, pass?: CutWindow) {
  const band = el("#edges");
  if (!pass) return band.replaceChildren();
  const start = position(view, pass.edges.start);
  const end = position(view, pass.edges.end);
  const line = (x: number, label: string) =>
    x < 0 || x > 1
      ? ""
      : `<b style="left:${x * 100}%" class="${x > 0.9 ? "flip" : ""}"><span>${label}</span></b>`;
  const left = Math.max(0, start);
  const width = Math.max(0, Math.min(1, end) - left);
  const shade = width ? `<i style="left:${left * 100}%;width:${width * 100}%"></i>` : "";
  const join = start === end;
  band.innerHTML =
    shade + (join ? line(start, "Stop · Start") : line(start, "Stop") + line(end, "Start"));
}

export interface Muting {
  /** Mute a host in a stretch of the show, on the clock that is shown. */
  mute: (host: HostId, out: Range) => void;
  unmute: (id: string) => void;
}
/** Shift and a drag on a host's sound: the stretch from one frame to the other, both in it. */
interface MuteDrag {
  readonly host: HostId;
  readonly from: number;
  to: number;
  /** Whether it went anywhere: a click is not a drag. */
  moved: boolean;
  readonly x: number;
  /** The mute it began on, which a click unmutes. */
  readonly on: string | undefined;
}
const spanOf = ({ from, to }: MuteDrag): Range => ({
  start: Math.min(from, to),
  end: Math.max(from, to) + 1,
});

export function ruler(
  initial: State,
  peaks: Peaks,
  seek: (frame: number) => void,
  inspect: (id: string) => void,
  notify: (text: string) => void,
  places: TrackPreference,
  mutes: Muting,
) {
  const bar = el("#scrub");
  const tracks = drawTracks(peaks, notify, places);
  const menu = el<HTMLDetailsElement>("#track-menu");
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
  });
  let state = initial;
  let tones: Tone[] = [];
  let view = fit(state.timeline.frames);
  let out = 0;
  let marks: Range | null = null;
  let pass: CutWindow | undefined;
  let automatic = true;

  function selection(span: Range | null) {
    marks = span;
    const band = el("#range");
    const start = span && position(view, outAtOrAfter(state, span.start));
    const end = span && position(view, outAtOrAfter(state, span.end));
    band.hidden = start === null || end === null || start >= 1 || end < 0;
    if (start === null || end === null) return;
    band.style.left = `${100 * Math.max(0, start)}%`;
    band.style.width = `${100 * Math.max(0, Math.min(1, end) - Math.max(0, start))}%`;
  }
  function needle() {
    const x = position(view, out);
    el("#needle").hidden = x < 0 || x >= 1;
    el("#needle").style.left = `${x * 100}%`;
  }
  let drag: MuteDrag | undefined;
  function showDrag() {
    document.querySelector("#tracks .muting")?.remove();
    const track = drag?.moved && document.querySelector(`#tracks .track-${drag.host}`);
    if (!drag || !track) return;
    const span = spanOf(drag);
    const start = Math.max(0, position(view, span.start));
    const band = document.createElement("span");
    band.className = "muting";
    band.style.left = `${100 * start}%`;
    band.style.width = `${100 * (Math.min(1, position(view, span.end)) - start)}%`;
    band.textContent = `${frameToSeconds(lengthOf(span)).toFixed(2)}s`;
    track.append(band);
  }
  function draw() {
    scale(state, view);
    showEdges(view, pass);
    tracks(state, view, tones);
    showDrag();
    selection(marks);
    needle();
    el('[data-act="fit"]').textContent =
      view.span === state.timeline.frames
        ? "Fit"
        : `${(state.timeline.frames / view.span).toFixed(1)}×`;
  }
  function move(frame: number) {
    out = frame;
    const next = reveal(view, { frame, frames: state.timeline.frames });
    if (view === next) return needle();
    view = next;
    draw();
  }
  function fraction(event: MouseEvent) {
    const rect = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }
  function jump(event: MouseEvent) {
    seek(frameAt(view, fraction(event)));
  }
  bar.onclick = (event) => {
    // Shift is for muting, which the pointer's own events have done by now.
    if (event.shiftKey) return;
    const block =
      event.target instanceof Element &&
      event.target.closest<HTMLElement>("button.block, button.muted");
    if (!block || block.dataset.id === undefined) return;
    // Seek on the displayed clock before inspection can end a pass and change the viewport.
    if (event.detail > 0) jump(event);
    inspect(block.dataset.id);
  };
  bar.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      automatic = false;
      view = zoom(view, {
        frames: state.timeline.frames,
        anchor: fraction(event),
        factor: event.deltaY < 0 ? 1.5 : 1 / 1.5,
      });
      draw();
    },
    { passive: false },
  );
  let pressed: PointerEvent | undefined;
  bar.onpointerdown = (event) => {
    pressed = undefined;
    if (event.button !== 0) return;
    const muting = event.shiftKey && event.target instanceof Element ? event.target : null;
    const host = HOSTS.find((name) => muting?.closest(`#tracks .track-${name}`));
    if (host) {
      const from = frameAt(view, fraction(event));
      const on = muting?.closest<HTMLElement>("button.muted")?.dataset.id;
      drag = { host, from, to: from, moved: false, x: event.clientX, on };
      bar.setPointerCapture(event.pointerId);
      return;
    }
    const button = event.target instanceof Element && event.target.closest("button");
    if (button) {
      if (button.matches(".block, .muted")) pressed = event;
      return;
    }
    bar.setPointerCapture(event.pointerId);
    jump(event);
  };
  bar.onpointerup = bar.onpointercancel = (event) => {
    pressed = undefined;
    const done = drag;
    drag = undefined;
    showDrag();
    if (!done || event.type !== "pointerup") return;
    if (done.moved) mutes.mute(done.host, spanOf(done));
    else if (done.on !== undefined) mutes.unmute(done.on);
  };
  bar.onpointermove = (event) => {
    if (drag) {
      drag.to = frameAt(view, fraction(event));
      drag.moved ||= Math.abs(event.clientX - drag.x) > 3;
      return showDrag();
    }
    // Leave clicks to the block. Capture a drag on the bar so its release cannot select it.
    if (
      pressed?.pointerId === event.pointerId &&
      event.buttons === 1 &&
      Math.abs(event.clientX - pressed.clientX) > 3
    ) {
      bar.setPointerCapture(event.pointerId);
      pressed = undefined;
    }
    if (bar.hasPointerCapture(event.pointerId)) jump(event);
  };
  new ResizeObserver(draw).observe(bar);
  return {
    move,
    selection,
    update(
      next: State,
      markers: Tone[],
      frame: number,
      window?: CutWindow,
      transition?: Range | null,
    ) {
      const frames = next.timeline.frames;
      pass = window;
      const focus = pass?.span ?? transition;
      if (automatic && focus) view = focusPass(focus, frames);
      else if (automatic || view.span === state.timeline.frames) view = fit(frames);
      else view = reveal(view, { frame, frames });
      state = next;
      out = frame;
      tones = markers;
      draw();
    },
    zoom(action: string) {
      automatic = false;
      const frames = state.timeline.frames;
      view = reveal(view, { frame: out, frames });
      view =
        action === "fit"
          ? fit(frames)
          : zoom(view, {
              frames,
              anchor: position(view, out),
              factor: action === "zoom-in" ? 2 : 0.5,
            });
      draw();
    },
  };
}
export function upcoming(state: State, out: number) {
  let next: Decision | undefined,
    at = Infinity;
  for (const m of state.timeline.markers) {
    // There can be a mute every few seconds: none of them is announced.
    if (m.kind === "mute") continue;
    if (m.out > out && m.out < at) {
      next = state.decisions.find((d) => d.id === m.decision);
      at = m.out;
    }
  }
  return { next, seconds: Math.ceil(frameToSeconds(at - out)) };
}
export function showUpcoming(next: Decision | undefined, seconds: number) {
  const countdown = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  for (const button of document.querySelectorAll<HTMLButtonElement>(".upcoming")) {
    button.disabled = !next;
    button.className = `upcoming ${next?.kind ?? ""}`;
    button.innerHTML = next
      ? `Up next ${icon(next.kind)}<b>${esc(nameOf(next))}</b> <span>in ${countdown}</span> <kbd>N</kbd>`
      : "End of show";
    button.classList.toggle("near", seconds <= 5);
  }
}
export function shotLabel(state: State, out: number) {
  const shot = shotAt(state.timeline, out);
  if (!shot) return "";
  if (shot.source.kind === "hosts") return layoutName(shot.source.layout);
  if (shot.source.kind === "black") return "Black";
  const decision = state.decisions.find((d) => d.id === shot.decision);
  return decision ? nameOf(decision) : "Insert";
}
