/**
 * What makes the stills of one set differ. The image model has no seed and no
 * temperature to turn: a prompt with detail in it gives nearly the same
 * picture each time. So each still is told something else.
 */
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
  {
    camera: "through a window, a keyhole or a gap, spied on from outside",
    light: "a warm room in a cold blue evening",
  },
  {
    camera: "in a mirror, a puddle or a shop window, so that the reflection is the picture",
    light: "wet neon light",
  },
  {
    camera: "in silhouette against something huge and bright",
    light: "strong light from behind only",
  },
  {
    camera: "from inside an object that is part of it, looking out at their faces",
    light: "a hard edge of light around a dark frame",
  },
  {
    camera: "deep focus: one of them very near, the other tiny at the far end of a long space",
    light: "pools of light one behind the other",
  },
  {
    camera: "frozen in the air at the top of a jump, a fall or a throw, seen from below",
    light: "hard sun against a clear sky",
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
  "a kung-fu film of the 1970s: temple courtyard, crash zoom, dust, faded print",
  "a monster film: a wrecked city, searchlights, tiny people and something enormous",
  "a medical drama: operating theatre, green cloth, round lamps, masks",
  "a medieval village: mud, pigs, thatched roofs, smoke, a crowd with pitchforks",
  "a cyberpunk city: neon signs without words, rain, steam, crowded alley, magenta and cyan",
  "a sun-bleached road film: motel, desert highway, convertible, long afternoon shadows",
  "a circus: striped tent, sawdust, trapeze, spotlights, faded glamour",
  "a submarine film: red emergency light, pipes, sweat, too little room",
  "a wildlife safari: savannah, jeep, dust, golden grass, animals who do not care",
  "a wedding that goes wrong: marquee, giant cake, bad suits, horrified guests",
  "a pirate film: deck in a gale, ropes, lanterns, torn sails",
  "a corporate training video of the 1990s: meeting room, plants, bad ties, flat light",
  "a ski resort of the 1980s: neon ski suits, blinding snow, cable car",
  "a zombie film: empty supermarket, flickering light, trolleys, blood kept off screen",
  "a period war room: huge map table, uniforms without insignia, cigar smoke, green lamps",
  "a children's birthday party: balloons, paper hats, far too much sugar, a tired garden",
  "a prehistoric film: cave, fire, furs, painted walls, a volcano outside",
  "an opera: enormous stage, painted waves, wigs, footlights from below",
  "a night at a petrol station: one island of light in blackness, moths, silence",
  "a gym infomercial: spandex, sweat, primary colours, frantic enthusiasm",
  "an ancient Greek or Roman epic: marble, sandals, blinding sun, a thousand extras",
  "a laundrette, launderers and all: rows of machines, hard tube light, one bored attendant",
  "a moon landing: grey dust, black sky, one hard sun, clumsy suits",
  "a ghost story in a fishing village: fog, lighthouse, oilskins, wet stone",
  "a talent show: glitter, judges at a desk, smoke machine, confetti at the wrong moment",
  "a construction site at noon: steel beams high above a city, lunch boxes, no safety at all",
  "a royal portrait sitting: velvet, stiff poses, a bored dog, north light",
  "a village fair with giant vegetables: bunting, tweed, drizzle, fierce competition",
  "a rave in a warehouse: lasers, sweat, fog, one person who wants to go home",
  "a jungle expedition: vines, mud, pith helmets, mosquito nets, green gloom",
  "a luxury yacht: white leather, champagne, hard noon sun, awful people",
  "a school play: cardboard scenery, proud parents, costumes made at home",
  "a flooded living room: furniture afloat, everyone carrying on, light from the water",
  "a chess final: silent hall, clock, one hard lamp, unbearable tension",
  "a garage band's first video: fisheye, garage door, posters without words, sunburnt colours",
  "a snow globe or doll's house seen from inside: everything slightly the wrong size",
];

/** Who the people are that have no name, for the model has one favourite man for all of them. */
const CASTS: readonly string[] = [
  "a woman of about seventy with enormous dignity",
  "a teenage girl who is far too cool for this",
  "a very large man in very small clothes",
  "a tiny old man with magnificent eyebrows",
  "a middle-aged woman who runs this place",
  "a young man with a shaved head and a terrible moustache",
  "a pair of identical twins who disagree",
  "a tall woman with silver hair, dressed to kill",
  "a child who is the only competent one",
  "a sunburnt tourist couple",
  "a heavily tattooed grandmother",
  "a nervous man in a suit two sizes too big",
  "a whole family of three generations",
  "a woman with a huge head of dark curls in overalls",
  "a bald man in a dressing gown",
  "an athlete past the peak of a career",
];

/** What a robot or a machine without a name is, for the model has one favourite for that too. */
const MACHINES: readonly string[] = [
  "a rusty boiler on legs with one lamp for an eye",
  "a towering industrial arm that has learned manners",
  "a mirror-polished chrome figure from the 1930s",
  "a stack of old televisions with legs",
  "a tiny tin toy with a key in its back",
  "a soft inflatable one that leaks",
  "a black, faceless, elegant one from tomorrow",
  "a converted vending machine",
  "a yellow construction machine with tired headlights",
  "a wooden automaton with brass joints and painted cheeks",
  "a domestic appliance that has had enough",
  "a six-legged walking crate with a periscope",
];

/** The colours of the whole picture. */
const PALETTES: readonly string[] = [
  "acid yellow and black",
  "blood red and cream",
  "icy blue with one spot of orange",
  "emerald green and gold",
  "hot pink and turquoise",
  "all browns and mustard",
  "black, white and one single red thing",
  "lilac and lemon",
  "deep navy and candlelight",
  "bleached white with faint pastels",
  "rust, sand and a hard blue sky",
  "poison green and purple",
];

const MOMENTS: readonly string[] = [
  "just before it happens, when only one of them knows",
  "at its absolute peak, exaggerated far beyond what is likely",
  "a second too late: it goes wrong, things are in the air, the main subject has not noticed",
  "right after it: the wreckage, the silence, the look on their faces",
  "while everyone else treats it as completely normal",
  "as the bystanders see it, whose faces tell it",
  "as it is discovered by somebody who opens a door",
  "in the middle of a chase",
  "as a solemn ceremony, with the highest respect",
  "while they are all stuck there and have been for hours",
  "as a competition between them",
  "while one of them tries to hide it from the others",
  "as if it were the most romantic moment of their lives",
  "as an accident with far too many witnesses",
];

type Random = () => number;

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

/** What the model puts in when nobody says otherwise: seen in the owner's stills of 2026-12-24. */
const CLICHES =
  "Avoid your own first ideas, unless the primary request asks for them: no man with tousled hair " +
  "in a rust-coloured or rolled-up shirt, no ivory or white humanoid robot, no cheek resting in a " +
  "hand, no raised index finger, no workshop, study or teal wall, no window light from the side, " +
  "no two figures side by side at a table.";

const KEEP_LOOKS = "Named characters keep their own faces, bodies and materials.";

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
  const casts = draw(CASTS, (cast) => cast, count, earlier, random);
  const machines = draw(MACHINES, (machine) => machine, count, earlier, random);
  const palettes = draw(PALETTES, (palette) => palette, count, earlier, random);
  const moments = draw(MOMENTS, (moment) => moment, count, earlier, random);
  return worlds.map(
    (world, index) =>
      "Reinvent the scene. Keep only who is in it, what they do to each other, and the joke of the " +
      "primary request, with any place, text or thing it names. Everything else in it is one " +
      "possible version, and not this one: ignore its camera, framing, staging, light, colours and " +
      `mood, and invent other surroundings, extras, clothing and props. Make it a frame from ${world}. ` +
      `Show it ${moments[index]}. Camera: ${cameras[index]!.camera}. ` +
      `Colours of the whole picture: ${palettes[index]}. ` +
      "Where the primary request has a person without a name or a description, cast " +
      `${casts[index]}. Where it has a robot or a machine without one, make it ${machines[index]}. ` +
      `${CLICHES} Somebody who sees it beside the other versions must not think that they had the ` +
      `same prompt. ${KEEP_LOOKS}`,
  );
}
