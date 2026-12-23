// Goal: the page says which characters' pictures a prompt will be drawn from.
import { expect, it } from "vitest";
import { castLine } from "../../src/ui/cast.ts";

const of = (...names: string[]) => names.map((name) => ({ name }));
const casts = {
  plushies: of("angel", "carl", "devil", "red", "zuck", "octocat"),
  normal: of("angel", "carl", "foz", "josh", "josh_full"),
};

it("names them, and those there is no picture of in this folder", () => {
  expect(castLine("The angel lifts carl.", "plushies", casts)).toBe(
    "Uses the pictures of Angel and Carl.",
  );
  expect(castLine("Josh and Carl", "plushies", casts)).toBe(
    "Uses the pictures of Carl. There is no plushie of Josh: drawn from your words.",
  );
  expect(castLine("Josh and Ian", "normal", casts)).toBe("Uses the pictures of Josh and Ian.");
});

it("says who there is when nobody is named, and when there are too many", () => {
  expect(castLine("A toaster.", "normal", casts)).toBe(
    "Name a character to use his picture: Angel, Carl, Ian, and Josh.",
  );
  expect(castLine("Angel Carl Devil Red Zuck Octocat", "plushies", casts)).toContain("at most 5");
  expect(castLine("A toaster.", "normal", { plushies: [], normal: [] })).toBe("");
});
