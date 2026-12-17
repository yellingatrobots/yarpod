import { frameToSeconds } from "../core/time.ts";
import type { Decision, Peaks } from "../core/types.ts";
import { bleepMarker, type Tone } from "./bleeps.ts";
import { inspector } from "./inspector.ts";
import { shotAt, shotStart, type State } from "./timeline.ts";
import { clock, description, el, esc, icon, layoutName, marker, nameOf, ordered } from "./view.ts";

export function watch(state: State, current: Decision) {
  el("#stack").innerHTML = ordered(state)
    .map((d) => {
      const out = marker(state, d);
      const active = d === current;
      return `<article class="${d.kind} ${active ? "active" : ""}">
      <button class="item" data-act="select" data-id="${esc(d.id)}"><span class="symbol">${icon(d.kind)}</span>
      <span><b>${esc(nameOf(d))}</b><small>${out === undefined ? "Not in show" : clock(out)} · ${description(d)}</small></span>
      ${icon(active ? "down" : "right")}</button>${active ? inspector(state, d) : ""}</article>`;
    })
    .join("");
}

function waves(state: State, peaks: Peaks) {
  const canvas = el<HTMLCanvasElement>("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw Error("No canvas context for waveforms");
  const { width, height } = canvas;
  const scale = width / state.timeline.frames;
  const parts = state.timeline.shots.map((shot) => ({
    out: shot.out,
    start: shotStart(state, shot),
  }));
  context.clearRect(0, 0, width, height);
  for (const host of ["josh", "ian"] as const) {
    const samples = peaks.hosts[host];
    const levels = new Float32Array(width);
    for (const { out, start } of parts) {
      if (start === null) continue;
      for (let frame = out.start; frame < out.end; frame++) {
        const x = Math.floor(frame * scale);
        const sample = Math.floor((start + frame - out.start) / peaks.framesPerPeak);
        levels[x] = Math.max(levels[x]!, samples[sample] ?? 0);
      }
    }
    context.fillStyle = getComputedStyle(document.body).getPropertyValue(`--${host}`);
    const middle = host === "josh" ? height / 4 : (height * 3) / 4;
    levels.forEach((v, x) => {
      const half = Math.max(1, Math.round((v * height) / 4));
      context.fillRect(x, middle - half, 1, half * 2);
    });
  }
}
export function ruler(state: State, peaks: Peaks, tones: Tone[]) {
  waves(state, peaks);
  const { frames } = state.timeline;
  const count = el("#scrub").clientWidth > 800 ? 12 : 6;
  el("#ticks").innerHTML = Array.from(
    { length: count + 1 },
    (_, i) =>
      `<span style="left:${(i * 100) / count}%">${clock(Math.floor((i * frames) / count))}</span>`,
  ).join("");
  const flags = ordered(state).flatMap((d) => {
    const out = marker(state, d);
    return out === undefined ? [] : [{ d, out, position: (out * 100) / frames }];
  });
  // Alternate lanes: a cut and its following segment often share a frame.
  el("#flags").innerHTML =
    flags
      .map(({ d, out, position }, i) => {
        const next = flags[i + 2]?.position ?? 100;
        const previous = flags[i - 2]?.position ?? 0;
        const flip = position > 90;
        const space = flip ? (position - previous) / 2 : next - position;
        const width = !flip && next > 90 && flags[i + 2] ? space / 2 : space;
        return `<button data-act="select" data-id="${esc(d.id)}" class="flag ${d.kind} ${flip ? "flip" : ""}" style="left:${position}%;--lane:${i % 2};--space:${width}cqw" title="${esc(nameOf(d))} · ${clock(out)}"><span>${icon(d.kind)}<em>${esc(nameOf(d))}</em></span></button>`;
      })
      .join("") + tones.map((tone, index) => bleepMarker(tone, index, frames)).join("");
}

export function scrub(seek: (frame: number) => void, frames: () => number) {
  const bar = el("#scrub");
  function jump(event: PointerEvent) {
    const rect = bar.getBoundingClientRect();
    seek(Math.floor(((event.clientX - rect.left) * frames()) / rect.width));
  }
  bar.onpointerdown = (event) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button")))
      return;
    bar.setPointerCapture(event.pointerId);
    jump(event);
  };
  bar.onpointermove = (event) => {
    if (bar.hasPointerCapture(event.pointerId)) jump(event);
  };
}
export function upcoming(state: State, out: number) {
  let next: Decision | undefined,
    at = Infinity;
  for (const m of state.timeline.markers) {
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
