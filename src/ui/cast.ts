// Under a prompt for stills: the characters it names, whose pictures the image
// model will be given. Said while the prompt is written, so that a name that
// is not one is seen before anything is made.
import { calledName, charactersIn, type Character } from "../core/characters.ts";
import { STILL_REFERENCES_MAX } from "../core/rules.ts";
import { get } from "./api.ts";
import { errorText } from "./view.ts";

export interface Casts {
  plushies: readonly Character[];
  normal: readonly Character[];
}
type Cast = keyof Casts;

const listed = new Intl.ListFormat("en", { type: "conjunction" });
const names = (characters: readonly Character[]) =>
  listed.format(characters.map(({ name }) => calledName(name)));

/** What a prompt's line says. */
export function castLine(prompt: string, cast: Cast, casts: Casts): string {
  const found = charactersIn(prompt, casts[cast]);
  const have = new Set(found.map(({ name }) => calledName(name)));
  const lacking = charactersIn(prompt, casts[cast === "normal" ? "plushies" : "normal"]).filter(
    ({ name }) => !have.has(calledName(name)),
  );
  const said: string[] = [];
  if (found.length > STILL_REFERENCES_MAX)
    said.push(`${names(found)}: name at most ${STILL_REFERENCES_MAX} characters.`);
  else if (found.length > 0) said.push(`Uses the pictures of ${names(found)}.`);
  if (lacking.length > 0) {
    const kind = cast === "plushies" ? "plushie" : "picture";
    said.push(`There is no ${kind} of ${names(lacking)}: drawn from your words.`);
  }
  if (said.length > 0) return said.join(" ");
  if (casts[cast].length === 0) return "";
  return `Name a character to use his picture: ${names(charactersOnce(casts[cast]))}.`;
}

/** Each character once: one with a picture of his head and one of his whole figure is one. */
function charactersOnce(characters: readonly Character[]): Character[] {
  return [...new Map(characters.map((each) => [calledName(each.name), each])).values()];
}

/** The box of a prompt for stills, and its line. */
export const castMark = (cast: Cast) => `data-cast="${cast}"`;
export const CAST_LINE = `<p class="cast" aria-live="polite"></p>`;

export function castLines(notify: (message: string) => void) {
  let casts: Casts | undefined;
  function draw() {
    if (!casts) return;
    for (const box of document.querySelectorAll<HTMLTextAreaElement>("textarea[data-cast]")) {
      const line = box.nextElementSibling;
      const cast = box.dataset.cast === "plushies" ? "plushies" : "normal";
      if (line?.matches(".cast")) line.textContent = castLine(box.value, cast, casts);
    }
  }
  document.addEventListener("input", (event) => {
    if (event.target instanceof Element && event.target.matches("textarea[data-cast]")) draw();
  });
  get<Casts>("/api/characters").then(
    (read) => {
      casts = read;
      draw();
    },
    (error: unknown) => notify(`The characters' pictures: ${errorText(error)}`),
  );
  return { draw };
}
