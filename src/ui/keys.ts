import type { Decision } from "../core/types.ts";
import { trimOf } from "./cut-audio.ts";

export const trimSteps: Readonly<Record<string, number>> = {
  "trim-back": -1,
  "trim-forward": 1,
  "trim-back-five": -5,
  "trim-forward-five": 5,
};

export const picks = {
  start: { key: "1", other: "end" },
  end: { key: "2", other: "start" },
  "josh-in": { key: "3", other: "josh-out", host: "josh", side: "in" },
  "josh-out": { key: "4", other: "josh-in", host: "josh", side: "out" },
  "ian-in": { key: "5", other: "ian-out", host: "ian", side: "in" },
  "ian-out": { key: "6", other: "ian-in", host: "ian", side: "out" },
} as const;
export type Edge = keyof typeof picks;
export function isEdge(action: string): action is Edge {
  return Object.hasOwn(picks, action);
}
export function pickEdge(current: Edge, action: string): Edge | undefined {
  if (action === "edge") return picks[current].other;
  return isEdge(action) ? action : undefined;
}

export const voicePicks = { In: "7", Out: "8", Position: "9" } as const;
export type Part = keyof typeof voicePicks;
export function isPart(action: string): action is Part {
  return Object.hasOwn(voicePicks, action);
}

type Group = "cut" | "voice";
/** A bumper can show both editors. Only the last one picked takes T, E and the arrows. */
export function trimFocus() {
  let picked: Group = "cut";
  const listeners: (() => void)[] = [];
  return {
    active(d: Decision): Group {
      if (!("slot" in d)) return "cut";
      if (!trimOf(d)) return "voice";
      return d.slot.voiceOver ? picked : "cut";
    },
    pick(group: Group) {
      if (group === picked) return;
      picked = group;
      for (const draw of listeners) draw();
    },
    onChange(draw: () => void) {
      listeners.push(draw);
    },
  };
}
export type TrimFocus = ReturnType<typeof trimFocus>;

export function trimTarget(action: string, decision: Decision, busy: boolean, focus: TrimFocus) {
  if (isEdge(action) || action === "reset-audio") return busy ? "busy" : "cut";
  if (isPart(action)) return busy ? "busy" : "voice";
  if (action !== "edge" && action !== "extend" && !Object.hasOwn(trimSteps, action)) return null;
  return busy ? "busy" : focus.active(decision);
}

/**
 * What each key does outside a text box, a select or a slider, where keys keep
 * their own meaning. Keys are named as `KeyboardEvent.key` in lower case.
 */
export const KEYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries(picks).flatMap(([field, pick]) => [
      [pick.key, field],
      [`alt+${pick.key}`, field],
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(voicePicks).flatMap(([part, key]) => [
      [key, part],
      [`alt+${key}`, part],
    ]),
  ),
  "=": "zoom-in",
  "-": "zoom-out",
  "\\": "fit",
  " ": "play",
  j: "reverse",
  k: "pause",
  l: "shuttle",
  ",": "back",
  ".": "forward",
  i: "in",
  o: "out",
  x: "cut",
  delete: "cut",
  backspace: "cut",
  p: "picture",
  q: "mute-josh",
  w: "mute-ian",
  n: "upcoming",
  "[": "previous",
  "]": "next",
  u: "uncut",
  c: "only",
  a: "around",
  "shift+k": "around",
  t: "edge",
  e: "extend",
  h: "sting",
  "alt+arrowleft": "trim-back",
  "alt+arrowright": "trim-forward",
  "alt+shift+arrowleft": "trim-back-five",
  "alt+shift+arrowright": "trim-forward-five",
  r: "loop",
  m: "mute",
  s: "script",
  "?": "help",
  v: "switch",
  y: "retry",
  arrowleft: "back",
  arrowright: "forward",
  arrowup: "previous",
  arrowdown: "next",
};

type Modifiers = Partial<Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">>;
/** The action of a key, or null when it has none. */
export function keyAction(key: string, modifiers: Modifiers = {}): string | null {
  if (modifiers.ctrlKey || modifiers.metaKey) return null;
  const alt = modifiers.altKey ? "alt+" : "";
  const shift = modifiers.shiftKey && (modifiers.altKey || key === "k") ? "shift+" : "";
  const chord = alt + shift + key;
  return Object.hasOwn(KEYS, chord) ? KEYS[chord]! : null;
}

/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, or with Cmd. Text that is typed has the browser's own. */
export function historyKey(
  key: string,
  modifiers: Modifiers,
  focus: Focus,
): "undo" | "redo" | null {
  if (focus === "text" || modifiers.altKey || !(modifiers.ctrlKey || modifiers.metaKey))
    return null;
  if (key === "z") return modifiers.shiftKey ? "redo" : "undo";
  return key === "y" && !modifiers.shiftKey ? "redo" : null;
}

/** Whether an action runs again and again while its key is held down. */
export function repeatsWhileHeld(action: string): boolean {
  return action === "back" || action === "forward" || Object.hasOwn(trimSteps, action);
}

/**
 * Which keydowns of a held key run its action. Auto-repeat runs only the
 * action the key had when it went down, so letting go of Alt before the arrow
 * does not turn the rest of a trim into steps of the playhead.
 */
export function holding() {
  const began = new Map<string, string>();
  return {
    down(key: string, action: string, repeat: boolean): boolean {
      if (!repeat) {
        began.set(key, action);
        return true;
      }
      return began.get(key) === action && repeatsWhileHeld(action);
    },
    up(key: string) {
      began.delete(key);
    },
  };
}

/** Alt+arrow navigates history and Alt+digit can switch tabs, even inside a control. */
export function leavesPage(key: string, modifiers: Modifiers): boolean {
  return !!modifiers.altKey && /^(arrowleft|arrowright|\d)$/.test(key);
}

/** Where the keyboard is: in text being typed, in another form control, or on the page. */
export type Focus = "text" | "control" | "page";
const untyped = new Set([
  "number",
  "range",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "color",
  "file",
  "image",
]);
/** `type` is the input's type as the browser reports it; `editable` is contenteditable. */
export function focusOf(tag: string, type: string, editable: boolean): Focus {
  if (editable || tag === "textarea") return "text";
  if (tag === "input") return untyped.has(type) ? "control" : "text";
  return tag === "select" ? "control" : "page";
}

/**
 * The action of a key for where the keyboard is. A control or a text box
 * keeps its own keys, but Alt with an arrow or digit still trims in a control.
 */
export function focusedAction(key: string, modifiers: Modifiers, focus: Focus): string | null {
  if (focus === "text") return null;
  if (focus === "control" && !leavesPage(key, modifiers)) return null;
  return keyAction(key, modifiers);
}
