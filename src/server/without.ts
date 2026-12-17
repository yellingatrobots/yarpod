/**
 * The show without one decision, for auditioning a cut: the timeline derived
 * from the current decisions with that one left out. It is derived once for
 * a revision and a decision and kept, since every chunk of it that is asked
 * for needs it; only the current revision's are kept, and only a few.
 */
import { assert } from "../core/assert.ts";
import type { Decision, Timeline } from "../core/types.ts";
import { RequestError } from "./ops.ts";

/** One cut is auditioned at a time; its neighbours may be looked at just before or after. */
export const WITHOUT_KEPT_MAX = 4;

export interface WithoutDeps {
  /** Decisions checked as a whole. Throws a `RequestError` with 422 when they are not valid. */
  readonly parse: (value: unknown) => Decision[];
  readonly derive: (decisions: readonly Decision[]) => Timeline;
}

export interface Without {
  /**
   * The timeline of `now.decisions` without the decision `id`. Throws a
   * `RequestError`: 404 when there is no such decision or `id` is a name no
   * path can carry, 422 when the others are not a valid set.
   */
  of(
    now: { readonly revision: number; readonly decisions: readonly Decision[] },
    id: string,
  ): Timeline;
}

/**
 * `.` and `..` in a path are steps, not names: a browser takes them out before
 * it asks, so `/api/without/../chunk/audio/0` reaches the server as the show's
 * own chunk. Nothing is served under them, whatever ids the decisions have.
 */
function isPathStep(id: string): boolean {
  return id === "." || id === "..";
}

export function createWithout(deps: WithoutDeps): Without {
  /** The revision the kept timelines are of. */
  let revision: number | null = null;
  /** By the id of the decision left out, oldest first. */
  const kept = new Map<string, Timeline>();

  return {
    of(now, id) {
      if (isPathStep(id)) throw new RequestError(404, `${id} is not the name of a decision`);
      if (now.revision !== revision) {
        kept.clear();
        revision = now.revision;
      }
      const known = kept.get(id);
      if (known !== undefined) return known;

      const rest = now.decisions.filter((decision) => decision.id !== id);
      if (rest.length === now.decisions.length) {
        throw new RequestError(404, `there is no decision ${id}`);
      }
      assert(rest.length === now.decisions.length - 1, `more than one decision has id ${id}`);
      let valid: Decision[];
      try {
        valid = deps.parse(rest);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        throw new RequestError(error.status, `decision ${id} cannot be left out: ${error.message}`);
      }
      const timeline = deps.derive(valid);

      if (kept.size >= WITHOUT_KEPT_MAX) {
        const oldest = kept.keys().next();
        assert(oldest.done !== true, "nothing is kept, yet the most are");
        kept.delete(oldest.value);
      }
      kept.set(id, timeline);
      assert(kept.size <= WITHOUT_KEPT_MAX, `${kept.size} timelines are kept`);
      return timeline;
    },
  };
}
