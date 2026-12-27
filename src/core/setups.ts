/**
 * What was said in a segment, as a model was asked to sum it up, as a
 * projection of the event log. A setup holds for as long as the words it was
 * made from: the segment's stretch and the cuts in it.
 */
import { replayEvents, type StoredEvent } from "./events.ts";
import { HOSTS } from "./types.ts";
import type { CutDecision, Decision, SegmentDecision } from "./types.ts";

export interface Setup {
  readonly topic: string;
  readonly bullets: readonly string[];
}

/**
 * The join a segment is part of, when it changes what is heard: the segment removes frames,
 * or a host's audio is set there. `cuts` are the show's. Those that end where the segment
 * stops are one join with it, and the first one's `in` is the join's; where the segment
 * removes nothing, the `out` of the cut that ends at it is the join's too (`segmentCuts`
 * in `derive`). With a video that audio is heard over the video, as far as the video is
 * long. Without one, what comes in early is heard before the segment.
 */
function joinOf(cuts: readonly CutDecision[], segment: SegmentDecision): (number | null)[][] {
  const { stop, at, slot } = segment;
  const own: Pick<CutDecision, "range" | "audio"> = {
    range: { start: stop, end: at },
    audio: segment.audio,
  };
  let [first, last] = [own, own];
  // Each turn takes one cut for good.
  for (let turn = 0; turn < cuts.length; turn += 1) {
    const cut = cuts.find(({ range }) => range.end === first.range.start);
    if (cut === undefined) break;
    if (first === own && stop === at) last = cut;
    first = cut;
  }
  const values = HOSTS.flatMap((host) => [first.audio[host].in, last.audio[host].out]);
  if (stop === at && values.every((value) => value === 0)) return [];
  return [[first.range.start, stop, at, slot.video?.frames ?? null, ...values]];
}

/**
 * The segment a slot's setup is about, and a key of all that decides what is
 * heard in it: from where the segment is to the next one. A closing's is that
 * of the last segment. Null without one. A segment that removes nothing, at a
 * join with every host's audio at 0, adds nothing to the key: the setups made
 * before a segment could remove anything still hold.
 */
export function setupContext(
  decisions: readonly Decision[],
  slot: Extract<Decision, { kind: "segment" | "closing" }>,
): { readonly segment: string; readonly key: string } | null {
  const segments = decisions
    .filter((decision) => decision.kind === "segment")
    .toSorted((a, b) => a.at - b.at);
  const segment = slot.kind === "closing" ? segments.at(-1) : slot;
  const show = decisions.find((decision) => decision.kind === "show");
  if (segment === undefined || show === undefined) return null;
  const next = segments.find(({ at }) => at > segment.at);
  const end = next?.at ?? show.range.end;
  const all = decisions.filter((decision) => decision.kind === "cut");
  const cuts = all
    .filter(({ range }) => range.end > segment.at && range.start < end)
    .toSorted((a, b) => a.range.start - b.range.start)
    .map(({ range, audio }) => [
      range.start,
      range.end,
      ...[audio.josh, audio.ian].flatMap((host) => [host.in, host.out]),
    ]);
  // One of the cold open can end where the show starts: it is no join with a segment there.
  const inShow = all.filter(
    ({ range }) => show.range.start <= range.start && range.end <= show.range.end,
  );
  const joins = [...joinOf(inShow, segment), ...(next === undefined ? [] : joinOf(inShow, next))];
  const key = [segment.id, segment.at, end, cuts, ...(joins.length === 0 ? [] : [joins])];
  return { segment: segment.id, key: JSON.stringify(key) };
}

/** The setups that were made, by the key of what each was made from. The last one for a key stands. */
export function projectSetups(events: readonly StoredEvent[]): Record<string, Setup> {
  const setups: Record<string, Setup> = {};
  replayEvents(events, ({ type, fields }) => {
    if (type !== "setup-made") return;
    const { key, topic, bullets } = fields;
    if (typeof key !== "string" || typeof topic !== "string" || !Array.isArray(bullets)) return;
    setups[key] = { topic, bullets: bullets.filter((line) => typeof line === "string") };
  });
  return setups;
}
