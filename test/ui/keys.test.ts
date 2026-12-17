// The key map: what each key does, which keys repeat while held, and that the
// help dialog and the hints in the page name the same keys.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { KEYS, keyAction, repeatsWhileHeld } from "../../src/ui/keys.ts";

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
it("lists in the help dialog exactly the keys of the map, and Esc", () => {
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
  expect(listed.toSorted()).toEqual([...Object.keys(KEYS), "esc"].toSorted());
});

it("names both keys in the hint on each frame-step button", () => {
  expect(page).toContain('title="Previous frame (← or ,)"');
  expect(page).toContain('title="Next frame (→ or .)"');
});
