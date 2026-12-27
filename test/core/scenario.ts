// Small episodes and valid decision sets for the property tests, and builders for the examples.
import { fc } from "@fast-check/vitest";
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { contains } from "../../src/core/time.ts";
import type { Frame, Range } from "../../src/core/time.ts";
import type {
  ArtDecision,
  ClosingDecision,
  ColdOpenDecision,
  Corner,
  Cover,
  CutAudio,
  CutDecision,
  Decision,
  Episode,
  HostId,
  Layout,
  Media,
  MuteDecision,
  OpeningDecision,
  Part,
  PictureDecision,
  SegmentDecision,
  SharePreset,
  ShareView,
  ShowDecision,
  Slot,
  VoiceOver,
  Word,
} from "../../src/core/types.ts";

export interface Scenario {
  readonly episode: Episode;
  readonly decisions: readonly Decision[];
}

export function media(path: string, frames: Frame, kind: "video" | "audio" = "video"): Media {
  const hasVideo = kind === "video";
  return {
    path,
    frames,
    width: hasVideo ? 1280 : 0,
    height: hasVideo ? 720 : 0,
    hasVideo,
    hasAudio: true,
  };
}

export interface PartSpec {
  readonly frames: Frame;
  /** One list of active ranges per share. */
  readonly shares?: readonly (readonly Range[])[];
  readonly words?: Readonly<Partial<Record<HostId, readonly Word[]>>>;
  /** One host's take runs on after the other's stopped; the part is as long as the shorter. */
  readonly longer?: { readonly host: HostId; readonly frames: Frame } | null;
}

export function episodeOf(specs: readonly PartSpec[]): Episode {
  const parts: Part[] = [];
  let offset = 0;
  for (const [index, spec] of specs.entries()) {
    const id = `pt${index + 1}`;
    const take = (host: HostId) => ({
      host,
      media: media(
        `/episode/${id}/${host}.mov`,
        spec.frames + (spec.longer?.host === host ? spec.longer.frames : 0),
      ),
      words: spec.words?.[host] ?? [],
      bleeps: [],
      away: [],
    });
    parts.push({
      id,
      offset,
      frames: spec.frames,
      takes: { josh: take("josh"), ian: take("ian") },
      shares: (spec.shares ?? []).map((active, shareIndex) => ({
        id: `screenshare${shareIndex + 1}`,
        // As long as the part, or as its last activity when that is later.
        media: media(
          `/episode/${id}/screenshare${shareIndex + 1}.mp4`,
          Math.max(spec.frames, ...active.map((range) => range.end)),
        ),
        active,
      })),
      claps: [],
    });
    offset += spec.frames;
  }
  return {
    number: 29,
    dir: "/episode",
    frames: offset,
    parts,
    assets: {
      opening: media("/library/opening_sequence.mp4", 529),
      codingOpening: media("/library/hackers_opening_sequence.mp4", 940),
      closing: media("/library/closing_credits.mp4", 295),
      transitionMusic: media("/library/music.aif", 5450, "audio"),
    },
  };
}

const base = { origin: "user", reason: "" } as const;

export const show = (start: Frame, end: Frame, id = "show"): ShowDecision => {
  return { ...base, id, kind: "show", range: { start, end } };
};
export const coldOpen = (start: Frame, end: Frame, id = "cold"): ColdOpenDecision => {
  return { ...base, id, kind: "coldOpen", range: { start, end } };
};
export const cut = (
  id: string,
  start: Frame,
  end: Frame,
  cover: Cover | null = null,
  audio: CutDecision["audio"] = defaultCutAudio(),
): CutDecision => {
  return { ...base, id, kind: "cut", range: { start, end }, cover, certainty: "certain", audio };
};
export const picture = (id: string, start: Frame, end: Frame, layout: Layout): PictureDecision => {
  return { ...base, id, kind: "picture", range: { start, end }, layout };
};
export const opening = (
  credits: "show" | "coding",
  title = "",
  id = "opening",
): OpeningDecision => {
  return { ...base, id, kind: "opening", credits, title };
};
/** How long the picture of the opening is that these decisions play, as measured. */
export const openingFrames = (decisions: readonly Decision[]): Frame =>
  decisions.some((made) => made.kind === "opening" && made.credits === "coding") ? 647 : 417;
export const mute = (id: string, host: HostId, start: Frame, end: Frame): MuteDecision => {
  return { id, kind: "mute", origin: "user", reason: "", host, range: { start, end } };
};
export const slot = (parts: Partial<Slot> = {}): Slot => {
  return {
    video: null,
    voiceOver: null,
    musicHeadFrames: 149,
    still: null,
    model: null,
    seconds: null,
    stillPrompt: "",
    motionPrompt: "",
    ...parts,
  };
};
/** A recording as a voice-over: whole, 8 frames into its slot, not finalized, unless `parts` say otherwise. */
export const voiceOver = (recorded: Media, parts: Partial<VoiceOver> = {}): VoiceOver => {
  return {
    recorded,
    finalized: null,
    range: { start: 0, end: recorded.frames },
    offset: 8,
    ...parts,
  };
};
export const segment = (id: string, at: Frame, parts: Partial<Slot> = {}): SegmentDecision => {
  const audio = defaultCutAudio();
  return { ...base, id, kind: "segment", stop: at, at, title: id, slot: slot(parts), audio };
};
export const closing = (parts: Partial<Slot> = {}, id = "closing"): ClosingDecision => {
  return { ...base, id, kind: "closing", slot: slot(parts) };
};
export const art = (coverPrompt = "", thumbnailPrompt = "", id = "art"): ArtDecision => {
  return { ...base, id, kind: "art", coverPrompt, thumbnailPrompt };
};
export const cover = (before: HostId, after: HostId, frames: Frame = 100): Cover => {
  return { before: { host: before, frames }, after: { host: after, frames } };
};

// Generators

const FRAMES_MAX = 6000;
const oneIn = (n: number) => fc.integer({ min: 1, max: n }).map((drawn) => drawn === 1);
const host = fc.constantFrom<HostId>("josh", "ian");

const aWord = fc
  .record({ start: fc.double({ min: 0, max: 250, noNaN: true }), text: fc.string() })
  .map(({ start, text }) => ({ text, start, end: start + 0.3, confidence: 0.9 }));

const anActive = fc
  .record({
    start: fc.integer({ min: 0, max: FRAMES_MAX }),
    frames: fc.integer({ min: 1, max: 400 }),
  })
  .map(({ start, frames }) => ({ start, end: start + frames }));

const aPartSpec: fc.Arbitrary<PartSpec> = fc.record({
  frames: fc.integer({ min: 600, max: FRAMES_MAX }),
  shares: fc.array(fc.array(anActive, { maxLength: 4 }), { maxLength: 2 }),
  words: fc.record({
    josh: fc.array(aWord, { maxLength: 12 }),
    ian: fc.array(aWord, { maxLength: 12 }),
  }),
  longer: fc.option(fc.record({ host, frames: fc.integer({ min: 1, max: 5 }) }), { nil: null }),
});

export const anEpisode = fc.array(aPartSpec, { minLength: 1, maxLength: 2 }).map(episodeOf);

/** `start` and `length` pick the In and the Out inside the recording, whatever its length. */
interface VoiceOverSeed {
  readonly frames: Frame;
  readonly start: number;
  readonly length: number;
  readonly offset: Frame;
  readonly finalized: boolean;
}

interface SlotSeed {
  readonly video: Frame | null;
  readonly voiceOver: VoiceOverSeed | null;
  readonly musicHeadFrames: Frame;
}

const aVoiceOver: fc.Arbitrary<VoiceOverSeed> = fc.record({
  frames: fc.integer({ min: 1, max: 500 }),
  // Often the whole recording, as it is before anyone trims it.
  start: fc.oneof(fc.constant(0), fc.nat()),
  length: fc.oneof(fc.constant(-1), fc.nat()),
  // The measured 8, near the start of the slot, or far enough to pass the end of the show.
  offset: fc.oneof(
    fc.constant(8),
    fc.integer({ min: 0, max: 48 }),
    fc.integer({ min: 0, max: 700 }),
  ),
  finalized: fc.boolean(),
});

const aSlot: fc.Arbitrary<SlotSeed> = fc.record({
  video: fc.option(fc.integer({ min: 1, max: 400 }), { nil: null }),
  voiceOver: fc.option(aVoiceOver, { nil: null }),
  musicHeadFrames: fc.integer({ min: 96, max: 220 }),
});

function voiceOverOf(seed: VoiceOverSeed, name: string): VoiceOver {
  const start = seed.start % seed.frames;
  const room = seed.frames - start;
  const length = seed.length === -1 ? room : 1 + (seed.length % room);
  return {
    recorded: media(`/episode/yarpod/${name}_prepped.wav`, seed.frames, "audio"),
    finalized: seed.finalized
      ? media(`/episode/yarpod/${name}_final.wav`, seed.frames, "audio")
      : null,
    range: { start, end: start + length },
    offset: seed.offset,
  };
}

function slotOf(seed: SlotSeed, name: string): Slot {
  return slot({
    video: seed.video === null ? null : media(`/episode/yarpod/${name}.mp4`, seed.video),
    voiceOver: seed.voiceOver === null ? null : voiceOverOf(seed.voiceOver, name),
    musicHeadFrames: seed.musicHeadFrames,
  });
}

const aLeg = fc.record({
  host,
  frames: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 })),
});
const aCover = fc.option(fc.record({ before: aLeg, after: aLeg }), { nil: null });

/** Further than any generated episode is long: the most parseDecisions allows, once fitted. */
const OFFSET_FAR = 20_000;
// A few frames, as an editor sets them; or as far as it goes, to be shortened.
const anOffset = fc.oneof(
  fc.integer({ min: -30, max: 30 }),
  fc.integer({ min: -400, max: 400 }),
  fc.constantFrom(-OFFSET_FAR, OFFSET_FAR),
);
const aHostAudio: fc.Arbitrary<CutAudio> = fc.oneof(
  fc.constant({ in: 0, out: 0 }),
  fc.record({ in: anOffset, out: anOffset }),
);
/** Offsets for both hosts, often 0, drawn without regard to the cut: `fitCutAudio` makes them valid. */
export const aCutAudio: fc.Arbitrary<CutDecision["audio"]> = fc.oneof(
  fc.constant({ josh: { in: 0, out: 0 }, ian: { in: 0, out: 0 } }),
  fc.record({ josh: aHostAudio, ian: aHostAudio }),
);

/** The nearest offsets parseDecisions accepts for a cut of `frames` frames. */
export function fitCutAudio(seed: CutAudio, frames: Frame): CutAudio {
  return {
    in: Math.min(seed.in, seed.out, frames),
    out: Math.max(seed.in, seed.out, -frames),
  };
}

interface LayoutSeed {
  readonly kind: "twoUp" | "single" | "share";
  readonly host: HostId;
  readonly share: number;
  readonly preset: SharePreset;
  readonly corner: Corner;
  readonly view: ShareView | null;
}

/** Any view the parser accepts, but for the plain one, which it leaves out. */
export const aView: fc.Arbitrary<ShareView> = fc
  .record({
    zoom: fc.double({ min: 0.1, max: 8, noNaN: true }),
    x: fc.double({ min: 0, max: 1, noNaN: true }),
    y: fc.double({ min: 0, max: 1, noNaN: true }),
  })
  // JSON has no minus zero.
  .map(({ zoom, x, y }) => ({ zoom, x: x + 0, y: y + 0 }))
  .filter(({ zoom, x, y }) => zoom !== 1 || x !== 0.5 || y !== 0.5);

const aLayoutSeed: fc.Arbitrary<LayoutSeed> = fc.record({
  kind: fc.constantFrom("twoUp", "single", "share"),
  host,
  share: fc.nat(),
  preset: fc.constantFrom("overlay", "rail", "shelf", "loupe"),
  corner: fc.constantFrom("topLeft", "topRight", "bottomLeft", "bottomRight"),
  view: fc.option(aView, { nil: null }),
});

function inside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** The gaps between consecutive points, in order. */
function gapsOf(points: readonly Frame[]): Range[] {
  const sorted = [...new Set(points)].toSorted((a, b) => a - b);
  return sorted.slice(1).map((end, index) => ({ start: sorted[index]!, end }));
}

function layoutOf(seed: LayoutSeed, range: Range, episode: Episode): Layout {
  const part = episode.parts.find((candidate) => contains(rangeOfPart(candidate), range.start));
  const shares = part?.shares ?? [];
  const share = shares[seed.share % Math.max(shares.length, 1)];
  if (seed.kind === "share" && part !== undefined && share !== undefined) {
    if (range.end <= part.offset + part.frames) {
      const { preset, corner, view } = seed;
      const placed = view === null ? {} : { view };
      return { kind: "share", share: share.id, preset, corner, ...placed };
    }
  }
  return seed.kind === "twoUp" ? { kind: "twoUp" } : { kind: "single", host: seed.host };
}
function rangeOfPart(part: Part): Range {
  return { start: part.offset, end: part.offset + part.frames };
}

/** Valid decision sets for an episode, built from unconstrained seeds. */
export function decisionsFor(episode: Episode): fc.Arbitrary<Decision[]> {
  const point = fc.integer({ min: 0, max: episode.frames });
  return fc
    .record({
      bounds: fc.uniqueArray(point, { minLength: 4, maxLength: 4 }),
      coldOpenAt: fc.constantFrom("none", "before", "touching", "after"),
      cutPoints: fc.array(point, { maxLength: 10 }),
      // Points a frame or three after another, so cuts are also short and close together.
      cutPointsNear: fc.array(
        fc.record({ pick: fc.nat(), frames: fc.integer({ min: 1, max: 3 }) }),
        { maxLength: 4 },
      ),
      cuts: fc.array(fc.record({ on: oneIn(3), cover: aCover, audio: aCutAudio }), {
        minLength: 20,
        maxLength: 20,
      }),
      segments: fc.array(fc.record({ onEdge: fc.boolean(), pick: fc.nat(), slot: aSlot }), {
        maxLength: 4,
      }),
      picturePoints: fc.array(point, { maxLength: 6 }),
      pictures: fc.array(fc.record({ on: oneIn(4), layout: aLayoutSeed }), {
        minLength: 12,
        maxLength: 12,
      }),
      closing: fc.option(aSlot, { nil: null }),
      opening: fc.constantFrom(null, opening("show", "Kept"), opening("coding", "It’s: a [name]")),
    })
    .map((seed) => {
      const [p0, p1, p2, p3] = seed.bounds.toSorted((a, b) => a - b) as [
        Frame,
        Frame,
        Frame,
        Frame,
      ];
      const decisions: Decision[] = [];
      let showRange: Range = { start: p0, end: p3 };
      let coldRange: Range | null = null;
      if (seed.coldOpenAt === "before") [coldRange, showRange] = [range(p0, p1), range(p2, p3)];
      if (seed.coldOpenAt === "touching") [coldRange, showRange] = [range(p0, p1), range(p1, p3)];
      if (seed.coldOpenAt === "after") [showRange, coldRange] = [range(p0, p1), range(p2, p3)];
      decisions.push(show(showRange.start, showRange.end));
      if (coldRange !== null) decisions.push(coldOpen(coldRange.start, coldRange.end));

      const containers = coldRange === null ? [showRange] : [showRange, coldRange];
      const edges = containers.flatMap((container) => [container.start, container.end]);
      const cuts: CutDecision[] = [];
      const near = seed.cutPointsNear.flatMap(({ pick, frames }) => {
        const from = seed.cutPoints[pick % Math.max(seed.cutPoints.length, 1)];
        return from === undefined ? [] : [Math.min(from + frames, episode.frames)];
      });
      for (const [index, gap] of gapsOf([...seed.cutPoints, ...near, ...edges]).entries()) {
        const flags = seed.cuts[index];
        if (flags === undefined || !flags.on) continue;
        if (!containers.some((container) => inside(gap, container))) continue;
        const frames = gap.end - gap.start;
        const audio = {
          josh: fitCutAudio(flags.audio.josh, frames),
          ian: fitCutAudio(flags.audio.ian, frames),
        };
        cuts.push(cut(`cut${index}`, gap.start, gap.end, flags.cover, audio));
      }
      decisions.push(...cuts);

      const joins = [showRange.start, ...cuts.map((made) => made.range.end)];
      const ats = new Set<Frame>();
      for (const [index, made] of seed.segments.entries()) {
        const at = made.onEdge
          ? joins[made.pick % joins.length]!
          : showRange.start + (made.pick % (showRange.end - showRange.start));
        if (!contains(showRange, at) || ats.has(at)) continue;
        if (cuts.some((other) => contains(other.range, at))) continue;
        ats.add(at);
        decisions.push({
          ...segment(`segment${index}`, at),
          slot: slotOf(made.slot, `segment${index}`),
        });
      }

      const partEdges = episode.parts.map((part) => part.offset);
      for (const [index, gap] of gapsOf([...seed.picturePoints, ...partEdges]).entries()) {
        const flags = seed.pictures[index];
        if (flags === undefined || !flags.on) continue;
        const layout = layoutOf(flags.layout, gap, episode);
        decisions.push(picture(`picture${index}`, gap.start, gap.end, layout));
      }
      if (seed.opening !== null) decisions.push(seed.opening);
      if (seed.closing !== null) {
        decisions.push({ ...closing(), slot: slotOf(seed.closing, "closing") });
      }
      return decisions;
    });
}

function range(start: Frame, end: Frame): Range {
  return { start, end };
}

export const aScenario: fc.Arbitrary<Scenario> = anEpisode.chain((episode) =>
  decisionsFor(episode).map((decisions) => ({ episode, decisions })),
);

/** A scenario and its decisions in another order. */
export const aShuffledScenario = aScenario.chain((scenario) =>
  fc
    .shuffledSubarray([...scenario.decisions], { minLength: scenario.decisions.length })
    .map((shuffled) => ({ ...scenario, shuffled })),
);

/** What a field of a decision may hold in a file someone else wrote. */
const aWrongValue = fc.constantFrom<unknown>(
  -1,
  0,
  1.5,
  2_073_601,
  Number.NaN,
  null,
  undefined,
  true,
  "",
  "relative",
  "/a\u0000b",
  "josh",
  [],
  {},
);

/** `value` with the field at the end of a path through it replaced; `picks` choose the path. */
function mutate(value: unknown, picks: readonly number[], wrong: unknown): unknown {
  const [pick, ...rest] = picks;
  if (pick === undefined || typeof value !== "object" || value === null) return wrong;
  const keys = Object.keys(value);
  const key = keys[pick % Math.max(keys.length, 1)];
  if (key === undefined) return wrong;
  const fields = value as Readonly<Record<string, unknown>>;
  return { ...fields, [key]: mutate(fields[key], rest, wrong) };
}

/** A scenario with one field of one decision replaced by something it may not hold. */
export const aMutatedScenario = aScenario.chain((scenario) =>
  fc
    .record({
      which: fc.nat(),
      picks: fc.array(fc.nat(), { minLength: 1, maxLength: 4 }),
      wrong: aWrongValue,
    })
    .map(({ which, picks, wrong }) => {
      const index = which % scenario.decisions.length;
      const mutated = scenario.decisions.map((decision, at) =>
        at === index ? mutate(decision, picks, wrong) : decision,
      ) as Decision[];
      return { ...scenario, mutated };
    }),
);
