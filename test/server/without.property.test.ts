// Goal: for any valid set of decisions and any one of them, the show without it is `derive` of
// the set without it, or a 422 when that set is not valid; and what was asked before, of this
// revision or an earlier one, never changes the answer.
// Method: core's generated scenarios as successive revisions of one episode, asked for in a
// random order through the cache; the oracle is core's parser and `derive` called directly.
import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import { DecisionError, derive, parseDecisions } from "../../src/core/index.ts";
import type { Decision, Episode } from "../../src/core/types.ts";
import { RequestError } from "../../src/server/ops.ts";
import { createWithout } from "../../src/server/without.ts";
import { anEpisode, decisionsFor } from "../core/scenario.ts";

interface Asked {
  readonly episode: Episode;
  readonly revisions: readonly (readonly Decision[])[];
  readonly asks: readonly { readonly advance: boolean; readonly pick: number }[];
}

const asked: fc.Arbitrary<Asked> = anEpisode.chain((episode) =>
  fc.record({
    episode: fc.constant(episode),
    revisions: fc.array(decisionsFor(episode), { minLength: 1, maxLength: 3 }),
    asks: fc.array(fc.record({ advance: fc.boolean(), pick: fc.nat() }), {
      minLength: 1,
      maxLength: 30,
    }),
  }),
);

/** Whether the parser takes the decisions, by its own error and no other. */
function valid(decisions: readonly Decision[], episode: Episode): boolean {
  try {
    parseDecisions(decisions, episode);
    return true;
  } catch (error) {
    if (error instanceof DecisionError) return false;
    throw error;
  }
}

describe("the show without one decision", () => {
  test.prop([asked], { numRuns: 150 })(
    "is derive of the others, whatever was asked before",
    ({ episode, revisions, asks }) => {
      const without = createWithout({
        parse: (value) => {
          try {
            return parseDecisions(value, episode);
          } catch (error) {
            if (error instanceof DecisionError) throw new RequestError(422, error.message);
            throw error;
          }
        },
        derive: (decisions) => derive(episode, decisions),
      });
      let revision = 0;
      for (const ask of asks) {
        if (ask.advance && revision < revisions.length - 1) revision += 1;
        const decisions = revisions[revision]!;
        const left = decisions[ask.pick % decisions.length]!;
        const rest = decisions.filter((decision) => decision !== left);
        const answer = (): unknown => without.of({ revision, decisions }, left.id);
        if (valid(rest, episode)) {
          expect(answer()).toEqual(derive(episode, rest));
        } else {
          let status = 0;
          try {
            answer();
          } catch (error) {
            if (!(error instanceof RequestError)) throw error;
            status = error.status;
          }
          expect(status).toBe(422);
        }
      }
    },
  );
});
