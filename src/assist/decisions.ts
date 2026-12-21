import assert from "node:assert/strict";
import { defaultCutAudio } from "../core/defaults.ts";
import {
  COVER_LEG_FRAMES_DEFAULT,
  MUSIC_HEAD_FRAMES_DEFAULT,
  MUSIC_HEAD_FRAMES_MIN,
} from "../core/rules.ts";
import {
  contains,
  frameToSeconds,
  isFrame,
  lengthOf,
  overlaps,
  range,
  secondsToFrame,
  type Frame,
  type Range,
} from "../core/time.ts";
import type { Cover, CutDecision, Decision, Episode, SegmentDecision } from "../core/types.ts";
import { snap, type Conversation } from "./conversation.ts";
import { object, type Answer } from "./schema.ts";
import { line } from "./text.ts";

const seconds = { type: "number" } as const;
const evidence = {
  turns: { type: "array", items: { type: "integer" } },
  reason: { type: "string" },
} as const;
const interval = { start: seconds, end: seconds, ...evidence };
export const proposalSchema = object({
  coldOpen: { type: "array", items: object(interval) },
  show: object(interval),
  segments: {
    type: "array",
    items: object({ at: seconds, title: { type: "string" }, ...evidence }),
  },
  cuts: {
    type: "array",
    items: object({ ...interval, certainty: { type: "string", enum: ["certain", "judgment"] } }),
  },
});

type Draft = Answer<typeof proposalSchema>;

interface Repairs {
  dropped: string[];
  clamped: string[];
}

function supported(talk: Conversation, item: Pick<Draft["show"], "reason" | "turns">): boolean {
  return (
    line(item.reason) !== "" &&
    item.turns.length > 0 &&
    item.turns.every((id) => id >= 1 && id <= talk.turns.length)
  );
}

/**
 * A model may round a time just past an edge of the recording; that is
 * clamped. Farther off, the time is a wrong answer (frames given as seconds,
 * say) and its item is dropped.
 */
const OVERSHOOT_SECONDS_MAX = 5;

function isFarOutside(talk: Conversation, seconds: number): boolean {
  return (
    seconds < -OVERSHOOT_SECONDS_MAX ||
    seconds > frameToSeconds(talk.frames) + OVERSHOOT_SECONDS_MAX
  );
}

function boundary(
  key: string,
  { seconds, limit }: { seconds: number; limit: Frame },
  log: Repairs,
): Frame {
  if (seconds >= 0 && seconds <= frameToSeconds(limit)) return secondsToFrame(seconds);
  const frame = seconds < 0 ? 0 : limit;
  log.clamped.push(`${key}: ${seconds} s clamped to ${frameToSeconds(frame)} s`);
  return frame;
}

function intervalOf(
  talk: Conversation,
  item: Draft["show"],
  key: string,
  log: Repairs,
  keepUntil?: Frame,
): Range | null {
  if (!supported(talk, item) || item.start >= item.end) return null;
  if (isFarOutside(talk, item.start) || isFarOutside(talk, item.end)) return null;
  const limit = keepUntil ?? talk.frames;
  const first = boundary(`${key}.start`, { seconds: item.start, limit }, log);
  const last = boundary(`${key}.end`, { seconds: item.end, limit }, log);
  if (first >= last) return null;
  const start = snap(talk, first);
  const end =
    last === limit
      ? last
      : boundary(`${key}.end`, { seconds: frameToSeconds(snap(talk, last)), limit }, log);
  if (start < end) return range(start, end);
  // A cut snapped shut stays shut; never erase a playable show or cold open.
  return keepUntil === undefined ? null : range(first, last);
}

function defaultCover(talk: Conversation, cut: Range): Cover {
  const frames = COVER_LEG_FRAMES_DEFAULT;
  const counts = { josh: 0, ian: 0 };
  for (const turn of talk.turns) {
    if (turn.range.start >= cut.start) break;
    if (turn.range.end <= cut.start - frames) continue;
    for (const { range } of turn.words) {
      if (range.start >= cut.start - frames && range.start < cut.start) counts[turn.host]++;
    }
  }
  const ianFirst = counts.ian > counts.josh;
  return {
    before: { host: ianFirst ? "ian" : "josh", frames },
    after: { host: ianFirst ? "josh" : "ian", frames },
  };
}

function cutsOf(talk: Conversation, draft: Draft, spans: Range[], log: Repairs): CutDecision[] {
  const { dropped } = log;
  const cuts: CutDecision[] = [];
  const parents = spans.map((span) => ({ ...span, remaining: lengthOf(span) }));
  const candidates = draft.cuts.map((item, index) => ({ item, index }));
  candidates.sort(
    (a, b) => Number(a.item.certainty === "judgment") - Number(b.item.certainty === "judgment"),
  );
  for (const { item, index } of candidates) {
    const key = `cuts[${index}]`;
    const cut = intervalOf(talk, item, key, log);
    if (!cut) {
      dropped.push(`${key}: invalid range, reason or turn numbers`);
      continue;
    }
    const parent = parents.find((span) => span.start <= cut.start && cut.end <= span.end);
    if (!parent || parent.remaining <= lengthOf(cut)) {
      dropped.push(`${key}: outside or removes the whole show or cold open`);
    } else if (cuts.some((other) => overlaps(other.range, cut))) {
      dropped.push(`${key}: overlaps another cut`);
    } else {
      parent.remaining -= lengthOf(cut);
      cuts.push({
        kind: "cut",
        id: `cut-${cut.start}`,
        origin: "proposer",
        range: cut,
        cover: defaultCover(talk, cut),
        certainty: item.certainty,
        audio: defaultCutAudio(),
        reason: line(item.reason),
      });
    }
  }
  return cuts.sort((a, b) => a.range.start - b.range.start);
}

function segmentsOf(
  talk: Conversation,
  draft: Draft,
  show: Range,
  cuts: CutDecision[],
  log: Repairs,
): SegmentDecision[] {
  const { dropped } = log;
  const segments: SegmentDecision[] = [];
  for (const [index, item] of draft.segments.entries()) {
    const title = line(item.title);
    const key = `segments[${index}]`;
    if (!title || !supported(talk, item)) {
      dropped.push(`${key}: invalid title, reason or turn numbers`);
      continue;
    }
    if (isFarOutside(talk, item.at)) {
      dropped.push(`${key}: ${item.at} s is far outside the recording`);
      continue;
    }
    // A segment names a frame, not an exclusive end.
    const frame = boundary(`${key}.at`, { seconds: item.at, limit: talk.frames - 1 }, log);
    const at = frame === talk.frames - 1 ? frame : snap(talk, frame);
    if (!contains(show, at) || cuts.some((cut) => contains(cut.range, at))) {
      dropped.push(`${key}: outside show or inside a cut`);
    } else if (segments.some((segment) => segment.at === at)) {
      dropped.push(`${key}: duplicate segment`);
    } else {
      const slot = {
        video: null,
        voiceOver: null,
        musicHeadFrames: MUSIC_HEAD_FRAMES_DEFAULT,
        stillPrompt: "",
        motionPrompt: "",
      };
      segments.push({
        kind: "segment",
        id: `segment-${at}`,
        origin: "proposer",
        at,
        title,
        slot,
        reason: line(item.reason),
      });
    }
  }
  return segments.sort((a, b) => a.at - b.at);
}

/** Postconditions for the four kinds of decision a proposer can make. */
function checkProposal(episode: Episode, decisions: Decision[]) {
  const shows = decisions.filter((d) => d.kind === "show");
  const opens = decisions.filter((d) => d.kind === "coldOpen");
  const cuts = decisions.filter((d) => d.kind === "cut");
  const segments = decisions.filter((d) => d.kind === "segment");
  assert.equal(shows.length, 1);
  assert(opens.length <= 1);
  const show = shows[0]!.range;
  assert(opens.every((d) => d.range.end <= show.start));
  assert.equal(new Set(decisions.map((d) => d.id)).size, decisions.length);
  for (const d of decisions) {
    assert(d.id.length > 0);
    assert(d.reason.length > 0);
    if ("range" in d) {
      assert(lengthOf(d.range) > 0);
      assert(d.range.end <= episode.frames);
    }
  }
  for (const [i, cut] of cuts.entries()) {
    assert(
      [...opens, ...shows].some(
        (d) => d.range.start <= cut.range.start && cut.range.end <= d.range.end,
      ),
    );
    if (i > 0) assert(cuts[i - 1]!.range.end <= cut.range.start);
    assert(cut.cover);
    assert(isFrame(cut.cover.before.frames));
    assert(isFrame(cut.cover.after.frames));
  }
  assert.equal(new Set(segments.map((d) => d.at)).size, segments.length);
  for (const { at, slot } of segments) {
    assert(contains(show, at));
    assert(!cuts.some((d) => contains(d.range, at)));
    assert(slot.musicHeadFrames >= MUSIC_HEAD_FRAMES_MIN);
  }
}

/** Resolve conflicts after snapping: show, cold open, certain cuts, judgment cuts, segments. */
export function repair(episode: Episode, talk: Conversation, draft: Draft) {
  assert(episode.frames > 0);
  assert.equal(episode.frames, talk.frames);
  const log: Repairs = { dropped: [], clamped: [] };
  const { dropped } = log;
  const proposed = intervalOf(talk, draft.show, "show", log, talk.frames);
  if (!proposed) {
    dropped.push("show: invalid range, reason or turn numbers; kept the whole recording");
  }
  const show = proposed ?? range(0, episode.frames);
  const spans = [show];
  const decisions: Decision[] = [];
  for (const [index, item] of draft.coldOpen.entries()) {
    const cold = intervalOf(talk, item, `coldOpen[${index}]`, log, show.start);
    if (!cold || spans.length > 1) {
      dropped.push(`coldOpen[${index}]: invalid, duplicate or not before show`);
      continue;
    }
    spans.push(cold);
    decisions.push({
      kind: "coldOpen",
      id: "cold-open",
      origin: "proposer",
      range: cold,
      reason: line(item.reason),
    });
  }
  const reason = proposed
    ? line(draft.show.reason)
    : "No usable show boundaries; keep the recording for review.";
  decisions.push({ kind: "show", id: "show", origin: "proposer", range: show, reason });
  const cuts = cutsOf(talk, draft, spans, log);
  const segments = segmentsOf(talk, draft, show, cuts, log);
  decisions.push(...segments, ...cuts);
  checkProposal(episode, decisions);
  return { decisions, ...log };
}
