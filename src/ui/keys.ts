/**
 * What each key does outside a text box, a select or a slider, where keys keep
 * their own meaning. Keys are named as `KeyboardEvent.key` in lower case.
 */
export const KEYS: Readonly<Record<string, string>> = {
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

/** The action of a key, or null when it has none. */
export function keyAction(key: string): string | null {
  return Object.hasOwn(KEYS, key) ? KEYS[key]! : null;
}

/** Whether an action runs again and again while its key is held down. */
export function repeatsWhileHeld(action: string): boolean {
  return action === "back" || action === "forward";
}
