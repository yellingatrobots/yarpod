/**
 * The show's regularities, measured from finished episodes 26 to 28 and the
 * project template (docs/research/01, 04 and 13). They are the defaults a
 * decision can override, in frames at 24 per second.
 */
import type { Frame } from "./time.ts";

/** The opening's picture is cut here; the next shot starts on this frame. */
export const OPENING_PICTURE_FRAMES: Frame = 417;
/** Its sound runs on under that next shot. */
export const OPENING_SOUND_FRAMES: Frame = 529;

/**
 * The coding credits, measured from episode 9. The camera reaches the empty sign at the end
 * of the picture, and the name of the episode is on it from that frame until the fade to
 * black is over. The sound has died away by the last frame that is played of it.
 */
export const CODING_OPENING_PICTURE_FRAMES: Frame = 647;
export const CODING_OPENING_SOUND_FRAMES: Frame = 787;
export const SIGN_START: Frame = 466;
export const SIGN_END: Frame = 636;
export const SIGN_FADE_FRAMES: Frame = 24;
/** What is on the sign above the name, as in episodes 9 and 12. */
export const SIGN_LEAD = "Today’s Episode:";
/** Longer names are too small to read on the sign. */
export const EPISODE_TITLE_CHARS_MAX = 80;

/** The stock closing's sound; the closing picture is held or blacked to this length. */
export const CLOSING_FRAMES: Frame = 295;

/** Transition music: its first part from this frame of the file, then its ending, the sting. */
export const MUSIC_HEAD_START: Frame = 7;
export const MUSIC_HEAD_FRAMES_DEFAULT: Frame = 149;
export const MUSIC_HEAD_FRAMES_MIN: Frame = 96;
export const MUSIC_STING_START: Frame = 5322;
export const MUSIC_STING_FRAMES: Frame = 128;
/** After the voice-over stops, the head runs this much longer before the splice. */
export const MUSIC_SPLICE_AFTER_VOICE_FRAMES: Frame = 11;

/** A voice-over starts this far into its bumper. */
export const VOICE_OVER_OFFSET_FRAMES: Frame = 8;
/** The music sits this far under the voice-over. */
export const MUSIC_UNDER_VOICE_DB = -10;

/** Each single shot that hides a cut: 3.7 to 5.3 s measured, 4.2 s by default. */
export const COVER_LEG_FRAMES_DEFAULT: Frame = 100;
export const COVER_LEG_FRAMES_MIN: Frame = 48;

/** A screen share shorter than this does not change the picture. */
export const SHARE_FRAMES_MIN: Frame = 96;

/** Far enough out for the whole of any share to show, and far enough in to read one line of it. */
export const SHARE_ZOOM_MIN = 0.1;
export const SHARE_ZOOM_MAX = 8;

export const OUTPUT_WIDTH = 1280;
export const OUTPUT_HEIGHT = 720;

/** Stills asked for at once, each made by its own agent: three unless the owner says otherwise. */
export const STILLS_COUNT_DEFAULT = 3;
/** Each still is one Codex run; more than this at once is a mistake, not a wish. */
export const STILLS_COUNT_MAX = 6;

/** A preview chunk: two seconds. */
export const CHUNK_FRAMES: Frame = 48;

/** The image model takes at most this many pictures of characters for one still. */
export const STILL_REFERENCES_MAX = 5;
/** What a cover and a thumbnail say, unless the owner wants a picture without it. */
export const SHOW_TITLE = "Yelling at Robots";

/** The lengths a video is made in. */
export const VIDEO_SECONDS = [8, 10, 12] as const;
export type VideoSeconds = (typeof VIDEO_SECONDS)[number];
/** A length from untrusted JSON; undefined when it is none of them. */
export const videoSecondsOf = (value: unknown): VideoSeconds | undefined =>
  VIDEO_SECONDS.find((seconds) => seconds === value);
export const BUMPER_SECONDS_DEFAULT: VideoSeconds = 8;
/** The closing plays for 12.3 s with its fade to black: a video of 10 s is what the show uses. */
export const CLOSING_SECONDS_DEFAULT: VideoSeconds = 10;
