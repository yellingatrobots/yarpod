import {
  FRAME_RATE,
  frameToSeconds,
  lengthOf,
  range,
  secondsToFrame,
  type Frame,
  type Range,
} from "../core/time.ts";
import {
  HOSTS,
  type Episode,
  type HostId,
  type Part,
  type Turn,
  type TurnWord,
} from "../core/types.ts";

type Spoken = TurnWord & { host: HostId };

export interface Conversation {
  frames: Frame;
  turns: Turn[];
  claps: Frame[];
  silences: Range[];
  gaps: Range[];
  edges: Frame[];
}

function sourceWords({ offset, frames, takes }: Part): Spoken[] {
  const words: Spoken[] = [];
  for (const host of HOSTS) {
    for (const word of takes[host].words) {
      const start = secondsToFrame(word.start);
      if (start >= frames) continue;
      const end = Math.min(frames, Math.max(start + 1, secondsToFrame(word.end)));
      words.push({ host, text: word.text, range: range(offset + start, offset + end) });
    }
  }
  return words.sort((a, b) => a.range.start - b.range.start);
}

// Give long monologues intermediate timestamps and isolate short lines around the board.
function turnsOf(words: Spoken[], claps: Frame[]): Turn[] {
  const turns: Turn[] = [];
  // Cross-talk should read as overlapping phrases, not alternating single words.
  const speaking: Partial<Record<HostId, { host: HostId; range: Range; words: TurnWord[] }>> = {};
  for (const { host, text, range: span } of words) {
    let current = speaking[host];
    const nearClap = claps.some((at) => Math.abs(at - span.start) <= 15 * FRAME_RATE);
    if (
      !current ||
      span.start - current.range.end >= 0.75 * FRAME_RATE ||
      lengthOf(current.range) >= 15 * FRAME_RATE ||
      ((nearClap || lengthOf(current.range) >= 7 * FRAME_RATE) &&
        /[.!?]$/.test(current.words.at(-1)!.text))
    ) {
      current = { host, range: span, words: [] };
      speaking[host] = current;
      turns.push(current);
    }
    current.words.push({ text, range: span });
    current.range = range(current.range.start, Math.max(current.range.end, span.end));
  }
  return turns;
}

export function conversation(episode: Episode): Conversation {
  const claps = episode.parts.flatMap(({ offset, claps }) => claps.map((at) => offset + at));
  const parts = episode.parts.map(sourceWords);
  const turns = parts.flatMap((words) => turnsOf(words, claps));
  const gaps: Range[] = [];
  const edges: Frame[] = [];
  let through = 0;
  for (const {
    range: { start, end },
  } of parts.flat()) {
    if (through < start) gaps.push(range(through, start));
    through = Math.max(through, end);
    edges.push(start, end);
  }
  if (through < episode.frames) gaps.push(range(through, episode.frames));
  const silences = gaps.filter((gap) => lengthOf(gap) > 2 * FRAME_RATE);
  return { frames: episode.frames, turns, claps, silences, gaps, edges };
}

export function seconds(frame: Frame): number {
  return Number(frameToSeconds(frame).toFixed(2));
}

export function compact(turns: readonly Turn[]): string {
  return turns
    .map(({ host, range, words }, i) => {
      const text = words
        .map((word) => word.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      return `${i + 1} ${host === "josh" ? "J" : "I"} ${seconds(range.start)} ${text}`;
    })
    .join("\n");
}

/** A boundary may sit on either edge of a gap without splitting a word. */
export function snap({ frames, gaps, edges }: Conversation, at: Frame): Frame {
  if (at === 0 || at === frames) return at;
  let nearest: Frame | undefined;
  let distance = FRAME_RATE / 2;
  function consider(frame: Frame) {
    const delta = Math.abs(frame - at);
    if (delta <= distance) {
      nearest = frame;
      distance = delta;
    }
  }
  for (const { start, end } of gaps) {
    if (start > at + distance) break;
    if (start <= at && at <= end) return at;
    consider(at < start ? start : end);
  }
  if (nearest !== undefined) return nearest;
  for (const edge of edges) consider(edge);
  return nearest ?? at;
}
