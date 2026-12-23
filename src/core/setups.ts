/**
 * What was said in a segment, as a model was asked to sum it up, as a
 * projection of the event log. A setup holds for as long as the words it was
 * made from: the segment's stretch and the cuts in it.
 */
import { replayEvents, type StoredEvent } from "./events.ts";
import type { Decision } from "./types.ts";

export interface Setup {
  readonly topic: string;
  readonly bullets: readonly string[];
}

/**
 * The segment a slot's setup is about, and a key of all that decides what is
 * heard in it. A closing's is that of the last segment. Null without one.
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
  const end = segments.find(({ at }) => at > segment.at)?.at ?? show.range.end;
  const cuts = decisions
    .filter((decision) => decision.kind === "cut")
    .filter(({ range }) => range.end > segment.at && range.start < end)
    .toSorted((a, b) => a.range.start - b.range.start)
    .map(({ range, audio }) => [
      range.start,
      range.end,
      ...[audio.josh, audio.ian].flatMap((host) => [host.in, host.out]),
    ]);
  return { segment: segment.id, key: JSON.stringify([segment.id, segment.at, end, cuts]) };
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
