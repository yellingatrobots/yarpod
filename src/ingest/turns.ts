/**
 * The two transcripts as speaker turns. Pure.
 *
 * The words of both hosts are taken in the order they start. One host holds
 * the floor. When the other speaks, it is an interjection if it is a few words
 * at most and the holder talks on without a real pause; each such word becomes
 * a turn of its own and the holder's turn carries on around it. Otherwise the
 * holder has stopped: his turn ends and the other's begins. A turn never
 * crosses from one part into the next.
 *
 * A take can run on after its part ends, and its words with it. Such a word is
 * held inside the part, so that every word has a place; a caller that wants
 * only words placed where they were said asks for them to be left out.
 */
import { FRAME_RATE, type Range } from "../core/time.ts";
import {
  HOSTS,
  type Episode,
  type HostId,
  type Part,
  type Turn,
  type TurnWord,
} from "../core/types.ts";

/** More words than this before the holder speaks again is a turn, not an interjection. */
export const INTERJECTION_WORDS_MAX = 3;
/** The holder is still talking if his next word comes within this of his last. */
export const HOLDER_PAUSE_FRAMES_MAX = 2 * FRAME_RATE;

interface Spoken {
  readonly host: HostId;
  readonly word: TurnWord;
}

/**
 * What becomes of a word the recognizer timed past the end of its part: it starts in the
 * last frames of the part and ends after them, or all of it is after them. Held, it is
 * given the frames up to the part's end, or just the last one; it is then not where it
 * was said.
 */
type PastPart = "held" | "left-out";

/** One host's words of one part on the source clock, each at least a frame long, inside the part. */
function spokenOf(part: Part, host: HostId, pastPart: PastPart): Spoken[] {
  if (part.frames === 0) return [];
  const spoken: Spoken[] = [];
  let startMin = 0;
  for (const word of part.takes[host].words) {
    const said = Math.max(startMin, Math.round(word.start * FRAME_RATE));
    const saidEnd = Math.max(said + 1, Math.round(word.end * FRAME_RATE));
    if (saidEnd > part.frames && pastPart === "left-out") continue;
    const start = Math.min(part.frames - 1, said);
    const end = Math.min(part.frames, saidEnd);
    startMin = start;
    const range: Range = { start: part.offset + start, end: part.offset + end };
    spoken.push({ host, word: { text: word.text, range } });
  }
  return spoken;
}

function turnOf(host: HostId, words: readonly TurnWord[]): Turn {
  const end = words.reduce((max, word) => Math.max(max, word.range.end), 0);
  return { host, range: { start: words[0]!.range.start, end }, words };
}

function turnsOfPart(part: Part, pastPart: PastPart): Turn[] {
  const spoken = HOSTS.flatMap((host) => spokenOf(part, host, pastPart)).toSorted(
    (a, b) => a.word.range.start - b.word.range.start,
  );
  const turns: Turn[] = [];
  let holder: HostId | null = null;
  let held: TurnWord[] = [];
  /** Where the holder's turn goes in `turns`: before the interjections made during it. */
  let heldAt = 0;
  const closeHeld = (): void => {
    if (holder !== null && held.length > 0) turns.splice(heldAt, 0, turnOf(holder, held));
    held = [];
  };

  let index = 0;
  while (index < spoken.length) {
    const { host, word } = spoken[index]!;
    if (holder === null || host === holder) {
      if (holder === null) heldAt = turns.length;
      holder = host;
      held.push(word);
      index += 1;
      continue;
    }
    // The other host speaks: find where the holder speaks next.
    let resume = index;
    while (resume < spoken.length && spoken[resume]!.host !== holder) resume += 1;
    const holderLast = held[held.length - 1]!;
    const holderTalksOn =
      resume < spoken.length &&
      spoken[resume]!.word.range.start - holderLast.range.end <= HOLDER_PAUSE_FRAMES_MAX;
    if (holderTalksOn && resume - index <= INTERJECTION_WORDS_MAX) {
      for (; index < resume; index++) turns.push(turnOf(host, [spoken[index]!.word]));
      continue;
    }
    closeHeld();
    holder = host;
    heldAt = turns.length;
    held.push(word);
    index += 1;
  }
  closeHeld();
  return turns;
}

/**
 * The two transcripts as speaker turns on the source clock, in the order they start.
 * `pastPart` says what becomes of a word timed past the end of its part: held, unless
 * the caller asks for it to be left out.
 */
export function turnsOf(episode: Episode, options: { readonly pastPart?: PastPart } = {}): Turn[] {
  const pastPart = options.pastPart ?? "held";
  return episode.parts.flatMap((part) => turnsOfPart(part, pastPart));
}
