export const trimSteps: Readonly<Record<string, number>> = {
  "trim-back": -1,
  "trim-forward": 1,
  "trim-back-five": -5,
  "trim-forward-five": 5,
};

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
