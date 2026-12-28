/** What the hosts are heard saying in the finished show, and when. */
import { assert } from "../core/assert.ts";
import { audibleRanges } from "../core/mute.ts";
import { lengthOf, overlaps, range, type Frame, type Range } from "../core/time.ts";
import type { Episode, HostId, Timeline, Turn } from "../core/types.ts";
import { turnsOf } from "../ingest/index.ts";

/** Audio of one host as it is heard: `source` of the source clock plays at `out`, frame for frame. */
interface Heard {
  readonly out: Range;
  readonly source: Range;
}

/**
 * What one host is heard saying in `span` of the output clock, in the order it is heard.
 * Sounds that follow each other on both clocks are one piece: a word that runs from one
 * into the next is heard whole.
 */
function heardBy(episode: Episode, timeline: Timeline, host: HostId, span: Range): Heard[] {
  const offsets = new Map(episode.parts.map((part) => [part.id, part.offset]));
  const sounds: Heard[] = [];
  for (const sound of timeline.sounds) {
    const { out, source } = sound;
    if (source.kind !== "host" || source.host !== host) continue;
    const offset = offsets.get(source.part);
    assert(offset !== undefined, `a sound of ${host} is from a part of the episode`);
    // Not where he is muted: what he says there is not in the show.
    for (const heard of audibleRanges(sound, span)) {
      const start = offset + source.start + (heard.start - out.start);
      sounds.push({ out: heard, source: range(start, start + lengthOf(heard)) });
    }
  }
  const pieces: Heard[] = [];
  for (const sound of sounds.sort((a, b) => a.out.start - b.out.start)) {
    const last = pieces.at(-1);
    if (last && last.out.end === sound.out.start && last.source.end === sound.source.start) {
      pieces[pieces.length - 1] = {
        out: range(last.out.start, sound.out.end),
        source: range(last.source.start, sound.source.end),
      };
    } else {
      pieces.push(sound);
    }
  }
  return pieces;
}

/** A turn on the source clock, and where on the output clock its first word is heard. */
export interface HeardTurn {
  readonly at: Frame;
  readonly turn: Turn;
}

/**
 * On-air turns in `span` of the output clock, in the order they are heard. On air is what
 * derive says each host is heard saying: where a cut has audio of its own, a host's words
 * that his audio leaves out are not on air, and words of the cut that his audio brings back
 * are. Words he is muted for are not. A cut starts a fresh turn even for the same host. A word is on air only when all of
 * it is heard, as the recognizer timed it: one timed past the end of its part is not,
 * however much of the part's last frames is heard.
 */
export function heardTurns(episode: Episode, timeline: Timeline, span: Range): HeardTurn[] {
  const heard = {
    josh: heardBy(episode, timeline, "josh", span),
    ian: heardBy(episode, timeline, "ian", span),
  };
  const kept: HeardTurn[] = [];
  // Held inside its part, a word timed past it would pass for one heard whole.
  for (const turn of turnsOf(episode, { pastPart: "left-out" })) {
    for (const piece of heard[turn.host]) {
      if (!overlaps(turn.range, piece.source)) continue;
      // A split word would disclose cut or neighbouring speech. Keep only complete words.
      const words = turn.words.filter(
        ({ range }) => piece.source.start <= range.start && range.end <= piece.source.end,
      );
      const first = words[0];
      if (!first) continue;
      const end = words.reduce((max, word) => Math.max(max, word.range.end), first.range.end);
      kept.push({
        at: piece.out.start + (first.range.start - piece.source.start),
        turn: { host: turn.host, words, range: range(first.range.start, end) },
      });
    }
  }
  // Trimming the floor holder can put an interjection first.
  return kept.sort((a, b) => a.at - b.at);
}
