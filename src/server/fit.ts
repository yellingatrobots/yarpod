/**
 * Stored decisions that no longer fit the episode as it now measures: a take
 * was measured again a frame shorter, a file was replaced. A range that
 * reaches past the end of the episode is trimmed to it, and a decision left
 * with nothing is dropped. Nothing else is repaired: when that does not make
 * the decisions valid they are left as they are, for `createApp` to refuse.
 */
import { assert } from "../core/assert.ts";
import type { Frame, Range } from "../core/time.ts";
import type { Decision, Episode } from "../core/types.ts";
import type { Op } from "./api.ts";
import type { Store } from "./store.ts";

/** One decision that reached past the end. `to` is null when nothing of it was left. */
export interface Trim {
  readonly id: string;
  readonly kind: string;
  readonly from: Range;
  readonly to: Range | null;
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
 * Stored decisions, untrusted, with every range that ends after `frames`
 * trimmed to it. What is not a list, and an entry that is not a decision with
 * a range, come back as they were: refusing them is the parser's job.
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
      trims.push({ id, kind, from, to: null });
      continue;
    }
    const to = { start: from.start, end: frames };
    trims.push({ id, kind, from, to });
    decisions.push({ ...(item as Record<string, unknown>), range: to });
  }
  return { decisions, trims };
}

const span = (range: Range): string => `${range.start}..${range.end}`;

/** What the terminal says about one decision. */
export function trimLine(trim: Trim, frames: Frame): string {
  const what = `yarpod: ${trim.kind} "${trim.id}" (frames ${span(trim.from)})`;
  if (trim.to === null) return `${what} lay past the end of the episode at ${frames}: dropped`;
  const over = trim.from.end - frames;
  return `${what} reached ${over} frame(s) past the end of the episode at ${frames}: trimmed to ${span(trim.to)}`;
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
  if (parsed(saved.decisions) !== null) return store;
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
