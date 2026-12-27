// Goal: Learn's pure parts say what changed, how close a proposal is, and what an edit is.
// Method: properties for the score and the diff; hand-made states for each kind of correction.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  appliedProposal,
  correctionsOf,
  diffOf,
  lineOps,
  notesOf,
  type Score,
  scoreOf,
  type EpisodeState,
} from "../../src/assist/learn.ts";
import { defaultCutAudio, emptyArt } from "../../src/core/defaults.ts";
import type {
  ColdOpenDecision,
  CutDecision,
  Decision,
  Episode,
  SegmentDecision,
  ShowDecision,
} from "../../src/core/types.ts";
import { episode } from "./episode.ts";

const FRAMES = 24 * 600;
const base = { origin: "proposer", reason: "why" } as const;
const show = (start: number, end: number): ShowDecision => ({
  ...base,
  id: "show",
  kind: "show",
  range: { start, end },
});
const coldOpen = (start: number, end: number): ColdOpenDecision => ({
  ...base,
  id: "cold-open",
  kind: "coldOpen",
  range: { start, end },
});
/** Seconds in, for reading; frames out. */
const cut = (start: number, end: number, id = `cut-${start}`): CutDecision => ({
  ...base,
  id,
  kind: "cut",
  range: { start: start * 24, end: end * 24 },
  cover: null,
  certainty: "certain",
  audio: defaultCutAudio(),
});
const segment = (at: number, title: string, id = `segment-${at}`): SegmentDecision => ({
  ...base,
  id,
  kind: "segment",
  stop: at * 24,
  at: at * 24,
  title,
  audio: defaultCutAudio(),
  slot: {
    video: null,
    voiceOver: null,
    musicHeadFrames: 149,
    still: null,
    model: null,
    seconds: null,
    stillPrompt: "",
    motionPrompt: "",
  },
});

/** Josh says `w<n>` at second n, so a quote names the seconds it covers. */
function recording(): Episode {
  const source = episode(FRAMES);
  const part = source.parts[0]!;
  const words = Array.from({ length: 600 }, (_, n) => ({
    text: `w${n}`,
    start: n,
    end: n + 0.5,
    confidence: 1,
  }));
  const josh = { ...part.takes.josh, words };
  return { ...source, parts: [{ ...part, takes: { ...part.takes, josh } }] };
}

const proposal: Decision[] = [
  coldOpen(0, 240),
  show(480, 14000),
  segment(180, "Stocks"),
  cut(60, 70),
  cut(300, 320),
];

function stateOf(current: Decision[], proposed: Decision[] = proposal): EpisodeState {
  return {
    decisions: current,
    changes: [{ revision: 1, put: proposed.map(({ id }) => id) }],
    proposals: [{ n: 1, note: "", decisions: proposed }],
  };
}

function texts(current: Decision[]): string[] {
  return correctionsOf(stateOf(current), recording()).map(({ text }) => text);
}

/** Every accepted cut and segment proposed, nothing extra, and the three ranges on the frame. */
function isPerfect(score: Score): boolean {
  const exact = (t: { missing: number; extra: number }) => t.missing === 0 && t.extra === 0;
  const cold = score.coldOpen;
  return (
    exact(score.cuts) &&
    exact(score.segments) &&
    score.showStartFrames === 0 &&
    score.showEndFrames === 0 &&
    (cold === "none" ||
      (typeof cold === "object" && cold.startFrames === 0 && cold.endFrames === 0))
  );
}

describe("correctionsOf", () => {
  it("finds nothing when the proposal stands", () => {
    expect(correctionsOf(stateOf([...proposal]), recording())).toEqual([]);
  });

  it("does not count the art decision, written or rewritten, as a correction", () => {
    const art: Decision = { ...emptyArt(), coverPrompt: "Two plush hosts.", thumbnailPrompt: "" };
    expect(correctionsOf(stateOf([...proposal, art]), recording())).toEqual([]);
    const kept = [...proposal, { ...art, coverPrompt: "The proposal's time." }];
    expect(correctionsOf(stateOf([...proposal, art], kept), recording())).toEqual([]);
    expect(isPerfect(scoreOf(proposal, [...proposal, art]))).toBe(true);
  });

  it("reports a removed cut with the proposer's reason and the words now kept", () => {
    const found = correctionsOf(stateOf(proposal.filter((d) => d.id !== "cut-60")), recording());
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "removed", decision: "cut", id: "cut-60" });
    expect(found[0]!.text).toBe(
      "removed the certain cut of 01:00 to 01:10 (the proposer's reason: why); now kept: “w60 w61 w62 w63 w64 w65 w66 w67 w68 w69”",
    );
  });

  it("reports an added cut with its length and both ends of a long stretch", () => {
    const added: CutDecision = { ...cut(400, 430, "u1"), origin: "user", reason: "" };
    expect(texts([...proposal, added])).toEqual([
      "added a cut of 06:40 to 07:10 (30.0 s); now cut: “w400 w401 w402 w403 w404 w405 w406 w407 w408 w409 w410 w411 … w418 w419 w420 w421 w422 w423 w424 w425 w426 w427 w428 w429”",
    ]);
  });

  it("reports a segment moved 20 seconds, whether or not it kept its id", () => {
    const expected = [
      "moved the segment “Stocks” 20.00 s later, from 03:00 to 03:20; it now starts before: “w200 w201 w202 w203 w204 w205 w206 w207 w208 w209 w210 w211”",
    ];
    const others = proposal.filter((d) => d.kind !== "segment");
    expect(texts([...others, segment(200, "Stocks", "segment-180")])).toEqual(expected);
    expect(texts([...others, segment(200, "Stocks", "another")])).toEqual(expected);
    const moved = [...others, segment(200, "Stocks", "another")];
    expect(correctionsOf(stateOf(moved), recording())).toMatchObject([
      { kind: "moved", decision: "segment", id: "segment-180", frames: 480 },
    ]);
  });

  it("reports a segment too far away to be the same one as removed and added", () => {
    const others = proposal.filter((d) => d.kind !== "segment");
    const found = correctionsOf(stateOf([...others, segment(400, "Bubble", "u2")]), recording());
    expect(found.map(({ kind }) => kind)).toEqual(["removed", "added"]);
    expect(found[1]!.text).toContain("added a segment “Bubble” at 06:40");
  });

  it("reports a retitled segment", () => {
    const others = proposal.filter((d) => d.kind !== "segment");
    expect(texts([...others, segment(180, "The bubble")])).toEqual([
      "retitled the segment at 03:00 from “Stocks” to “The bubble”",
    ]);
  });

  it("pairs a trimmed cut by overlap and says which words the trim gives back", () => {
    const others = proposal.filter((d) => d.id !== "cut-300");
    expect(texts([...others, cut(302, 318, "u3")])).toEqual([
      "moved the start of the certain cut of 05:00 to 05:20 2.00 s later, from 05:00 to 05:02; now kept: “w300 w301”",
      "moved the end of the certain cut of 05:00 to 05:20 2.00 s earlier, from 05:20 to 05:18; now kept: “w318 w319”",
    ]);
  });

  it("reports the edges of the show and a removed cold open", () => {
    const others = proposal.filter((d) => d.kind !== "show" && d.kind !== "coldOpen");
    expect(texts([...others, show(432, 14000)])).toEqual([
      "removed the cold open of 00:00 to 00:10 (the proposer's reason: why)",
      "moved the start of the show 2.00 s earlier, from 00:20 to 00:18; now kept: “w18 w19”",
    ]);
  });

  it("compares with the proposal applied last, not one that was only looked at", () => {
    const second = [...proposal.filter((d) => d.id !== "cut-60"), cut(500, 510)];
    const third = [show(0, FRAMES)];
    const state: EpisodeState = {
      decisions: second,
      changes: [
        { revision: 1, put: proposal.map(({ id }) => id) },
        { revision: 2, put: ["cut-300"] },
        { revision: 3, put: second.map(({ id }) => id) },
      ],
      proposals: [
        { n: 1, note: "", decisions: proposal },
        { n: 2, note: "the cold open should start at the second 'nope'", decisions: second },
        { n: 3, note: "", decisions: third },
      ],
    };
    expect(appliedProposal(state).n).toBe(2);
    expect(correctionsOf(state, recording())).toEqual([]);
    expect(notesOf(state)).toEqual(["the cold open should start at the second 'nope'"]);
  });

  it("refuses an episode on which no proposal was applied", () => {
    const state: EpisodeState = { ...stateOf(proposal), changes: [{ revision: 1, put: ["show"] }] };
    expect(() => correctionsOf(state, recording())).toThrow(/No proposal was applied/);
  });
});

const aCut = fc
  .tuple(fc.integer({ min: 0, max: 500 }), fc.integer({ min: 1, max: 30 }), fc.nat())
  .map(([start, length, n]) => cut(start, start + length, `cut-${n}`));
const aSegment = fc
  .tuple(fc.integer({ min: 0, max: 590 }), fc.nat())
  .map(([at, n]) => segment(at, "T", `segment-${n}`));
const decisionSet = fc
  .tuple(fc.array(aCut, { maxLength: 8 }), fc.array(aSegment, { maxLength: 6 }), fc.boolean())
  .map(([cuts, segments, cold]): Decision[] => [
    show(480, 14000),
    ...(cold ? [coldOpen(0, 240)] : []),
    ...segments,
    ...cuts,
  ]);

describe("scoreOf", () => {
  test.prop([decisionSet])("a set scores perfectly against itself", (decisions) => {
    const score = scoreOf(decisions, decisions);
    expect(isPerfect(score)).toBe(true);
    expect(score.cuts.matched).toBe(decisions.filter((d) => d.kind === "cut").length);
    expect(score.segments.matched).toBe(decisions.filter((d) => d.kind === "segment").length);
  });

  test.prop([decisionSet.filter((set) => set.some((d) => d.kind === "cut")), fc.nat()])(
    "removing one cut costs exactly one missing",
    (accepted, pick) => {
      const cuts = accepted.filter((d) => d.kind === "cut");
      const gone = cuts[pick % cuts.length]!;
      const proposed = accepted.filter((d) => d !== gone);
      const score = scoreOf(proposed, accepted);
      expect(score.cuts).toEqual({ matched: cuts.length - 1, missing: 1, extra: 0 });
      expect(scoreOf(accepted, proposed).cuts).toEqual({
        matched: cuts.length - 1,
        missing: 0,
        extra: 1,
      });
      expect(score.segments.missing + score.segments.extra).toBe(0);
    },
  );

  it("matches within two seconds and no further, whatever the ids", () => {
    const accepted = [show(480, 14000), cut(100, 110, "a"), segment(200, "T", "s")];
    const near = [show(480, 14000), cut(101, 112, "b"), segment(198, "T", "t")];
    expect(scoreOf(near, accepted)).toMatchObject({
      cuts: { matched: 1, missing: 0, extra: 0 },
      segments: { matched: 1, missing: 0, extra: 0 },
    });
    const far = [show(480, 14000), cut(100, 113, "a"), segment(203, "T", "s")];
    expect(scoreOf(far, accepted)).toMatchObject({
      cuts: { matched: 0, missing: 1, extra: 1 },
      segments: { matched: 0, missing: 1, extra: 1 },
    });
  });

  it("gives the show and the cold open as proposal minus accepted", () => {
    const accepted = [show(480, 14000), coldOpen(0, 240)];
    const score = scoreOf([show(456, 14048), coldOpen(24, 240)], accepted);
    expect(score).toMatchObject({
      showStartFrames: -24,
      showEndFrames: 48,
      coldOpen: { startFrames: 24, endFrames: 0 },
    });
    expect(isPerfect(score)).toBe(false);
    expect(scoreOf([show(480, 14000)], accepted).coldOpen).toBe("missing");
    expect(scoreOf(accepted, [show(480, 14000)]).coldOpen).toBe("extra");
    expect(scoreOf([show(480, 14000)], [show(480, 14000)]).coldOpen).toBe("none");
  });
});

const someLines = fc.array(fc.constantFrom("a", "b", "c", "", "d"), { maxLength: 12 });

describe("the diff", () => {
  test.prop([someLines, someLines])("holds both texts and no more", (before, after) => {
    const ops = lineOps(before, after);
    expect(ops.filter((op) => op.tag !== "+").map((op) => op.line)).toEqual(before);
    expect(ops.filter((op) => op.tag !== "-").map((op) => op.line)).toEqual(after);
  });

  test.prop([someLines])("is empty for a text against itself", (lines) => {
    const text = lines.join("\n");
    expect(diffOf(text, text)).toBe("");
    expect(lineOps(lines, lines).every((op) => op.tag === " ")).toBe(true);
  });

  it("shows a changed line in a hunk with three lines around it", () => {
    const before = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].join("\n") + "\n";
    const after = before.replace("6\n", "six\nand a half\n");
    expect(diffOf(before, after)).toBe(
      [
        "--- proposer.md",
        "+++ proposer.md (proposed)",
        "@@ -3,7 +3,8 @@",
        " 3",
        " 4",
        " 5",
        "-6",
        "+six",
        "+and a half",
        " 7",
        " 8",
        " 9",
        "",
      ].join("\n"),
    );
  });
});
