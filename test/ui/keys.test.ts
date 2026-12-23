// The key map: what each key does, which keys repeat while held, and that the
// help dialog and the hints in the page name the same keys.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  focusOf,
  focusedAction,
  historyKey,
  holding,
  KEYS,
  keyAction,
  leavesPage,
  pickEdge,
  repeatsWhileHeld,
  trimTarget,
} from "../../src/ui/keys.ts";
import { closing, cut, segment } from "../core/scenario.ts";

const page = readFileSync(new URL("../../src/ui/index.html", import.meta.url), "utf8");

it("steps a frame with the arrows and with comma and full stop", () => {
  expect(keyAction("arrowleft")).toBe("back");
  expect(keyAction("arrowright")).toBe("forward");
  expect(keyAction(",")).toBe("back");
  expect(keyAction(".")).toBe("forward");
});

it("moves between decisions with the arrows and with the brackets", () => {
  expect(keyAction("arrowup")).toBe("previous");
  expect(keyAction("arrowdown")).toBe("next");
  expect(keyAction("[")).toBe("previous");
  expect(keyAction("]")).toBe("next");
});

it("plays uncut, the cut only, or around the join and preserves Loop", () => {
  expect(keyAction("u")).toBe("uncut");
  expect(keyAction("c")).toBe("only");
  expect(keyAction("a")).toBe("around");
  expect(keyAction("shift+k")).toBe("around");
  expect(keyAction("r")).toBe("loop");
});

it("puts the sting at the playhead once per press of H", () => {
  expect(keyAction("h")).toBe("sting");
  expect(repeatsWhileHeld("sting")).toBe(false);
});

it("tries the server again with Y once per press, outside text fields", () => {
  expect(focusedAction("y", {}, "page")).toBe("retry");
  expect(focusedAction("y", {}, "text")).toBeNull();
  expect(repeatsWhileHeld("retry")).toBe(false);
  expect(page).toContain("Try again <kbd>Y</kbd>");
});

it("zooms in, out and to fit", () => {
  expect(keyAction("=")).toBe("zoom-in");
  expect(keyAction("-")).toBe("zoom-out");
  expect(keyAction("\\")).toBe("fit");
});

it("switches between the watch room and the review board with V", () => {
  expect(keyAction("v")).toBe("switch");
  const switching = Object.keys(KEYS).filter((key) => KEYS[key] === "switch");
  expect(switching).toEqual(["v"]);
});

it("has no action for a key outside the map, nor for a name every object has", () => {
  expect(keyAction("q")).toBeNull();
  expect(keyAction("constructor")).toBeNull();
  expect(keyAction("escape")).toBeNull();
});

it("switches edges and extends the active edit without stealing browser shortcuts", () => {
  expect(keyAction("t")).toBe("edge");
  expect(keyAction("e")).toBe("extend");
  expect(keyAction("arrowleft", { altKey: true })).toBe("trim-back");
  expect(keyAction("arrowright", { altKey: true })).toBe("trim-forward");
  expect(keyAction("arrowleft", { altKey: true, shiftKey: true })).toBe("trim-back-five");
  expect(keyAction("arrowright", { altKey: true, shiftKey: true })).toBe("trim-forward-five");
  expect(keyAction("k", { shiftKey: true })).toBe("around");
  expect(keyAction("u", { altKey: true })).toBeNull();
  expect(keyAction("t", { ctrlKey: true })).toBeNull();
  expect(keyAction("arrowright", { metaKey: true, altKey: true })).toBeNull();
});

it("picks any cut edge directly, with T switching only that pair", () => {
  const d = cut("join", 20, 40);
  const edges = ["start", "end", "josh-in", "josh-out", "ian-in", "ian-out"] as const;
  for (const [index, edge] of edges.entries()) {
    const action = keyAction(String(index + 1))!;
    expect(trimTarget(action, d, false)).toBe("cut");
    expect(trimTarget(action, d, true)).toBe("busy");
    expect(trimTarget(action, closing(), false)).not.toBe("voice");
    for (const previous of edges) expect(pickEdge(previous, action)).toBe(edge);
    expect(pickEdge(edge, keyAction("t")!)).toBe(edges[index ^ 1]);
  }
  expect(trimTarget("reset-audio", d, false)).toBe("cut");
});

it("has no key that puts the audio back at the cut", () => {
  expect(keyAction("0")).toBeNull();
  expect(keyAction("0", { altKey: true })).toBeNull();
  expect(Object.values(KEYS)).not.toContain("reset-audio");
});

it("keeps every Alt+digit from the browser and picks with Alt still held", () => {
  const alt = { altKey: true };
  for (const key of "0123456789") {
    expect(leavesPage(key, alt)).toBe(true);
    expect(leavesPage(key, {})).toBe(false);
    expect(focusedAction(key, alt, "text")).toBeNull();
  }
  for (const key of "123456") {
    expect(focusedAction(key, alt, "page")).toBe(keyAction(key));
    expect(focusedAction(key, alt, "control")).toBe(keyAction(key));
    expect(keyAction(key, { ...alt, ctrlKey: true })).toBeNull();
  }
});

it("repeats only transport and trim steps while a key is held", () => {
  const repeating = Object.keys(KEYS).filter((key) => repeatsWhileHeld(KEYS[key]!));
  expect(repeating.toSorted()).toEqual([
    ",",
    ".",
    "alt+arrowleft",
    "alt+arrowright",
    "alt+shift+arrowleft",
    "alt+shift+arrowright",
    "arrowleft",
    "arrowright",
  ]);
});

const NAMED: Record<string, string> = {
  space: " ",
  "←": "arrowleft",
  "→": "arrowright",
  "↑": "arrowup",
  "↓": "arrowdown",
};
it("lists in the help dialog exactly the keys of the map, Esc, Undo and Redo", () => {
  const help = page.slice(page.indexOf('<dialog id="help">'), page.indexOf('<dialog id="add">'));
  const listed = [...help.matchAll(/<dt>([^<]+)<\/dt>/g)]
    .flatMap((match) => match[1]!.trim().split(/\s+/))
    .map((name) => name.toLowerCase())
    .map((name) =>
      name
        .split("+")
        .map((part) => NAMED[part] ?? part)
        .join("+"),
    );
  // Undo and Redo are chords of their own: `historyKey`.
  const others = ["esc", "ctrl+z", "ctrl+shift+z"];
  expect(listed.toSorted()).toEqual([...Object.keys(KEYS), ...others].toSorted());
});

it("names both keys in the hint on each frame-step button", () => {
  expect(page).toContain('title="Previous frame (← or ,)"');
  expect(page).toContain('title="Next frame (→ or .)"');
});

it("goes on trimming only while the chord is held: letting go of Alt first steps nothing", () => {
  const held = holding();
  expect(held.down("arrowright", "trim-forward", false)).toBe(true);
  expect(held.down("arrowright", "trim-forward", true)).toBe(true);
  // Alt is let go; the arrow still repeats, now as the key that steps the playhead.
  expect(held.down("arrowright", "forward", true)).toBe(false);
  expect(held.down("arrowright", "forward", true)).toBe(false);
  held.up("arrowright");
  expect(held.down("arrowright", "forward", false)).toBe(true);
  expect(held.down("arrowright", "forward", true)).toBe(true);
  // Alt pressed during a held step does not start a trim either.
  expect(held.down("arrowright", "trim-forward", true)).toBe(false);
});
it("runs an action that does not repeat once per press", () => {
  const held = holding();
  expect(held.down(" ", "play", false)).toBe(true);
  expect(held.down(" ", "play", true)).toBe(false);
  expect(held.down("x", "cut", true)).toBe(false);
});

const chords = [
  ["arrowleft", {}, "trim-back"],
  ["arrowright", {}, "trim-forward"],
  ["arrowleft", { shiftKey: true }, "trim-back-five"],
  ["arrowright", { shiftKey: true }, "trim-forward-five"],
] as const;
it("routes only editing keys to slots or cuts, never to either during recording", () => {
  const actions = [
    keyAction("t"),
    keyAction("e"),
    ...chords.map(([key, modifiers]) => keyAction(key, { ...modifiers, altKey: true })),
  ];
  for (const decision of [closing(), segment("first", 0), cut("join", 20, 40)]) {
    for (const action of actions) {
      expect(trimTarget(action!, decision, false)).toBe(decision.kind === "cut" ? "cut" : "voice");
      expect(trimTarget(action!, decision, true)).toBe("busy");
    }
    expect(trimTarget("forward", decision, false)).toBeNull();
  }
});

it("never leaves Alt with an arrow to the browser, whose Back and Forward it is", () => {
  for (const [key, shift] of chords) {
    expect(leavesPage(key, { ...shift, altKey: true })).toBe(true);
    expect(leavesPage(key, { ...shift, altKey: true, ctrlKey: true })).toBe(true);
    expect(leavesPage(key, shift)).toBe(false);
  }
  expect(leavesPage("arrowup", { altKey: true })).toBe(false);
  expect(leavesPage("d", { altKey: true })).toBe(false);
});
it("trims from a number field or any other control, and does nothing in a text box", () => {
  expect(focusOf("input", "number", false)).toBe("control");
  expect(focusOf("input", "range", false)).toBe("control");
  expect(focusOf("select", "", false)).toBe("control");
  expect(focusOf("input", "text", false)).toBe("text");
  expect(focusOf("input", "search", false)).toBe("text");
  expect(focusOf("textarea", "", false)).toBe("text");
  expect(focusOf("div", "", true)).toBe("text");
  expect(focusOf("button", "", false)).toBe("page");
  expect(focusOf("body", "", false)).toBe("page");
  for (const [key, shift, action] of chords) {
    const alt = { ...shift, altKey: true };
    expect(focusedAction(key, alt, "page")).toBe(action);
    expect(focusedAction(key, alt, "control")).toBe(action);
    expect(focusedAction(key, alt, "text")).toBeNull();
  }
});
it("leaves every other key in a control or a text box to it", () => {
  for (const key of Object.keys(KEYS).filter((chord) => !chord.includes("+")))
    for (const focus of ["control", "text"] as const) {
      expect(focusedAction(key, {}, focus)).toBeNull();
      expect(focusedAction(key, {}, "page")).toBe(KEYS[key]);
    }
});

it("undoes with Ctrl+Z and redoes with Ctrl+Shift+Z or Ctrl+Y, but leaves typed text to the browser", () => {
  const ctrl = { ctrlKey: true };
  expect(historyKey("z", ctrl, "page")).toBe("undo");
  expect(historyKey("z", { metaKey: true }, "control")).toBe("undo");
  expect(historyKey("z", { ctrlKey: true, shiftKey: true }, "page")).toBe("redo");
  expect(historyKey("y", ctrl, "page")).toBe("redo");
  expect(historyKey("z", ctrl, "text")).toBeNull();
  expect(historyKey("z", {}, "page")).toBeNull();
  expect(historyKey("x", ctrl, "page")).toBeNull();
});
