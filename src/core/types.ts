/**
 * The contract between yarpod's parts. Ingest produces an Episode. A person
 * and the proposer produce Decisions. `derive` turns both into a Timeline.
 * The renderer plays a Timeline and nothing else.
 *
 * Positions in an Episode are on the SOURCE CLOCK: the parts of a recording
 * laid end to end, so one frame number names one moment of the recording.
 * Positions in a Timeline are on the OUTPUT CLOCK: the finished show.
 */
import type { VideoSeconds } from "./rules.ts";
import type { Frame, Range } from "./time.ts";

export type HostId = "josh" | "ian";
export const HOSTS: readonly HostId[] = ["josh", "ian"];

/** A media file as measured at ingest. */
export interface Media {
  /** Absolute. */
  readonly path: string;
  /** Length in frames: of the picture when there is one, else of the sound, rounded down. */
  readonly frames: Frame;
  /** 0 when there is no picture. */
  readonly width: number;
  readonly height: number;
  readonly hasVideo: boolean;
  readonly hasAudio: boolean;
}

/** One recognised word. Times are seconds from the start of its part. */
export interface Word {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly confidence: number;
}

/** A stretch podio replaced with a tone. Seconds from the start of its part. */
export interface Bleep {
  readonly start: number;
  readonly end: number;
  readonly term: string;
}

/** One host's picture and prepared sound for one part, in sync with each other. */
export interface Take {
  readonly host: HostId;
  readonly media: Media;
  readonly words: readonly Word[];
  readonly bleeps: readonly Bleep[];
  /**
   * Ranges, from the start of the part, in which the host was not recorded: a take joined
   * from two files has one between them. In order, and never both hosts at once.
   */
  readonly away: readonly Range[];
}

export interface ScreenShare {
  readonly id: string;
  readonly media: Media;
  /** Ranges, from the start of the part, in which the share shows something. */
  readonly active: readonly Range[];
}

/** One uninterrupted recording. A recording that was stopped and restarted has several. */
export interface Part {
  readonly id: string;
  /** Where this part starts on the source clock. */
  readonly offset: Frame;
  /** Usable length: that of its shortest take. */
  readonly frames: Frame;
  readonly takes: Readonly<Record<HostId, Take>>;
  readonly shares: readonly ScreenShare[];
  /** Frames, from the start of the part, at which a clapperboard closes. */
  readonly claps: readonly Frame[];
}

/** The show's standing material. */
export interface ShowAssets {
  /** Its picture plays for OPENING_PICTURE_FRAMES, its sound for OPENING_SOUND_FRAMES. */
  readonly opening: Media;
  /** The credits of a coding episode, which end on an empty sign; null when the library has none. */
  readonly codingOpening: Media | null;
  /** Picture and sound of the stock closing; a closing slot's video replaces the picture. */
  readonly closing: Media;
  /** The music under every transition. */
  readonly transitionMusic: Media;
}

export interface Episode {
  readonly number: number;
  /** The episode folder, absolute. */
  readonly dir: string;
  /** Length of the source clock: the sum of the parts. */
  readonly frames: Frame;
  readonly parts: readonly Part[];
  readonly assets: ShowAssets;
}

// Decisions

export type Corner = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";
export type SharePreset = "overlay" | "rail" | "shelf" | "loupe";

/**
 * How large a share is and where it lies in its area, which is the frame unless the preset
 * gives it less. `zoom` is times the size the preset gives it. `x` and `y` go from 0 to 1:
 * at 0 the left (top) edges of share and area meet, at 1 the right (bottom) ones, and at
 * 0.5 it is centred. So a share never leaves a gap that it is large enough to fill.
 */
export interface ShareView {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

/** What the picture shows while the hosts are on. */
export type Layout =
  | { readonly kind: "twoUp" }
  | { readonly kind: "single"; readonly host: HostId }
  | {
      readonly kind: "share";
      /** ScreenShare.id within the part the frames belong to. */
      readonly share: string;
      readonly preset: SharePreset;
      /** Where the hosts sit when the preset lays them over the share. */
      readonly corner: Corner;
      /** Left out while the share is as its preset has it: at zoom 1, centred. */
      readonly view?: ShareView;
    };

export type ShareLayout = Extract<Layout, { kind: "share" }>;

export interface CoverLeg {
  readonly host: HostId;
  readonly frames: Frame;
}

/** The single shots that hide a cut: one host before it, the other after. */
export interface Cover {
  readonly before: CoverLeg;
  readonly after: CoverLeg;
  /**
   * How many frames after the join the picture changes from the one host to
   * the other, or before it when negative; left out when it changes at the
   * join. The picture runs on into what the cut removed, and the sound does not.
   */
  readonly offset?: number;
}

/**
 * A voice-over recorded for a slot. The recording plays from its In to its
 * Out, at an offset into the slot. podio's work on it changes its sound and
 * never its length, so In, Out and the offset hold for both files.
 */
export interface VoiceOver {
  /** The recording as the microphone gave it. It plays until the voice-over is finalized. */
  readonly recorded: Media;
  /** The recording as podio finished it, bleeps and all. It then plays in place of `recorded`. */
  readonly finalized: Media | null;
  /** The part that plays, in frames from the start of the recording: its In and Out. */
  readonly range: Range;
  /** Where that part starts, in frames after the first frame of the slot. */
  readonly offset: Frame;
}

/** A place in the show for a generated video, with its voice-over and music. */
export interface Slot {
  /** Null while nothing has been chosen; the show then plays straight through. */
  readonly video: Media | null;
  /** Null while nothing has been recorded. */
  readonly voiceOver: VoiceOver | null;
  /** The still that was picked for motion and video; null while none was. */
  readonly still: string | null;
  /** The video model that was picked; null while the default stands. */
  readonly model: string | null;
  /** The length that was picked for the video; null while the default for the slot stands. */
  readonly seconds: VideoSeconds | null;
  /** How many frames of the first part play before the sting. */
  readonly musicHeadFrames: Frame;
  /** The prompts as last written, kept with the decision they belong to. */
  readonly stillPrompt: string;
  readonly motionPrompt: string;
}

interface DecisionBase {
  /** Stable for the life of the decision; unique in an episode. */
  readonly id: string;
  readonly origin: "proposer" | "user";
  /** One line: why. Empty when a person made it without saying. */
  readonly reason: string;
}

/** The part of the recording that is the show proper. Exactly one. */
export type ShowDecision = DecisionBase & { readonly kind: "show"; readonly range: Range };

/** A stretch played before the opening credits. At most one. */
export type ColdOpenDecision = DecisionBase & { readonly kind: "coldOpen"; readonly range: Range };

/**
 * A segment starts here. Its slot's video, when chosen, plays at this point.
 * A segment is also a cut of its own, without a cover: the show stops at its
 * Stop, the video plays, and the show starts again at `at`.
 */
export type SegmentDecision = DecisionBase & {
  readonly kind: "segment";
  /**
   * Its Stop: the show stops here before the segment. Never after `at`, and equal to it
   * while nothing is removed. The frames from here to `at` are removed, as a cut's are.
   */
  readonly stop: Frame;
  /** Where the segment is, and its Start: the show starts again here. */
  readonly at: Frame;
  readonly title: string;
  readonly slot: Slot;
  /**
   * Each host's audio at this segment, as at a cut: `in` from `stop`, `out` from `at`.
   * Both 0 for both hosts: the audio stops and starts where the picture does.
   */
  readonly audio: Readonly<Record<HostId, CutAudio>>;
};

/**
 * Where one host's audio is cut, in frames from the cut's own Stop and Start:
 * the start and the end of its range. Negative is earlier, positive is later,
 * 0 is the cut's own frame. On the screen `in` is his Stop and `out` his Start.
 * A segment has one too, from its own Stop and Start.
 */
export interface CutAudio {
  /** His audio from before the cut stops this many frames after the cut's Stop. */
  readonly in: number;
  /** His audio from after the cut starts this many frames after the cut's Start. */
  readonly out: number;
}

/** A stretch removed. `certain` cuts need no review; `judgment` cuts are shown for it. */
export type CutDecision = DecisionBase & {
  readonly kind: "cut";
  readonly range: Range;
  readonly cover: Cover | null;
  readonly certainty: "certain" | "judgment";
  /** Each host's audio at this cut. Both 0 for both hosts: the audio is cut where the picture is. */
  readonly audio: Readonly<Record<HostId, CutAudio>>;
};

/** For this stretch the picture is as stated, whatever the rules would choose. */
export type PictureDecision = DecisionBase & {
  readonly kind: "picture";
  readonly range: Range;
  readonly layout: Layout;
  /** The covers of the cuts in this stretch still show. Left out when they do not. */
  readonly covers?: true;
};

/**
 * One host's microphone is not heard in this stretch: a breath, a cough, a
 * knock. It moves nothing, and the picture and the other host are as they were.
 */
export type MuteDecision = DecisionBase & {
  readonly kind: "mute";
  readonly host: HostId;
  readonly range: Range;
};

/** The two openings: the show's own credits, and those of a coding episode. */
export type Credits = "show" | "coding";

/** Which opening credits play. At most one; without it the show's own play. */
export type OpeningDecision = DecisionBase & {
  readonly kind: "opening";
  readonly credits: Credits;
  /** The episode's name, which the coding credits have on their sign. Kept while the others play. */
  readonly title: string;
};

/** What plays after the show ends. At most one; without it the stock closing plays. */
export type ClosingDecision = DecisionBase & { readonly kind: "closing"; readonly slot: Slot };

/**
 * The prompts for the episode's cover and thumbnail, as last written. At
 * most one. It places nothing in the show.
 */
export type ArtDecision = DecisionBase & {
  readonly kind: "art";
  readonly coverPrompt: string;
  readonly thumbnailPrompt: string;
};

/** Where a subject starts. */
export interface Chapter {
  readonly title: string;
  /** The segment it starts with. While that is in the show, the chapter is where it is. */
  readonly segment: string | null;
  /** Where in the recording its first words are. */
  readonly at: Frame;
}

/**
 * The show notes: what the episode is about and its chapters. At most one.
 * It places nothing in the show.
 */
export type NotesDecision = DecisionBase & {
  readonly kind: "notes";
  readonly summary: string;
  readonly chapters: readonly Chapter[];
  /** Names the words that were heard when they were written; null when nobody knows. */
  readonly heard: string | null;
};

export type Decision =
  | ShowDecision
  | ColdOpenDecision
  | SegmentDecision
  | CutDecision
  | PictureDecision
  | MuteDecision
  | OpeningDecision
  | ClosingDecision
  | ArtDecision
  | NotesDecision;

// Timeline

/** Words on the sign at the end of the coding credits. */
export interface SignText {
  readonly text: string;
  /** When they show, in frames from the start of the clip. They fade out with its picture. */
  readonly range: Range;
}

export type ShotSource =
  /**
   * The hosts, from `start` frames into `part`, laid out as stated. `plays` is
   * the frame of the part that the show is at there, when the picture is from
   * another: beside a cut whose picture changes before or after its sound.
   */
  | {
      readonly kind: "hosts";
      readonly part: string;
      readonly start: Frame;
      readonly layout: Layout;
      readonly plays?: Frame;
    }
  /** A clip, from `start` frames into it, filling the frame. */
  | {
      readonly kind: "clip";
      readonly media: Media;
      readonly start: Frame;
      readonly sign?: SignText;
    }
  | { readonly kind: "black" };

export interface Shot {
  readonly out: Range;
  readonly source: ShotSource;
  /** The decision that made this shot what it is, when one did. */
  readonly decision: string | null;
}

export type SoundSource =
  | {
      readonly kind: "host";
      readonly part: string;
      readonly host: HostId;
      readonly start: Frame;
    }
  | { readonly kind: "file"; readonly media: Media; readonly start: Frame };

/** Under a bumper, `music` is the first part and `sting` is its ending. */
export type SoundRole = "host" | "opening" | "closing" | "music" | "sting" | "voiceOver";

export interface Sound {
  readonly out: Range;
  readonly source: SoundSource;
  readonly gainDb: number;
  /**
   * Of a host: the stretches of `out` in which he is muted, in order. Left out when there
   * are none. The sound stays one, so what looks for where it starts and stops finds that.
   */
  readonly silent?: readonly Range[];
  readonly role: SoundRole;
  /** The decision behind it, when there is one: a slot's music and voice-over, the closing's sound. */
  readonly decision: string | null;
}

/** Where a decision falls in the finished show. */
export interface Marker {
  readonly decision: string;
  readonly kind: Decision["kind"];
  readonly out: Frame;
}

export interface Timeline {
  readonly frames: Frame;
  /** Sorted, each starting where the last ended, covering [0, frames) exactly. */
  readonly shots: readonly Shot[];
  /** May overlap; overlapping sounds are summed. */
  readonly sounds: readonly Sound[];
  readonly markers: readonly Marker[];
}

// What the modules hand each other besides the three above

export interface TurnWord {
  readonly text: string;
  /** Source clock. */
  readonly range: Range;
}

/** Consecutive words of one host, until the other takes over. */
export interface Turn {
  readonly host: HostId;
  /** Source clock. */
  readonly range: Range;
  readonly words: readonly TurnWord[];
}

/** One loudness value from 0 to 1 per `framesPerPeak` frames of the source clock. */
export interface Peaks {
  readonly framesPerPeak: number;
  readonly hosts: Readonly<Record<HostId, readonly number[]>>;
}

/** A stretch of the timeline to render. Picture and sound are rendered apart. */
export interface ChunkRequest {
  /** Output clock. */
  readonly range: Range;
  readonly kind: "video" | "audio";
  readonly quality: "preview" | "final";
}
