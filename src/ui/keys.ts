import type { Decision } from "../core/types.ts";

export const trimSteps: Readonly<Record<string, number>> = {
  "trim-back": -1,
  "trim-forward": 1,
  "trim-back-five": -5,
  "trim-forward-five": 5,
};

export function trimTarget(action: string, decision: Decision, busy: boolean) {
  if (action !== "edge" && action !== "extend" && !Object.hasOwn(trimSteps, action)) return null;
  if (busy) return "busy";
  return "slot" in decision ? "voice" : "cut";
}

/**
 * What each key does outside a text box, a select or a slider, where keys keep
 * their own meaning. Keys are named as `KeyboardEvent.key` in lower case.
 */
export const KEYS: Readonly<Record<string, string>> = {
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
  p: "picture",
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

/** Alt with ← or → is the browser's Back and Forward. The editor always keeps it. */
export function leavesPage(key: string, modifiers: Modifiers): boolean {
  return !!modifiers.altKey && (key === "arrowleft" || key === "arrowright");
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
 * keeps its own keys, but Alt with an arrow means nothing to a control, so
 * there it still trims.
 */
export function focusedAction(key: string, modifiers: Modifiers, focus: Focus): string | null {
  if (focus === "text") return null;
  if (focus === "control" && !leavesPage(key, modifiers)) return null;
  return keyAction(key, modifiers);
}
