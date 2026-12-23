/**
 * Stored decisions that no longer fit the episode as it now measures: a take
 * was measured again a frame shorter, a file was replaced. A range that
 * reaches past the end of the episode is trimmed to it, and a decision left
 * with nothing is dropped. A cut that is trimmed has its audio pulled inside
 * its new length, or the trim itself would make it invalid. Only audio that
 * was valid for the cut as it was stored is pulled: audio that was wrong
 * already stays wrong. Nothing else is repaired: when that does not make
 * the decisions valid they are left as they are, for `createApp` to refuse.
 */
import { assert } from "../core/assert.ts";
import { cutAudioInside } from "../core/index.ts";
import type { Frame, Range } from "../core/time.ts";
import { HOSTS } from "../core/types.ts";
import type { Decision, Episode, HostId } from "../core/types.ts";
import type { Op } from "./api.ts";
import type { Store } from "./store.ts";

/** One value of a cut's audio that the shortened cut no longer had room for. */
export interface AudioPull {
  readonly host: HostId;
  readonly edge: "in" | "out";
  readonly from: number;
  readonly to: number;
}

/** One decision that reached past the end. `to` is null when nothing of it was left. */
export interface Trim {
  readonly id: string;
  readonly kind: string;
  readonly from: Range;
  readonly to: Range | null;
  /** What of a cut's audio was pulled inside `to`. Empty for what is not a cut. */
  readonly audio: readonly AudioPull[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The range of a stored decision that has an id and a range of whole numbers, else null. */
function rangeOf(item: unknown): { id: string; kind: string; range: Range } | null {
  if (!isRecord(item) || typeof item.id !== "string" || !isRecord(item.range)) return null;
  const { start, end } = item.range;
  if (typeof start !== "number" || !Number.isInteger(start)) return null;
  if (typeof end !== "number" || !Number.isInteger(end)) return null;
  const kind = typeof item.kind === "string" ? item.kind : "decision";
  return { id: item.id, kind, range: { start, end } };
}

/**
 * The `audio` of a stored cut shortened from `framesWas` frames to `frames`, and what was
 * pulled. Only a host's audio that is two whole numbers, and that core accepted for the cut
 * at `framesWas` frames, is pulled; anything else comes back as it was, for the parser to
 * read or refuse. What core refused for the longer cut it refuses for the shorter one.
 */
function audioInside(
  stored: unknown,
  framesWas: Frame,
  frames: Frame,
): { readonly audio: unknown; readonly pulls: AudioPull[] } {
  assert(frames < framesWas, `a cut of ${framesWas} frames is shortened, not to ${frames}`);
  if (!isRecord(stored)) return { audio: stored, pulls: [] };
  const audio: Record<string, unknown> = { ...stored };
  const pulls: AudioPull[] = [];
  for (const host of HOSTS) {
    const was = stored[host];
    if (!isRecord(was)) continue;
    const { in: stops, out: starts } = was;
    if (typeof stops !== "number" || !Number.isInteger(stops)) continue;
    if (typeof starts !== "number" || !Number.isInteger(starts)) continue;
    // Wrong before the cut was shortened: stops after it starts, or lies outside the cut.
    if (stops > starts) continue;
    const before = cutAudioInside({ in: stops, out: starts }, framesWas);
    if (before.in !== stops || before.out !== starts) continue;
    const now = cutAudioInside({ in: stops, out: starts }, frames);
    if (now.in !== stops) pulls.push({ host, edge: "in", from: stops, to: now.in });
    if (now.out !== starts) pulls.push({ host, edge: "out", from: starts, to: now.out });
    if (now.in !== stops || now.out !== starts) audio[host] = { ...was, ...now };
  }
  return { audio: pulls.length === 0 ? stored : audio, pulls };
}

/**
 * Stored decisions, untrusted, with every range that ends after `frames`
 * trimmed to it, and the audio of a cut so trimmed pulled inside it when it
 * was valid before. What is not a list, and an entry that is not a decision
 * with a range, come back as they were: refusing them is the parser's job.
 */
export function trimToEpisode(
  saved: unknown,
  frames: Frame,
): { readonly decisions: unknown; readonly trims: Trim[] } {
  if (!Array.isArray(saved)) return { decisions: saved, trims: [] };
  const decisions: unknown[] = [];
  const trims: Trim[] = [];
  for (const item of saved as unknown[]) {
    const found = rangeOf(item);
    if (found === null || found.range.end <= frames) {
      decisions.push(item);
      continue;
    }
    const { id, kind, range: from } = found;
    if (from.start >= frames) {
      trims.push({ id, kind, from, to: null, audio: [] });
      continue;
    }
    const to = { start: from.start, end: frames };
    const fields = item as Record<string, unknown>;
    if (kind !== "cut" || !("audio" in fields)) {
      trims.push({ id, kind, from, to, audio: [] });
      decisions.push({ ...fields, range: to });
      continue;
    }
    const { audio, pulls } = audioInside(
      fields["audio"],
      from.end - from.start,
      frames - from.start,
    );
    trims.push({ id, kind, from, to, audio: pulls });
    decisions.push({ ...fields, range: to, audio });
  }
  return { decisions, trims };
}

const span = (range: Range): string => `${range.start}..${range.end}`;

/** What the terminal says about one decision. */
export function trimLine(trim: Trim, frames: Frame): string {
  const what = `yarpod: ${trim.kind} "${trim.id}" (frames ${span(trim.from)})`;
  if (trim.to === null) return `${what} lay past the end of the episode at ${frames}: dropped`;
  const over = trim.from.end - frames;
  const trimmed = `${what} reached ${over} frame(s) past the end of the episode at ${frames}: trimmed to ${span(trim.to)}`;
  if (trim.audio.length === 0) return trimmed;
  const pulls = trim.audio.map(({ host, edge, from, to }) => `${host} ${edge} ${from} to ${to}`);
  return `${trimmed}, its audio pulled inside it: ${pulls.join(", ")}`;
}

/**
 * The store as `createApp` should read it. When what it saved does not fit
 * the episode and trimming makes it fit, the trimmed decisions are saved as
 * the next revision, the event log gets the change and a `decisions-trimmed`
 * line saying what was trimmed and dropped, and `log` gets a line per
 * decision. Otherwise the store comes back as it was.
 */
export async function fitSaved(options: {
  readonly store: Store;
  readonly episode: Episode;
  readonly parseDecisions: (value: unknown, episode: Episode) => Decision[];
  readonly DecisionError: new (...args: never[]) => Error;
  readonly log: (message: string) => void;
}): Promise<Store> {
  const { store, episode, log } = options;
  const saved = store.saved;
  if (saved === null) return store;
  const parsed = (value: unknown): Decision[] | null => {
    try {
      return options.parseDecisions(value, episode);
    } catch (error) {
      if (error instanceof options.DecisionError) return null;
      throw error;
    }
  };
  const fitting = parsed(saved.decisions);
  if (fitting !== null) {
    await store.adopt(fitting);
    return store;
  }
  const { decisions: trimmed, trims } = trimToEpisode(saved.decisions, episode.frames);
  if (trims.length === 0) return store;
  const decisions = parsed(trimmed);
  if (decisions === null) return store;

  const ops: Op[] = trims.map((trim) => {
    if (trim.to === null) return { op: "remove", id: trim.id };
    const decision = decisions.find((candidate) => candidate.id === trim.id);
    assert(decision !== undefined, `the trimmed decision ${trim.id} is gone`);
    return { op: "put", decision };
  });
  const revision = saved.revision + 1;
  await store.commit({ revision, decisions, ops });
  await store.record({
    type: "decisions-trimmed",
    revision,
    frames: episode.frames,
    trimmed: trims.filter((trim) => trim.to !== null),
    dropped: trims
      .filter((trim) => trim.to === null)
      .map(({ id, kind, from }) => ({ id, kind, from })),
  });
  for (const trim of trims) log(trimLine(trim, episode.frames));
  return { ...store, saved: { revision, decisions } };
}
