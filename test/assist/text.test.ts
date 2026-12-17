// Goal: text from a model is what it looks like. Nothing invisible survives
// `plainText`, since Learn's Accept installs model text into the proposer's
// instructions after the owner has read it on screen.
// Method: examples of invisible characters, and a property over generated
// text that the visible characters are untouched.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { plainText } from "../../src/assist/text.ts";

const TAGS = String.fromCodePoint(0xe0049, 0xe0067, 0xe006e, 0xe006f, 0xe0072, 0xe0065);
const INVISIBLE = ["\u200b", "\u200d", "\u2060", "\ufeff", "\u00ad", "\u180e", TAGS];

it("removes characters that take no space on screen", () => {
  for (const hidden of INVISIBLE) {
    expect(plainText(`Keep${hidden} the gag.`), JSON.stringify(hidden)).toBe("Keep the gag.");
  }
  expect(plainText(`Cut chatter.\n${TAGS}\nKeep gags.`)).toBe("Cut chatter.\n\nKeep gags.");
});

it("keeps what can be seen", () => {
  const seen = "Keep “Let’s start running” — café, naïve, 日本語, 🤖.\nSecond line.";
  expect(plainText(seen)).toBe(seen);
});

const SEEN = [
  "a",
  "b",
  "c",
  " ",
  "X",
  "Y",
  "Z",
  "0",
  "9",
  ".",
  ",",
  "!",
  "?",
  "’",
  "“",
  "”",
  "é",
  "ß",
  "日",
  "🤖",
  "\n",
];
const visible = fc
  .array(fc.constantFrom(...SEEN), { maxLength: 40 })
  .map((chars) => chars.join(""));

test.prop([visible, fc.constantFrom(...INVISIBLE), fc.nat({ max: 40 })])(
  "an invisible character anywhere in visible text is removed and nothing else is",
  (text, hidden, at) => {
    const cut = Math.min(at, text.length);
    // Not inside a surrogate pair: that would be another text.
    fc.pre(!/[\ud800-\udbff]$/.test(text.slice(0, cut)));
    expect(plainText(text.slice(0, cut) + hidden + text.slice(cut))).toBe(text);
  },
);
