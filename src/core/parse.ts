/**
 * The boundary of the core: untrusted JSON becomes an Episode or a set of
 * Decisions that `derive` can rely on, or an error that names what is wrong.
 */
import { ART_ID, defaultCutAudio, NOTES_ID } from "./defaults.ts";
import {
  CODING_OPENING_PICTURE_FRAMES,
  EPISODE_TITLE_CHARS_MAX,
  MUSIC_HEAD_FRAMES_MIN,
  MUSIC_HEAD_START,
  MUSIC_STING_FRAMES,
  MUSIC_STING_START,
  OPENING_PICTURE_FRAMES,
  SHARE_ZOOM_MAX,
  SHARE_ZOOM_MIN,
  VIDEO_SECONDS,
  videoSecondsOf,
} from "./rules.ts";
import { contains, FRAME_RATE, intersect, isFrame, lengthOf, overlaps } from "./time.ts";
import type { Frame, Range } from "./time.ts";
import { isPlainView } from "./share.ts";
import { HOSTS } from "./types.ts";
import type {
  Bleep,
  Chapter,
  Corner,
  Cover,
  CoverLeg,
  CutAudio,
  CutDecision,
  Decision,
  Episode,
  HostId,
  Layout,
  Media,
  OpeningDecision,
  Part,
  PictureDecision,
  ScreenShare,
  SegmentDecision,
  SharePreset,
  ShareView,
  ShowAssets,
  Slot,
  Take,
  VoiceOver,
  Word,
} from "./types.ts";
import { wholeVoiceOver } from "./voice.ts";

export class DecisionError extends Error {}

/** No length is longer than 24 hours, so sums of lengths stay far inside exact arithmetic. */
export const FRAMES_MAX: Frame = 24 * 60 * 60 * FRAME_RATE;
export const PARTS_MAX = 16;
export const DECISIONS_MAX = 2000;
const TOO_LONG = `is more than 24 hours of frames (${FRAMES_MAX})`;

/**
 * The music's ending is read to frame MUSIC_STING_START + MUSIC_STING_FRAMES. A sound's length
 * is rounded down to whole frames, so a file measured one frame short of that may hold part
 * of the last frame: the show's own music measures 5449. derive stops the ending where the
 * measured length does.
 */
const MUSIC_FRAMES_MIN: Frame = MUSIC_STING_START + MUSIC_STING_FRAMES - 1;

/** POSIX paths: the editor runs on Linux and macOS. */
function isAbsolute(path: string): boolean {
  return path.startsWith("/");
}

/** NUL, which no file name can hold, and the other control characters, which none should. */
const CONTROL_CHARACTER = /\p{Cc}/u;

/** Reports a problem and does not return. `where` names the value, as a path. */
type Fail = (where: string, problem: string) => never;

type Fields = Readonly<Record<string, unknown>>;

const CORNERS: readonly Corner[] = ["topLeft", "topRight", "bottomLeft", "bottomRight"];
const PRESETS: readonly SharePreset[] = ["overlay", "rail", "shelf", "loupe"];
const CREDITS = ["show", "coding"] as const;
const ORIGINS = ["proposer", "user"] as const;
const CERTAINTIES = ["certain", "judgment"] as const;

// Readers of single values

function fieldsOf(value: unknown, where: string, fail: Fail): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(where, "is not an object");
  }
  return value as Fields;
}

function listOf(value: unknown, where: string, fail: Fail): readonly unknown[] {
  if (!Array.isArray(value)) return fail(where, "is not a list");
  return value;
}

function textOf(value: unknown, where: string, fail: Fail): string {
  if (typeof value !== "string") return fail(where, "is not text");
  return value;
}

function flagOf(value: unknown, where: string, fail: Fail): boolean {
  if (typeof value !== "boolean") return fail(where, "is not true or false");
  return value;
}

function numberOf(value: unknown, where: string, fail: Fail): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fail(where, "is not a number");
  return value;
}

function frameOf(value: unknown, where: string, fail: Fail): Frame {
  if (!isFrame(value)) return fail(where, "is not a whole number of frames, zero or more");
  if (value > FRAMES_MAX) return fail(where, TOO_LONG);
  return value;
}

function wholeOf(value: unknown, where: string, fail: Fail): number {
  if (!isFrame(value)) return fail(where, "is not a whole number, zero or more");
  return value;
}

function absoluteOf(value: unknown, where: string, fail: Fail): string {
  const path = textOf(value, where, fail);
  // The path is not quoted: what is wrong with it would not show.
  const control = path.search(CONTROL_CHARACTER);
  if (control !== -1) return fail(where, `has a control character at ${control}`);
  if (!isAbsolute(path)) return fail(where, `"${path}" is not an absolute path`);
  return path;
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  where: string,
  fail: Fail,
): T {
  const found = options.find((option) => option === value);
  if (found === undefined) return fail(where, `is not one of ${options.join(", ")}`);
  return found;
}

function rangeOf(value: unknown, where: string, fail: Fail): Range {
  const fields = fieldsOf(value, where, fail);
  const start = frameOf(fields["start"], `${where}.start`, fail);
  const end = frameOf(fields["end"], `${where}.end`, fail);
  if (end < start) return fail(where, "ends before it starts");
  return { start, end };
}

function mediaOf(value: unknown, where: string, fail: Fail): Media {
  const fields = fieldsOf(value, where, fail);
  return {
    path: absoluteOf(fields["path"], `${where}.path`, fail),
    frames: frameOf(fields["frames"], `${where}.frames`, fail),
    width: wholeOf(fields["width"], `${where}.width`, fail),
    height: wholeOf(fields["height"], `${where}.height`, fail),
    hasVideo: flagOf(fields["hasVideo"], `${where}.hasVideo`, fail),
    hasAudio: flagOf(fields["hasAudio"], `${where}.hasAudio`, fail),
  };
}

// Episode

function spokenOf(
  value: unknown,
  where: string,
  fail: Fail,
): { readonly start: number; readonly end: number; readonly fields: Fields } {
  const fields = fieldsOf(value, where, fail);
  const start = numberOf(fields["start"], `${where}.start`, fail);
  const end = numberOf(fields["end"], `${where}.end`, fail);
  if (start < 0) return fail(`${where}.start`, "is before the start of its part");
  if (end < start) return fail(where, "ends before it starts");
  return { start, end, fields };
}

function wordOf(value: unknown, where: string, fail: Fail): Word {
  const { start, end, fields } = spokenOf(value, where, fail);
  return {
    text: textOf(fields["text"], `${where}.text`, fail),
    start,
    end,
    confidence: numberOf(fields["confidence"], `${where}.confidence`, fail),
  };
}

function bleepOf(value: unknown, where: string, fail: Fail): Bleep {
  const { start, end, fields } = spokenOf(value, where, fail);
  return { start, end, term: textOf(fields["term"], `${where}.term`, fail) };
}

function takeOf(value: unknown, host: HostId, where: string, fail: Fail): Take {
  const fields = fieldsOf(value, where, fail);
  if (fields["host"] !== host) return fail(`${where}.host`, `is not ${host}`);
  const media = mediaOf(fields["media"], `${where}.media`, fail);
  if (!media.hasVideo) return fail(`${where}.media`, "has no picture");
  if (!media.hasAudio) return fail(`${where}.media`, "has no sound");
  return {
    host,
    media,
    words: listOf(fields["words"], `${where}.words`, fail).map((word, index) =>
      wordOf(word, `${where}.words[${index}]`, fail),
    ),
    bleeps: listOf(fields["bleeps"], `${where}.bleeps`, fail).map((bleep, index) =>
      bleepOf(bleep, `${where}.bleeps[${index}]`, fail),
    ),
    away: awayOf(fields["away"], media.frames, `${where}.away`, fail),
  };
}

function awayOf(value: unknown, frames: Frame, where: string, fail: Fail): Range[] {
  let end = 0;
  return listOf(value, where, fail).map((item, index) => {
    const at = `${where}[${index}]`;
    const range = rangeOf(item, at, fail);
    if (range.start === range.end) return fail(at, "is empty");
    if (range.start < end) return fail(at, "starts before the one before it ends");
    if (range.end > frames) return fail(at, `ends past the take's ${frames} frames`);
    end = range.end;
    return range;
  });
}

function shareOf(value: unknown, where: string, fail: Fail): ScreenShare {
  const fields = fieldsOf(value, where, fail);
  const id = textOf(fields["id"], `${where}.id`, fail);
  if (id === "") return fail(`${where}.id`, "is empty");
  const media = mediaOf(fields["media"], `${where}.media`, fail);
  if (!media.hasVideo) return fail(`${where}.media`, "has no picture");
  const active = listOf(fields["active"], `${where}.active`, fail).map((item, index) => {
    const range = rangeOf(item, `${where}.active[${index}]`, fail);
    if (range.start === range.end) return fail(`${where}.active[${index}]`, "is empty");
    if (range.end > media.frames) {
      const problem = `ends at frame ${range.end}, past the share's ${media.frames} frames`;
      return fail(`${where}.active[${index}]`, problem);
    }
    return range;
  });
  return { id, media, active };
}

function partOf(value: unknown, offset: Frame, where: string, fail: Fail): Part {
  const fields = fieldsOf(value, where, fail);
  const id = textOf(fields["id"], `${where}.id`, fail);
  if (id === "") return fail(`${where}.id`, "is empty");
  if (fields["offset"] !== offset) {
    return fail(`${where}.offset`, `is not ${offset}, where the part before it ends`);
  }
  const frames = frameOf(fields["frames"], `${where}.frames`, fail);
  if (frames === 0) return fail(`${where}.frames`, "is zero");

  const takeFields = fieldsOf(fields["takes"], `${where}.takes`, fail);
  const takes = {
    josh: takeOf(takeFields["josh"], "josh", `${where}.takes.josh`, fail),
    ian: takeOf(takeFields["ian"], "ian", `${where}.takes.ian`, fail),
  };
  for (const range of takes.josh.away) {
    if (takes.ian.away.some((other) => intersect(range, other) !== null)) {
      return fail(`${where}.takes`, "has both hosts away at once");
    }
  }
  // A longer part would play past a take; a shorter one would drop recording unseen.
  const shortest = Math.min(takes.josh.media.frames, takes.ian.media.frames);
  if (frames !== shortest) {
    return fail(`${where}.frames`, `is not ${shortest}, the length of its shortest take`);
  }

  const shares = listOf(fields["shares"], `${where}.shares`, fail).map((share, index) =>
    shareOf(share, `${where}.shares[${index}]`, fail),
  );
  if (new Set(shares.map((share) => share.id)).size !== shares.length) {
    return fail(`${where}.shares`, "has two shares with one id");
  }
  return {
    id,
    offset,
    frames,
    takes,
    shares,
    claps: listOf(fields["claps"], `${where}.claps`, fail).map((clap, index) =>
      frameOf(clap, `${where}.claps[${index}]`, fail),
    ),
  };
}

function assetsOf(value: unknown, where: string, fail: Fail): ShowAssets {
  const fields = fieldsOf(value, where, fail);
  const opening = mediaOf(fields["opening"], `${where}.opening`, fail);
  const coding = choiceOf(fields["codingOpening"], (media) =>
    mediaOf(media, `${where}.codingOpening`, fail),
  );
  const closing = mediaOf(fields["closing"], `${where}.closing`, fail);
  const music = mediaOf(fields["transitionMusic"], `${where}.transitionMusic`, fail);
  for (const [name, media] of [
    ["opening", opening],
    ["codingOpening", coding],
    ["closing", closing],
  ] as const) {
    if (media === null) continue;
    if (!media.hasVideo) return fail(`${where}.${name}`, "has no picture");
    if (!media.hasAudio) return fail(`${where}.${name}`, "has no sound");
  }
  // Their sounds may be shorter than the rules play; derive stops them where they end.
  for (const [name, media, frames] of [
    ["opening", opening, OPENING_PICTURE_FRAMES],
    ["codingOpening", coding, CODING_OPENING_PICTURE_FRAMES],
  ] as const) {
    if (media === null || media.frames >= frames) continue;
    const problem = `has ${media.frames} frames, fewer than the ${frames} its picture plays`;
    return fail(`${where}.${name}`, problem);
  }
  if (closing.frames === 0) return fail(`${where}.closing`, "is empty");
  if (!music.hasAudio) return fail(`${where}.transitionMusic`, "has no sound");
  if (music.frames < MUSIC_FRAMES_MIN) {
    const problem = `has ${music.frames} frames, fewer than the ${MUSIC_FRAMES_MIN} its ending needs`;
    return fail(`${where}.transitionMusic`, problem);
  }
  return { opening, codingOpening: coding, closing, transitionMusic: music };
}

/** Untrusted JSON to an Episode, or an Error naming what is wrong. */
export function parseEpisode(value: unknown): Episode {
  const fail: Fail = (where, problem) => {
    throw new Error(`not an episode: ${where} ${problem}`);
  };
  const fields = fieldsOf(value, "episode", fail);
  const number = wholeOf(fields["number"], "episode.number", fail);
  const dir = absoluteOf(fields["dir"], "episode.dir", fail);

  const items = listOf(fields["parts"], "episode.parts", fail);
  if (items.length > PARTS_MAX) {
    return fail("episode.parts", `has ${items.length} parts, more than ${PARTS_MAX}`);
  }
  const parts: Part[] = [];
  let offset: Frame = 0;
  for (const [index, item] of items.entries()) {
    const part = partOf(item, offset, `episode.parts[${index}]`, fail);
    parts.push(part);
    offset += part.frames;
  }
  if (parts.length === 0) return fail("episode.parts", "is empty");
  if (new Set(parts.map((part) => part.id)).size !== parts.length) {
    return fail("episode.parts", "has two parts with one id");
  }
  if (fields["frames"] !== offset) {
    return fail("episode.frames", `is not ${offset}, the sum of the parts`);
  }
  if (offset > FRAMES_MAX) return fail("episode.frames", TOO_LONG);
  return {
    number,
    dir,
    frames: offset,
    parts,
    assets: assetsOf(fields["assets"], "episode.assets", fail),
  };
}

// Decisions

function within(value: unknown, min: number, max: number, where: string, fail: Fail): number {
  const number = numberOf(value, where, fail);
  if (number < min || number > max) return fail(where, `is not from ${min} to ${max}`);
  // JSON has no minus zero: what is read back must equal what was written.
  return number === 0 ? 0 : number;
}

/** A share's view; undefined, as when it is left out, for the one that changes nothing. */
function viewOf(value: unknown, where: string, fail: Fail): ShareView | undefined {
  if (value === undefined) return undefined;
  const fields = fieldsOf(value, where, fail);
  const view = {
    zoom: within(fields["zoom"], SHARE_ZOOM_MIN, SHARE_ZOOM_MAX, `${where}.zoom`, fail),
    x: within(fields["x"], 0, 1, `${where}.x`, fail),
    y: within(fields["y"], 0, 1, `${where}.y`, fail),
  };
  return isPlainView(view) ? undefined : view;
}

function layoutOf(value: unknown, where: string, fail: Fail): Layout {
  const fields = fieldsOf(value, where, fail);
  const kind = oneOf(fields["kind"], ["twoUp", "single", "share"] as const, `${where}.kind`, fail);
  if (kind === "twoUp") return { kind };
  if (kind === "single") return { kind, host: oneOf(fields["host"], HOSTS, `${where}.host`, fail) };
  const share = textOf(fields["share"], `${where}.share`, fail);
  const view = viewOf(fields["view"], `${where}.view`, fail);
  return {
    kind,
    share,
    preset: oneOf(fields["preset"], PRESETS, `${where}.preset`, fail),
    corner: oneOf(fields["corner"], CORNERS, `${where}.corner`, fail),
    ...(view === undefined ? {} : { view }),
  };
}

function coverLegOf(value: unknown, where: string, fail: Fail): CoverLeg {
  const fields = fieldsOf(value, where, fail);
  return {
    host: oneOf(fields["host"], HOSTS, `${where}.host`, fail),
    frames: frameOf(fields["frames"], `${where}.frames`, fail),
  };
}

function coverOf(value: unknown, where: string, fail: Fail): Cover | null {
  if (value === null) return null;
  const fields = fieldsOf(value, where, fail);
  const { offset } = fields;
  const frames = offset === undefined ? 0 : framesFromOf(offset, `${where}.offset`, fail);
  return {
    before: coverLegOf(fields["before"], `${where}.before`, fail),
    after: coverLegOf(fields["after"], `${where}.after`, fail),
    ...(frames === 0 ? {} : { offset: frames }),
  };
}

/** Frames from a cut's Stop or Start: earlier or later. */
function framesFromOf(value: unknown, where: string, fail: Fail): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return fail(where, "is not a whole number of frames");
  }
  if (Math.abs(value) > FRAMES_MAX) return fail(where, TOO_LONG);
  // JSON has no minus zero: what is read back must equal what was written.
  return value === 0 ? 0 : value;
}

/**
 * One host's audio where `frames` frames are removed, by a cut or by a segment (`by`): what
 * he runs on or comes in early with is what was removed. At a cut he is one track: his
 * audio does not start before it stops.
 */
function removedAudioOf(
  value: unknown,
  frames: Frame,
  by: "cut" | "segment",
  where: string,
  fail: Fail,
): CutAudio {
  const fields = fieldsOf(value, where, fail);
  const audio = {
    in: framesFromOf(fields["in"], `${where}.in`, fail),
    out: framesFromOf(fields["out"], `${where}.out`, fail),
  };
  if (by === "cut" && audio.in > audio.out) {
    return fail(`${where}.in`, `is ${audio.in}, later than its out of ${audio.out}`);
  }
  const removed = by === "cut" ? "of the cut" : "the segment removes";
  if (audio.in > frames) {
    return fail(`${where}.in`, `is ${audio.in}, past the ${frames} frames ${removed}`);
  }
  if (audio.out < -frames) {
    return fail(`${where}.out`, `is ${audio.out}, before the ${frames} frames ${removed}`);
  }
  return audio;
}

/**
 * One host's audio at a cut that is now `frames` frames long: what the parser would refuse
 * for the cut's length is pulled to the nearest value it accepts. It does the same for a
 * segment and the frames that removes. An `in` that was not
 * later than its `out` stays so.
 */
export function cutAudioInside(audio: CutAudio, frames: Frame): CutAudio {
  return { in: Math.min(audio.in, frames), out: Math.max(audio.out, -frames) };
}

/** A cut stored before its audio could be set has no `audio`: it is read as cut where the picture is. */
function cutAudiosOf(
  value: unknown,
  range: Range,
  where: string,
  fail: Fail,
): CutDecision["audio"] {
  if (value === undefined) return defaultCutAudio();
  const fields = fieldsOf(value, where, fail);
  const frames = lengthOf(range);
  return {
    josh: removedAudioOf(fields["josh"], frames, "cut", `${where}.josh`, fail),
    ian: removedAudioOf(fields["ian"], frames, "cut", `${where}.ian`, fail),
  };
}

/**
 * Each host's audio at a segment that removes `frames` frames. A segment stored before it
 * had any has no `audio`: it is read as 0. An `in` may be later than its `out` here: over a
 * video the two are heard at different frames. derive shortens them where no video plays.
 */
function segmentAudiosOf(
  value: unknown,
  frames: Frame,
  where: string,
  fail: Fail,
): SegmentDecision["audio"] {
  if (value === undefined) return defaultCutAudio();
  const fields = fieldsOf(value, where, fail);
  return {
    josh: removedAudioOf(fields["josh"], frames, "segment", `${where}.josh`, fail),
    ian: removedAudioOf(fields["ian"], frames, "segment", `${where}.ian`, fail),
  };
}

/** A segment. One stored before it could remove anything has no `stop`: it stops where it is. */
function segmentOf(
  fields: Fields,
  where: string,
  fail: Fail,
): Pick<SegmentDecision, "stop" | "at" | "title" | "slot" | "audio"> {
  const at = frameOf(fields["at"], `${where}.at`, fail);
  const stop = fields["stop"] === undefined ? at : frameOf(fields["stop"], `${where}.stop`, fail);
  if (stop > at) return fail(`${where}.stop`, `is ${stop}, after its at of ${at}`);
  return {
    stop,
    at,
    title: textOf(fields["title"], `${where}.title`, fail),
    slot: slotOf(fields["slot"], `${where}.slot`, fail),
    audio: segmentAudiosOf(fields["audio"], at - stop, `${where}.audio`, fail),
  };
}

/**
 * A voice-over stored before it had an In, an Out and an offset is a bare Media: it has a
 * `path` and no `recorded`. It is read as that recording, whole, at the measured offset.
 */
function voiceOverOf(value: unknown, where: string, fail: Fail): VoiceOver {
  const fields = fieldsOf(value, where, fail);
  if (!("recorded" in fields) && "path" in fields) {
    return wholeVoiceOver(mediaOf(value, where, fail));
  }
  return {
    recorded: mediaOf(fields["recorded"], `${where}.recorded`, fail),
    finalized:
      fields["finalized"] === null
        ? null
        : mediaOf(fields["finalized"], `${where}.finalized`, fail),
    range: rangeOf(fields["range"], `${where}.range`, fail),
    offset: frameOf(fields["offset"], `${where}.offset`, fail),
  };
}

function choiceOf<Choice>(value: unknown, read: (value: unknown) => Choice): Choice | null {
  return value === undefined || value === null ? null : read(value);
}

function slotOf(value: unknown, where: string, fail: Fail): Slot {
  const fields = fieldsOf(value, where, fail);
  return {
    video: fields["video"] === null ? null : mediaOf(fields["video"], `${where}.video`, fail),
    voiceOver:
      fields["voiceOver"] === null
        ? null
        : voiceOverOf(fields["voiceOver"], `${where}.voiceOver`, fail),
    musicHeadFrames: frameOf(fields["musicHeadFrames"], `${where}.musicHeadFrames`, fail),
    // Slots from before 2026-12-24 do not have the three choices.
    still: choiceOf(fields["still"], (value) => textOf(value, `${where}.still`, fail)),
    model: choiceOf(fields["model"], (value) => textOf(value, `${where}.model`, fail)),
    seconds: choiceOf(
      fields["seconds"],
      (value) =>
        videoSecondsOf(value) ?? fail(`${where}.seconds`, `is none of ${VIDEO_SECONDS.join(", ")}`),
    ),
    stillPrompt: textOf(fields["stillPrompt"], `${where}.stillPrompt`, fail),
    motionPrompt: textOf(fields["motionPrompt"], `${where}.motionPrompt`, fail),
  };
}

/** One line of text for the sign. */
function episodeTitleOf(value: unknown, where: string, fail: Fail): string {
  const title = textOf(value, where, fail).trim();
  if (CONTROL_CHARACTER.test(title)) return fail(where, "has a control character");
  if (title.length > EPISODE_TITLE_CHARS_MAX) {
    return fail(where, `is longer than ${EPISODE_TITLE_CHARS_MAX} characters`);
  }
  return title;
}

function pictureOf(
  fields: Fields,
  where: string,
  fail: Fail,
): Pick<PictureDecision, "range" | "layout" | "covers"> {
  const { covers = false } = fields;
  return {
    range: rangeOf(fields["range"], `${where}.range`, fail),
    layout: layoutOf(fields["layout"], `${where}.layout`, fail),
    ...(flagOf(covers, `${where}.covers`, fail) ? { covers: true } : {}),
  };
}

function chapterOf(value: unknown, where: string, fail: Fail): Chapter {
  const fields = fieldsOf(value, where, fail);
  const { at, segment } = fields;
  // Not held against the episode's length: one past the end is at the end of the show.
  if (!isFrame(at)) return fail(`${where}.at`, "is not a frame");
  return {
    title: textOf(fields["title"], `${where}.title`, fail),
    segment: segment === null ? null : textOf(segment, `${where}.segment`, fail),
    at,
  };
}

function decisionOf(value: unknown, where: string, fail: Fail): Decision {
  const fields = fieldsOf(value, where, fail);
  const base = {
    id: textOf(fields["id"], `${where}.id`, fail),
    origin: oneOf(fields["origin"], ORIGINS, `${where}.origin`, fail),
    reason: textOf(fields["reason"], `${where}.reason`, fail),
  };
  const kind = oneOf(
    fields["kind"],
    [
      "show",
      "coldOpen",
      "segment",
      "cut",
      "picture",
      "mute",
      "opening",
      "closing",
      "art",
      "notes",
    ] as const,
    `${where}.kind`,
    fail,
  );
  switch (kind) {
    case "show":
    case "coldOpen":
      return { ...base, kind, range: rangeOf(fields["range"], `${where}.range`, fail) };
    case "segment":
      return { ...base, kind, ...segmentOf(fields, where, fail) };
    case "cut": {
      const range = rangeOf(fields["range"], `${where}.range`, fail);
      return {
        ...base,
        kind,
        range,
        cover: coverOf(fields["cover"], `${where}.cover`, fail),
        certainty: oneOf(fields["certainty"], CERTAINTIES, `${where}.certainty`, fail),
        audio: cutAudiosOf(fields["audio"], range, `${where}.audio`, fail),
      };
    }
    case "picture":
      return { ...base, kind, ...pictureOf(fields, where, fail) };
    case "mute":
      return {
        ...base,
        kind,
        host: oneOf(fields["host"], HOSTS, `${where}.host`, fail),
        range: rangeOf(fields["range"], `${where}.range`, fail),
      };
    case "opening":
      return {
        ...base,
        kind,
        credits: oneOf(fields["credits"], CREDITS, `${where}.credits`, fail),
        title: episodeTitleOf(fields["title"], `${where}.title`, fail),
      };
    case "closing":
      return { ...base, kind, slot: slotOf(fields["slot"], `${where}.slot`, fail) };
    case "art":
      return {
        ...base,
        kind,
        coverPrompt: textOf(fields["coverPrompt"], `${where}.coverPrompt`, fail),
        thumbnailPrompt: textOf(fields["thumbnailPrompt"], `${where}.thumbnailPrompt`, fail),
      };
    case "notes":
      return {
        ...base,
        kind,
        summary: textOf(fields["summary"], `${where}.summary`, fail),
        chapters: listOf(fields["chapters"], `${where}.chapters`, fail).map((chapter, index) =>
          chapterOf(chapter, `${where}.chapters[${index}]`, fail),
        ),
        heard: fields["heard"] === null ? null : textOf(fields["heard"], `${where}.heard`, fail),
      };
  }
}

// What makes a set of decisions valid for an episode

/** Each problem names the field of the voice-over it is about. */
function voiceOverProblem(voiceOver: VoiceOver): string | null {
  const { recorded, finalized, range } = voiceOver;
  if (recorded.frames === 0) return "has a voice-over whose recorded has no frame";
  if (!recorded.hasAudio) return "has a voice-over whose recorded has no sound";
  if (finalized !== null) {
    if (!finalized.hasAudio) return "has a voice-over whose finalized has no sound";
    // podio changes the sound and never the length: another length is another recording.
    if (finalized.frames !== recorded.frames) {
      return `has a voice-over whose finalized has ${finalized.frames} frames, not the ${recorded.frames} of its recorded`;
    }
    // Finalized says podio bleeped it; the recording itself was never through that.
    if (finalized.path === recorded.path) {
      return "has a voice-over whose finalized is the same file as its recorded";
    }
  }
  if (range.start === range.end) return "has a voice-over whose range is empty";
  if (range.end > recorded.frames) {
    return `has a voice-over whose range ends at frame ${range.end}, past the ${recorded.frames} frames of its recorded`;
  }
  return null;
}

function slotProblem(slot: Slot, episode: Episode): string | null {
  const head = slot.musicHeadFrames;
  if (head < MUSIC_HEAD_FRAMES_MIN) {
    return `plays ${head} frames of the music's head, fewer than ${MUSIC_HEAD_FRAMES_MIN}`;
  }
  const music = episode.assets.transitionMusic;
  if (MUSIC_HEAD_START + head > music.frames) {
    return `plays the head to frame ${MUSIC_HEAD_START + head} of the music, which has ${music.frames}`;
  }
  if (slot.video !== null) {
    // A video of no frames would be a segment that stops the show for nothing.
    if (slot.video.frames === 0) return "has a video without a frame";
    if (!slot.video.hasVideo) return "has a video without a picture";
  }
  return slot.voiceOver === null ? null : voiceOverProblem(slot.voiceOver);
}

function rangeProblem(range: Range, episode: Episode): string | null {
  if (range.start === range.end) return "has an empty range";
  if (range.end > episode.frames) return "reaches past the end of the episode";
  return null;
}

function shareProblem(layout: Layout, range: Range, episode: Episode): string | null {
  if (layout.kind !== "share") return null;
  const part = episode.parts.find((candidate) => contains(rangeOfPart(candidate), range.start));
  if (part === undefined || range.end > part.offset + part.frames) {
    return "shows a share over more than one part";
  }
  const share = part.shares.find((candidate) => candidate.id === layout.share);
  if (share === undefined) {
    return `shows share "${layout.share}", which part "${part.id}" does not have`;
  }
  const end = range.end - part.offset;
  if (end > share.media.frames) {
    return `shows share "${share.id}" to frame ${end}, past its ${share.media.frames} frames`;
  }
  return null;
}

function rangeOfPart(part: Part): Range {
  return { start: part.offset, end: part.offset + part.frames };
}

function inside(inner: Range, outer: Range): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** The first pair of ranges that share a frame, by the ids of their decisions. */
function overlapOf(
  decisions: readonly { readonly id: string; readonly range: Range }[],
): [string, string] | null {
  const sorted = decisions.toSorted((a, b) => a.range.start - b.range.start);
  for (const [index, later] of sorted.entries()) {
    const earlier = sorted[index - 1];
    if (earlier !== undefined && overlaps(earlier.range, later.range)) {
      return [earlier.id, later.id];
    }
  }
  return null;
}

/**
 * The art decision alone has the id `art`, and the show notes alone `notes`. Ids are unique,
 * so there is at most one of each, and writing it can never replace a decision that places
 * something in the show.
 */
function keptIdProblem({ kind, id }: Decision): string | null {
  for (const [owner, kept, words] of [
    ["art", ART_ID, "the art decision"],
    ["notes", NOTES_ID, "the show notes"],
  ] as const) {
    if (kind === owner) return id === kept ? null : `must have the id "${kept}"`;
    if (id === kept) return `has the id kept for ${words}`;
  }
  return null;
}

function openingProblem({ credits }: OpeningDecision, episode: Episode): string | null {
  if (credits === "show" || episode.assets.codingOpening !== null) return null;
  return "asks for the coding credits, and the library has no hackers_opening_sequence.mp4";
}

function decisionProblem(decision: Decision, episode: Episode): string | null {
  const idProblem = keptIdProblem(decision);
  if (idProblem !== null) return idProblem;
  switch (decision.kind) {
    case "show":
    case "coldOpen":
      return rangeProblem(decision.range, episode);
    case "cut":
    case "mute":
      return rangeProblem(decision.range, episode);
    case "picture":
      return (
        rangeProblem(decision.range, episode) ??
        shareProblem(decision.layout, decision.range, episode)
      );
    case "opening":
      return openingProblem(decision, episode);
    case "segment":
    case "closing":
      return slotProblem(decision.slot, episode);
    case "art":
    case "notes":
      return null;
  }
}

/**
 * What is wrong with what a segment removes before it, or null: it is the show's, no cut
 * removes any of it, and no other segment is in it or where it starts.
 */
function removedProblem(
  segment: SegmentDecision,
  show: Range,
  cuts: readonly CutDecision[],
  segments: readonly SegmentDecision[],
): string | null {
  const { id, stop, at } = segment;
  const removed = { start: stop, end: at };
  if (stop < show.start) return `segment "${id}" stops at frame ${stop}, before the show starts`;
  const cut = cuts.find(({ range }) => overlaps(range, removed));
  if (cut !== undefined) return `segment "${id}" removes frames that cut "${cut.id}" removes`;
  const other = segments.find((each) => each.id !== id && contains(removed, each.at));
  if (other === undefined) return null;
  return `segment "${id}" removes the frame that segment "${other.id}" starts at`;
}

/** What is wrong with where the segments are and with what they remove, or null. */
function segmentsProblem(
  show: Range,
  cuts: readonly CutDecision[],
  segments: readonly SegmentDecision[],
): string | null {
  const ats = new Set<Frame>();
  for (const segment of segments) {
    if (!contains(show, segment.at)) return `segment "${segment.id}" is outside the show`;
    if (cuts.some((cut) => contains(cut.range, segment.at))) {
      return `segment "${segment.id}" is inside a cut`;
    }
    if (ats.has(segment.at)) return `two segments start at frame ${segment.at}`;
    ats.add(segment.at);
    const problem = removedProblem(segment, show, cuts, segments);
    if (problem !== null) return problem;
  }
  return null;
}

function countProblem(count: number): string | null {
  if (count <= DECISIONS_MAX) return null;
  return `there are ${count} decisions, more than ${DECISIONS_MAX}`;
}

/**
 * What is wrong with decisions of the right shape, for this episode, or null: the rules
 * that take the episode or more than one decision to check.
 */
function rulesProblem(episode: Episode, decisions: readonly Decision[]): string | null {
  const ids = new Set<string>();
  for (const decision of decisions) {
    if (decision.id === "") return `a ${decision.kind} decision has no id`;
    if (ids.has(decision.id)) return `two decisions have the id "${decision.id}"`;
    ids.add(decision.id);
    const problem = decisionProblem(decision, episode);
    if (problem !== null) return `${decision.kind} "${decision.id}" ${problem}`;
  }

  const shows = decisions.filter((decision) => decision.kind === "show");
  const coldOpens = decisions.filter((decision) => decision.kind === "coldOpen");
  const closings = decisions.filter((decision) => decision.kind === "closing");
  const openings = decisions.filter((decision) => decision.kind === "opening");
  const cuts = decisions.filter((decision) => decision.kind === "cut");
  const segments = decisions.filter((decision) => decision.kind === "segment");
  const pictures = decisions.filter((decision) => decision.kind === "picture");

  const show = shows[0];
  if (show === undefined) return "there is no show decision";
  if (shows.length > 1) return "there is more than one show decision";
  if (coldOpens.length > 1) return "there is more than one cold open";
  if (closings.length > 1) return "there is more than one closing";
  if (openings.length > 1) return "there is more than one opening";
  const coldOpen = coldOpens[0];
  if (coldOpen !== undefined && overlaps(show.range, coldOpen.range)) {
    return "the cold open overlaps the show";
  }

  for (const cut of cuts) {
    const inShow = inside(cut.range, show.range);
    const inColdOpen = coldOpen !== undefined && inside(cut.range, coldOpen.range);
    if (!inShow && !inColdOpen) {
      return `cut "${cut.id}" is not wholly inside the show or the cold open`;
    }
  }
  const cutPair = overlapOf(cuts);
  if (cutPair !== null) return `cuts "${cutPair[0]}" and "${cutPair[1]}" overlap`;
  const picturePair = overlapOf(pictures);
  if (picturePair !== null) {
    return `pictures "${picturePair[0]}" and "${picturePair[1]}" overlap`;
  }

  return segmentsProblem(show.range, cuts, segments);
}

/**
 * Untrusted JSON to decisions valid for this episode, or a DecisionError naming what is
 * wrong. Every rule about decisions is checked from here and nowhere else.
 */
export function parseDecisions(value: unknown, episode: Episode): Decision[] {
  const fail: Fail = (where, problem) => {
    throw new DecisionError(`${where} ${problem}`);
  };
  const items = listOf(value, "decisions", fail);
  const tooMany = countProblem(items.length);
  if (tooMany !== null) throw new DecisionError(tooMany);
  const decisions = items.map((item, index) => decisionOf(item, `decisions[${index}]`, fail));
  const problem = rulesProblem(episode, decisions);
  if (problem !== null) throw new DecisionError(problem);
  return decisions;
}
