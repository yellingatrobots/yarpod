import {
  FRAME_RATE,
  frameToSeconds,
  lengthOf,
  timecode,
  type Frame,
  type Range,
} from "../core/time.ts";
import { HOSTS, type CutDecision, type Decision, type Layout, type Slot } from "../core/types.ts";
import { openingOf, outAtOrAfter, type State } from "./timeline.ts";

export function el<T extends HTMLElement = HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);
  if (!node) throw Error(`Missing ${selector}`);
  return node;
}
/** The picked row may be well down the inspector, especially on a recorded bumper. */
export function revealTrim() {
  document
    .querySelector('.trim-controls .timing:has(.pick-edge[aria-pressed="true"])')
    ?.scrollIntoView({ block: "nearest" });
}
export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Give the topmost overlay the first Escape, ahead of the editor and playback. */
export function dismissOverlay() {
  const menu = el<HTMLDetailsElement>("#track-menu");
  if (menu.open) {
    menu.open = false;
    el("#track-menu summary").focus();
    return true;
  }
  const refusal = el("#render-error");
  if (refusal.hidden) return false;
  refusal.hidden = true;
  return true;
}

/** A tool can stay open while the show plays. Never leave hidden comparisons playing. */
export function panel(id?: string) {
  const open = document.querySelector<HTMLElement>(".panel:not([hidden])")?.id;
  for (const node of document.querySelectorAll<HTMLElement>(".panel")) {
    if (!node.hidden && node.id === "results" && id !== node.id) {
      for (const video of node.querySelectorAll("video")) video.pause();
      el("#comparisons").replaceChildren();
      el("#replay").onclick = null;
    }
    node.hidden = node.id !== id;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("header [aria-controls]"))
    button.setAttribute("aria-expanded", String(button.getAttribute("aria-controls") === id));
  if (open !== id) for (const listener of panelListeners) listener(id);
}
const panelListeners: ((id: string | undefined) => void)[] = [];
/** Hear of the panel that is open, or that none is, whenever that changes. */
export function onPanel(listener: (id: string | undefined) => void) {
  panelListeners.push(listener);
}
export function esc(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const paths: Record<string, string> = {
  play: "M6 4v16l14-8z",
  pause: "M8 5v14M16 5v14",
  prev: "M5 5v14M19 5 9 12l10 7z",
  next: "M19 5v14M5 5l10 7-10 7z",
  undo: "M9 6 4 11l5 5M4 11h10q6 0 6 5t-6 5h-3",
  redo: "M15 6l5 5-5 5M20 11H10q-6 0-6 5t6 5h3",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  down: "M6 9l6 6 6-6",
  close: "M6 6l12 12M6 18 18 6",
  cut: "M8 8l13 12M8 16 21 4M8 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  segment: "M5 21V4m0 1q4-3 8-1t7 0v10q-3 2-7 0t-8 1",
  show: "M4 4v16M8 12h13m-5-5 5 5-5 5",
  closing: "M4 4h16v16H4zM4 9h16M8 4 6 9m8-5-2 5m8-5-2 5",
  opening: "M4 4h16v16H4zM8 9h8M8 12h8M10 15h4",
  coldOpen: "M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3",
  picture: "M3 5h18v14H3zM12 5v14",
  plus: "M5 12h14M12 5v14",
  magic:
    "M10 3C9 10 8 11 2 12c6 1 7 2 8 9 1-7 2-8 8-9-6-1-7-2-8-9ZM19 2v6m-3-3h6m-2 11v5m-2.5-2.5h5",
  keyboard:
    "M2 5h20v14H2zM5 9h.1m3.3 0h.1m3.3 0h.1m3.3 0h.1m3.3 0h.1M5 12h.1m3.3 0h.1m3.3 0h.1m3.3 0h.1m3.3 0h.1M8 15h8",
  mic: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2m-7 9v3",
  audio: "M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12",
  mute: "M3 9h4l5-4v14l-5-4H3zM17 10l5 5m-5 0 5-5",
  loop: "M3 11V9q0-4 4-4h13m-4-3 4 3-4 4M21 13v2q0 4-4 4H4m4 3-4-3 4-4",
  script: "M4 5h16M4 10h12M4 15h16M4 20h10",
  pin: "M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v6m0 8v6M2 12h6m8 0h6",
  expand: "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6",
  trash: "M3 6h18M9 6V3h6v3m-10 0 2 15h10l2-15m-9 4v7m4-7v7",
  markIn: "M15 3H8v18h7",
  markOut: "M9 3h7v18H9",
};
export function icon(name: string) {
  if (!Object.hasOwn(paths, name)) throw Error(`Missing icon: ${name}`);
  return `<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="${name === "pause" ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round" fill="${name === "play" ? "currentColor" : "none"}" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
/** What an Enhance button holds: while it works, a wheel that turns. */
export function enhanceLabel(working: boolean) {
  return working
    ? '<span class="wheel" aria-hidden="true"></span>Enhancing…'
    : `${icon("magic")}Enhance`;
}
export const hostName = { ian: "Ian", josh: "Josh" };
export const clock = (frame: number) => timecode(frame).slice(0, -3);
export function layoutName(layout: Layout) {
  return layout.kind === "twoUp"
    ? "Two-up"
    : layout.kind === "single"
      ? hostName[layout.host]
      : `Share · ${layout.preset}`;
}
export function nameOf(d: Decision) {
  switch (d.kind) {
    case "segment":
      return d.title || "Segment";
    case "show":
      return "Show";
    case "coldOpen":
      return "Cold open";
    case "cut":
      return d.certainty === "judgment" ? "Judgment cut" : "Cut";
    case "picture":
      return `Picture · ${layoutName(d.layout)}`;
    case "mute":
      return `${hostName[d.host]} muted`;
    case "opening":
      return "Opening";
    case "closing":
      return "Closing";
    case "art":
      return "Art";
    case "notes":
      return "Show notes";
  }
}
function removed(frames: number) {
  return frames === 1 ? "−1f" : `−${frameToSeconds(frames).toFixed(1)}s`;
}
function slotStatus(slot: Slot) {
  if (slot.voiceOver) return slot.video ? "Video + voice-over" : "Voice-over ready";
  return slot.video ? "Video ready" : slot.stillPrompt ? "Prompt saved" : "Empty slot";
}
export function description(d: Decision) {
  if (d.kind === "art") return "Cover and thumbnail prompts";
  if (d.kind === "notes") return "Summary and chapters";
  if (d.kind === "cut") {
    const order = d.cover
      ? `${hostName[d.cover.before.host]} → ${hostName[d.cover.after.host]}`
      : "No cover";
    const audio = HOSTS.filter((host) => d.audio[host].in || d.audio[host].out)
      .map((host) => ` · ${hostName[host]} audio`)
      .join("");
    return `${order} · ${removed(lengthOf(d.range))}${audio}`;
  }
  if ("slot" in d) {
    const status = slotStatus(d.slot);
    return d.kind === "segment" && d.stop < d.at ? `${removed(d.at - d.stop)} · ${status}` : status;
  }
  if (d.kind === "opening") {
    if (d.credits === "show") return "Show credits";
    return d.title ? "Coding credits" : "Coding credits · no name yet";
  }
  if (d.kind === "mute") return `${frameToSeconds(lengthOf(d.range)).toFixed(2)}s silent`;
  return `${clock(d.range.start)} – ${clock(d.range.end)} source`;
}
/**
 * The decisions that are listed and compared: not the art and the show notes, which have
 * panels of their own, and not the mutes, which can be many and are seen on their host's track.
 */
export function listed(decisions: readonly Decision[]): Decision[] {
  return decisions.filter((d) => d.kind !== "art" && d.kind !== "notes" && d.kind !== "mute");
}
export function marker(state: State, d: Decision) {
  return state.timeline.markers.find((m) => m.decision === d.id)?.out;
}
/** Where a decision is in the recording; the closing is after all of it. */
function sourceOf(d: Decision) {
  if ("range" in d) return d.range.start;
  return "at" in d ? d.at : Infinity;
}
/**
 * The listed decisions in the order of the show; the art decision places nothing in it.
 * Those on one frame of the show are in the order of the recording: a cut is before the
 * segment that starts at its Start. A mute is among them while it is the one selected.
 */
export function ordered(state: State, selected?: Decision) {
  const out = (d: Decision) => marker(state, d) ?? Infinity;
  const mute = state.decisions.filter((d) => d.kind === "mute" && d.id === selected?.id);
  return [...listed(state.decisions), ...mute].toSorted(
    (a, b) => (out(a) === out(b) ? sourceOf(a) - sourceOf(b) : out(a) - out(b)) || 0,
  );
}
export const modeNames = { uncut: "Uncut", only: "Cut only", around: "Around join" };
export type Mode = keyof typeof modeNames;
export const defaultRoll = { before: 2 * FRAME_RATE, after: 2 * FRAME_RATE };

export function signedFrames(frames: number) {
  return frames < 0 ? `−${-frames}` : frames > 0 ? `+${frames}` : "0";
}

/** A bumper at a cut's Start delays the returning conversation, including its silence. */
export function resumeAt(state: State, join: number) {
  const clip = state.timeline.shots.find((s) => s.out.start === join && s.source.kind === "clip");
  if (!clip || !state.decisions.some((d) => d.kind === "segment" && d.id === clip.decision))
    return join;
  return clip.out.end;
}

/** The playhead can cross the join without crossing the removed source frames. */
export function audioFrame(
  state: State & { without?: string },
  cut: CutDecision,
  side: "in" | "out",
) {
  const edges = cutEdges(state, cut, state.without === cut.id ? "uncut" : "around");
  return side === "in" ? edges.start : resumeAt(state, edges.end);
}

export function cutEdges(state: State, cut: CutDecision, mode: Mode) {
  if (mode === "around") {
    const join = marker(state, cut);
    if (join === undefined) throw Error(`Missing join for ${cut.id}`);
    return { start: join, end: join };
  }
  // No insert can start inside a cut. One can start exactly at its Start.
  const start = outAtOrAfter(state, cut.range.start);
  return { start, end: start + lengthOf(cut.range) };
}

function cutAudition(state: State, cut: CutDecision, mode: Mode, roll: typeof defaultRoll) {
  if (mode === "around" && marker(state, cut) === undefined) return null;
  const edges = cutEdges(state, cut, mode);
  if (mode === "only") return edges;
  return {
    start: Math.max(0, edges.start - roll.before),
    end: Math.min(state.timeline.frames, edges.end + roll.after),
  };
}

/** Where all of a mute or of the opening plays; null for the kinds that are more than that. */
function ownStretch(state: State, d: Decision, out: Frame): Range | null {
  if (d.kind === "mute") return { start: out, end: out + lengthOf(d.range) };
  return d.kind === "opening" ? openingOf(state)!.out : null;
}

export function audition(state: State, d: Decision, mode: Mode = "around", roll = defaultRoll) {
  if (d.kind === "cut") return cutAudition(state, d, mode, roll);
  const out = marker(state, d);
  if (out === undefined) return null;
  const around = ({ start, end }: Range): Range => ({
    start: Math.max(0, start - roll.before),
    end: Math.min(state.timeline.frames, end + roll.after),
  });
  const own = ownStretch(state, d, out);
  if (own) return around(own);
  // A sting placed past the picture and the voice is still heard to its end.
  const sting = state.timeline.sounds.find((s) => s.decision === d.id && s.role === "sting");
  const through = (end: Frame) =>
    Math.min(state.timeline.frames, Math.max(end, sting?.out.end ?? 0));
  if (d.kind === "segment" && !d.slot.video && d.stop < d.at)
    return { start: Math.max(0, out - roll.before), end: through(out + roll.after) };
  if ("slot" in d && (d.slot.voiceOver || (d.kind === "segment" && d.slot.video))) {
    const take = d.slot.voiceOver;
    const pictureEnd =
      d.kind === "closing" ? state.timeline.frames : out + (d.slot.video?.frames ?? 0);
    const voiceEnd = take ? out + take.offset + lengthOf(take.range) : out;
    return {
      start: Math.max(0, out - roll.before),
      end: through(Math.max(pictureEnd, voiceEnd) + roll.after),
    };
  }
  const length = "slot" in d ? (d.slot.video?.frames ?? 0) : 0;
  return { start: Math.max(0, out - 2 * FRAME_RATE), end: through(out + length + 3 * FRAME_RATE) };
}
