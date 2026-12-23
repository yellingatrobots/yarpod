/**
 * What makes the stills of one set differ. The image model has no seed and no
 * temperature to turn: a prompt with detail in it gives nearly the same
 * picture each time. So each still is told something else.
 */
import { assert } from "../core/assert.ts";
import type { StillsVariety } from "../core/rules.ts";
import type { StillKind } from "./stills.ts";

/** Where the camera is. For `medium` with the light that goes with it. */
const SHOTS: readonly { readonly camera: string; readonly light: string }[] = [
  {
    camera:
      "from the floor: extreme low angle, wide lens, the main subject towering over the camera, " +
      "something near the lens huge in the foreground",
    light: "one hard coloured light in deep darkness",
  },
  {
    camera:
      "from far away: a very wide shot, the subjects small in an enormous place, the scale is the joke",
    light: "low hard sun and long shadows",
  },
  {
    camera:
      "caught in passing: mid-action and off-centre, tilted handheld camera, seen past a dark " +
      "blurred shape in the foreground",
    light: "harsh direct flash",
  },
  {
    camera:
      "from straight above: looking down from the ceiling or the sky, people and props make a " +
      "pattern on the ground",
    light: "flat, bright, even light and one dominant floor colour",
  },
  {
    camera:
      "close: the main subject's face and upper body fill the frame with the one funniest detail " +
      "beside it, everyone else only shapes out of focus behind",
    light: "warm lamps at night",
  },
  {
    camera:
      "perfectly symmetrical and flat, at eye level, everybody rigid and staring into the lens",
    light: "cold fluorescent light on pale pastel colours",
  },
  {
    camera: "from the side, in profile, everyone strung out over the whole width like a procession",
    light: "overcast daylight and mist",
  },
  {
    camera: "over the shoulder of somebody who watches it, whose reaction is half of the picture",
    light: "bright stage light and saturated colours",
  },
];

const COVER_SHOTS: typeof SHOTS = [
  {
    camera: "one character huge in front, the others small and far behind",
    light: "a plain bright orange background",
  },
  {
    camera: "everyone in mid-leap across a strong diagonal",
    light: "a plain bright yellow background and hard shadows",
  },
  {
    camera: "seen from below like a monument",
    light: "a dark night sky and one coloured rim light",
  },
  {
    camera: "the faces edge to edge, filling the square completely",
    light: "a deep red background",
  },
  {
    camera: "in strict symmetry, stern, looking into the lens",
    light: "a pale pastel background and flat light",
  },
  {
    camera: "seen from above in the middle of a mess they made",
    light: "a cool blue floor and one warm spotlight",
  },
];

/** The film it is from: where it is, when, what they wear and what the light and the colours are. */
export const WORLDS: readonly string[] = [
  "a paranoid thriller of the 1970s: concrete, telephoto lens, sodium light, heavy grain",
  "a glossy hip-hop video of the 1990s: fisheye lens, chrome, shiny suits, coloured strobes",
  "a nature documentary: real wilderness at dawn, long lens, everyone observed like animals",
  "a Technicolor musical of the 1950s: giant stage set, painted sky, candy colours",
  "a black-and-white film noir: wet streets, blinds, hats, one hard lamp",
  "footage of a security camera: high in a corner, wide, washed out, a dull shop or corridor",
  "a costume drama in a palace: candles, silk, gilded mirrors, light as in a Dutch painting",
  "an epic fantasy: storm, mountains, torches, cloaks and armour",
  "a cheap television commercial of the 1980s: beige kitchen or showroom, soft video, big smiles",
  "a storybook film: symmetrical miniature-like sets, pastel uniforms, tidy little props",
  "a press photo of a scandal: night, rain, crowd barriers, a wall of flashes",
  "a science-fiction film: spotless white spaceship, curved corridors, cold light, uniforms",
  "a spaghetti western: burnt desert, dust, ponchos, squinting, a huge empty sky",
  "a horror film: abandoned building, one flashlight, fog, something wrong in the background",
  "a fashion campaign: one seamless wall of colour, hard sun, impossible clothes, attitude",
  "a live sports broadcast: stadium floodlights, frozen peak action, a blurred roaring crowd",
  "an underwater film: shafts of light, floating hair and papers, bubbles, coral or a sunken room",
  "a disaster film: debris in the air, dust, golden light behind, everybody running",
  "a clumsy family holiday snapshot of 1978: faded colours, bad framing, a caravan or a beach",
  "a heist film: vault, blueprints, black turtlenecks, green and gold light, tense hands",
  "a prison or courtroom drama: institutional paint, bars or benches, one high window",
  "a cooking show or game show: glittering studio set, bright audience, enormous props",
  "a silent slapstick film in colour: ladders, planks, collapsing sets, everyone mid-fall",
  "an arctic expedition: ice, parkas, wind, a tiny tent, blue light and one red flare",
];

const MOMENTS: readonly string[] = [
  "just before it happens, when only one of them knows",
  "at its absolute peak, exaggerated far beyond what is likely",
  "a second too late: it goes wrong, things are in the air, the main subject has not noticed",
  "right after it: the wreckage, the silence, the look on their faces",
  "while everyone else treats it as completely normal",
  "as the bystanders see it, whose faces tell it",
];

type Random = () => number;

function pick<One>(from: readonly One[], random: Random): One {
  const one = from[Math.floor(random() * from.length)];
  assert(one !== undefined, "there is one to pick, and chance is from 0 up to 1");
  return one;
}

/** `count` of them in chance order, those that `earlier` texts have in them only when no other is left. */
function draw<One>(
  from: readonly One[],
  textOf: (one: One) => string,
  count: number,
  earlier: readonly string[],
  random: Random,
): One[] {
  const uses = (one: One) => earlier.filter((text) => text.includes(textOf(one))).length;
  const drawn: One[] = [];
  let left: One[] = [];
  for (let index = 0; index < count; index += 1) {
    if (left.length === 0) {
      left = from
        .map((one) => ({ one, uses: uses(one), chance: random() }))
        .toSorted((a, b) => a.uses - b.uses || a.chance - b.chance)
        .map(({ one }) => one);
    }
    drawn.push(left.shift()!);
  }
  return drawn;
}

const KEEP_LOOKS = "The characters keep their own faces, bodies and materials.";

export interface VarietyRequest {
  readonly kind: StillKind;
  readonly count: number;
  readonly variety: StillsVariety;
  /** What the stills made before for the same place were told: they are not told it again while there is other. */
  readonly earlier: readonly string[];
  readonly random?: Random;
}

/**
 * What each still of a set is told, by its place; "" is the prompt as it is
 * written. `low`: all of them are. `medium`: the first is, and each other one
 * has a camera and a light of its own. `high`: each is from another film.
 */
export function stillDirections(request: VarietyRequest): string[] {
  const { kind, count, variety, earlier, random = Math.random } = request;
  const shots = kind === "cover" ? COVER_SHOTS : SHOTS;
  const cameras = draw(shots, ({ camera }) => camera, count, earlier, random);
  if (variety === "low") return cameras.map(() => "");
  if (variety === "medium") {
    return cameras.map(({ camera, light }, index) =>
      index === 0
        ? ""
        : "Keep every person, costume, prop, action, joke and place of the primary request. Where " +
          "it says anything of camera, distance, angle, framing, staging, light or background " +
          `colour, ignore that and do this instead. Camera: ${camera}. Light: ${light}. ${KEEP_LOOKS}`,
    );
  }
  const worlds = draw(WORLDS, (world) => world, count, earlier, random);
  return worlds.map(
    (world, index) =>
      "Reinvent the scene. Keep only who is in it, what they do to each other, and the joke of the " +
      "primary request, with any place, text or thing it names. Everything else in it is one " +
      "possible version, and not this one: ignore its camera, framing, staging, light, colours and " +
      `mood, and invent other surroundings, extras, clothing and props. Make it a frame from ${world}. ` +
      `Show it ${pick(MOMENTS, random)}. Camera: ${cameras[index]!.camera}. Somebody who sees it ` +
      `beside the other versions must not think that they had the same prompt. ${KEEP_LOOKS}`,
  );
}
