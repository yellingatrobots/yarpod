/** What each still of a set is told, so that no two are alike: `src/core/variety.ts` has the lists. */
import {
  drawnFrom,
  entryOf,
  OFF,
  RANDOM,
  VARIETY_PARTS,
  type Variety,
  type VarietyPart,
} from "../core/variety.ts";
import type { StillKind } from "./stills.ts";

type Random = () => number;

/** `count` entries in chance order, those that `earlier` texts have in them only when no other is left. */
function draw(
  from: readonly string[],
  count: number,
  earlier: readonly string[],
  random: Random,
): string[] {
  const drawn: string[] = [];
  let left: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (left.length === 0) {
      left = from
        .map((entry) => ({
          entry,
          uses: earlier.filter((text) => text.includes(entry)).length,
          chance: random(),
        }))
        .toSorted((a, b) => a.uses - b.uses || a.chance - b.chance)
        .map(({ entry }) => entry);
    }
    drawn.push(left.shift()!);
  }
  return drawn;
}

const SAID: Readonly<Record<VarietyPart, (entry: string) => string>> = {
  film: (entry) =>
    `Make it a frame from ${entry}. Its surroundings, extras, clothing, props and light are of that film.`,
  moment: (entry) => `Show it ${entry}.`,
  camera: (entry) => `Camera: ${entry}.`,
  colours: (entry) => `Colours of the whole picture: ${entry}.`,
  people: (entry) =>
    `Where the primary request has a person without a name or a description, cast ${entry}.`,
  robots: (entry) => `Where it has a robot or a machine without one, make it ${entry}.`,
};

const REINVENT =
  "Reinvent the scene. Keep only who is in it, what they do to each other, and the joke of the " +
  "primary request, with any place, text or thing it names. Everything else in it is one possible " +
  "version, and not this one: invent the rest again.";
const REPLACE =
  "Keep the primary request as it is, but for what follows: that replaces whatever it says of the same.";
const KEEP_LOOKS = "Named characters keep their own faces, bodies and materials.";

export interface VarietyRequest {
  readonly kind: StillKind;
  readonly count: number;
  readonly variety: Variety;
  /** Whether the first of them is the prompt as it is written, whatever the variety. */
  readonly firstAsWritten?: boolean;
  /** What the stills made before for the same place were told: they are not told it again while there is other. */
  readonly earlier: readonly string[];
  readonly random?: Random;
}

/** What each still of a set is told, by its place; "" is the prompt as it is written. */
export function stillDirections(request: VarietyRequest): string[] {
  if (request.firstAsWritten === true && request.count > 0) {
    const others = { ...request, count: request.count - 1, firstAsWritten: false };
    return ["", ...stillDirections(others)];
  }
  const { kind, count, variety, earlier, random = Math.random } = request;
  const told = VARIETY_PARTS.flatMap((part) => {
    const chosen = variety[part];
    if (chosen === OFF) return [];
    const entry = chosen === RANDOM ? undefined : entryOf(part, chosen);
    const entries =
      entry === undefined
        ? draw(drawnFrom(part, kind === "cover"), count, earlier, random)
        : Array.from({ length: count }, () => entry);
    return [entries.map((one) => SAID[part](one))];
  });
  if (told.length === 0) return Array.from({ length: count }, () => "");
  const opening = variety.film === OFF ? REPLACE : REINVENT;
  return Array.from({ length: count }, (_, index) =>
    [opening, ...told.map((sentences) => sentences[index]!), KEEP_LOOKS].join(" "),
  );
}
