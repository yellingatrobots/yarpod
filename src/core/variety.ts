/**
 * What can differ between the stills of one set, and the lists it is drawn
 * from. The image model has no seed and no temperature to turn, and fills
 * whatever a prompt leaves open in the same way each time: so each still is
 * told something else. Every entry is the owner's to pick, add to or drop.
 */
const FILMS: readonly string[] = [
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

const CAMERAS: readonly string[] = [
  "from the floor: extreme low angle, wide lens, the main subject towering over the camera, something near the lens huge in the foreground",
  "from far away: a very wide shot, the subjects small in an enormous place, the scale is the joke",
  "caught in passing: mid-action and off-centre, tilted handheld camera, seen past a dark blurred shape in the foreground",
  "from straight above: looking down from the ceiling or the sky, people and props make a pattern on the ground",
  "close: the main subject's face and upper body fill the frame with the one funniest detail beside it, everyone else only shapes out of focus behind",
  "perfectly symmetrical and flat, at eye level, everybody rigid and staring into the lens",
  "from the side, in profile, everyone strung out over the whole width like a procession",
  "over the shoulder of somebody who watches it, whose reaction is half of the picture",
  "through a window, a keyhole or a gap, spied on from outside",
  "in a mirror, a puddle or a shop window, so that the reflection is the picture",
  "in silhouette against something huge and bright",
  "from inside an object that is part of it, looking out at their faces",
  "deep focus: one of them very near, the other tiny at the far end of a long space",
  "frozen in the air at the top of a jump, a fall or a throw, seen from below",
];

/** For the plush cover, which is read at the size of a stamp. */
const COVER_CAMERAS: readonly string[] = [
  "one character huge in front, the others small and far behind",
  "everyone in mid-leap across a strong diagonal",
  "seen from below like a monument",
  "the faces edge to edge, filling the square completely",
  "in strict symmetry, stern, looking into the lens",
  "seen from above in the middle of a mess they made",
];

const COLOURS: readonly string[] = [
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

/** Who the people are that a prompt neither names nor describes. */
const PEOPLE: readonly string[] = [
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

/** What a robot or a machine is that a prompt neither names nor describes. */
const ROBOTS: readonly string[] = [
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

export const VARIETY = {
  film: { name: "Film", entries: FILMS },
  moment: { name: "Moment", entries: MOMENTS },
  camera: { name: "Camera", entries: [...CAMERAS, ...COVER_CAMERAS] },
  colours: { name: "Colours", entries: COLOURS },
  people: { name: "People", entries: PEOPLE },
  robots: { name: "Robots", entries: ROBOTS },
} as const satisfies Record<string, { name: string; entries: readonly string[] }>;
export type VarietyPart = keyof typeof VARIETY;
export const VARIETY_PARTS = Object.keys(VARIETY) as VarietyPart[];

/** The entries that chance picks from: the cover has cameras of its own. */
export function drawnFrom(part: VarietyPart, cover: boolean): readonly string[] {
  if (part !== "camera") return VARIETY[part].entries;
  return cover ? COVER_CAMERAS : CAMERAS;
}

/** What an entry is called: its first words, before it says more. */
export function entryName(entry: string): string {
  const [first] = entry.split(/[:,]/, 1);
  const plain = first!.replace(/^(an?|the) /, "");
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** For each part: off, as the prompt has it; random; or the name of one entry. */
export type Variety = Readonly<Record<VarietyPart, string>>;
export const OFF = "off";
export const RANDOM = "random";

const all = (value: string): Variety =>
  Object.fromEntries(VARIETY_PARTS.map((part) => [part, value])) as Variety;
export const VARIETY_OFF: Variety = all(OFF);
export const VARIETY_RANDOM: Variety = all(RANDOM);

/** The entry of a part that has a name; undefined when none has. */
export function entryOf(part: VarietyPart, name: string): string | undefined {
  return VARIETY[part].entries.find((entry) => entryName(entry) === name);
}

/**
 * A variety from untrusted JSON; undefined when it is none. The words are
 * what the setting was before it had parts (2026-12-24).
 */
export function varietyOf(value: unknown): Variety | undefined {
  if (value === "low") return VARIETY_OFF;
  if (value === "medium") return { ...VARIETY_OFF, camera: RANDOM };
  if (value === "high") return VARIETY_RANDOM;
  if (typeof value !== "object" || value === null) return undefined;
  const fields = value as Readonly<Record<string, unknown>>;
  const isOne = (part: VarietyPart) => {
    const chosen = fields[part];
    if (typeof chosen !== "string") return false;
    return chosen === OFF || chosen === RANDOM || entryOf(part, chosen) !== undefined;
  };
  if (!VARIETY_PARTS.every(isOne)) return undefined;
  return Object.fromEntries(VARIETY_PARTS.map((part) => [part, fields[part]])) as Variety;
}

/** What a still was told, by the names of the entries that are in its direction. */
export function varietyIn(direction: string): Partial<Record<VarietyPart, string>> {
  return Object.fromEntries(
    VARIETY_PARTS.flatMap((part) => {
      const entry = VARIETY[part].entries.find((one) => direction.includes(one));
      return entry === undefined ? [] : [[part, entryName(entry)]];
    }),
  );
}
