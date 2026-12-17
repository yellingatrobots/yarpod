// Goal: in the Art panel a refusal or a failure stands where its picture
// would, in order, and a candidate that was filed cannot be filed again.
// Method: the markup the panel builds, read as text; no browser.
import { expect, it } from "vitest";
import type { Candidate } from "../../src/ui/api.ts";
import { emptyArt, emptySlot } from "../../src/core/index.ts";
import type { Decision } from "../../src/core/types.ts";
import {
  artCandidates,
  artFiled,
  artPrompt,
  artWithPrompt,
  startStillsOnce,
  type Pending,
} from "../../src/ui/art.ts";
import type { State } from "../../src/ui/timeline.ts";
import { changes } from "../../src/ui/proposals.ts";
import { ordered } from "../../src/ui/view.ts";

const candidates: Candidate[] = [
  { file: "/state/generated/stills-a/podcast_cover_1.png", reply: 'Two "plush" hosts.' },
  { refused: "I can't <make> that." },
  { failed: "codex exited with 1" },
  { file: "/state/generated/stills-a/podcast_cover_4.png", reply: "" },
];

it("shows a refusal and a failure in the place of their pictures", () => {
  const html = artCandidates(candidates, new Map(), false);
  const order = [
    'data-candidate="0"',
    "Refused: I can't &lt;make&gt; that.",
    "Failed: codex exited with 1",
    'data-candidate="3"',
  ];
  const places = order.map((text) => html.indexOf(text));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html).toContain(
    encodeURIComponent(candidates[0] && "file" in candidates[0] ? candidates[0].file : ""),
  );
  expect(html).toContain("Two &quot;plush&quot; hosts.");
  expect(html.match(/<button/g)).toHaveLength(2);
  expect(html).not.toContain("disabled");
});

it("marks a filed candidate and takes no second click on it, nor any while one is being filed", () => {
  const first = "/state/generated/stills-a/podcast_cover_1.png";
  const filed = artCandidates(candidates, new Map([[first, "/library/podcast_cover.png"]]), false);
  expect(filed).toMatch(/data-candidate="0" aria-pressed="true" disabled/);
  expect(filed).toMatch(/data-candidate="3" aria-pressed="false" {2}title/);
  expect(filed).toContain("<b>Filed</b>");
  expect(filed).toContain("<b>File 4</b>");
  expect(artCandidates(candidates, new Map(), true).match(/disabled/g)).toHaveLength(2);
});

it("shows the filed picture with the path it was filed at, or says there is none", () => {
  const path = "/library/ASSETS/episode29/podcast_cover_2.png";
  expect(artFiled("cover", path)).toContain(`Filed at ${path}`);
  expect(artFiled("cover", path)).toContain(encodeURIComponent(path));
  expect(artFiled("thumbnail", null)).toBe("<small>No thumbnail filed yet.</small>");
});

const show: Decision = {
  id: "show",
  kind: "show",
  origin: "proposer",
  reason: "",
  range: { start: 0, end: 900 },
};
const segment: Decision = {
  id: "segment-100",
  kind: "segment",
  origin: "proposer",
  reason: "",
  at: 100,
  title: "Stocks",
  slot: emptySlot(),
};

it("reads the prompts from the art decision, and reads nothing when there is none", () => {
  const art: Decision = {
    ...emptyArt(),
    coverPrompt: "Two plush hosts.",
    thumbnailPrompt: "Wide.",
  };
  expect(artPrompt([show, art], "cover")).toBe("Two plush hosts.");
  expect(artPrompt([show, art], "thumbnail")).toBe("Wide.");
  expect(artPrompt([show], "cover")).toBe("");
});

it("makes the art decision on first use and keeps the other prompt afterwards", () => {
  const first = artWithPrompt([show], "thumbnail", "Wide.");
  expect(first).toEqual({
    id: "art",
    kind: "art",
    origin: "user",
    reason: "",
    coverPrompt: "",
    thumbnailPrompt: "Wide.",
  });
  expect(artWithPrompt([show, first], "cover", " As written.\n")).toEqual({
    ...first,
    coverPrompt: " As written.\n",
  });
});

it("is not listed among the decisions, and a proposal is not shown as removing it", () => {
  const art: Decision = { ...emptyArt(), coverPrompt: "Two plush hosts." };
  const state: State = {
    revision: 3,
    episode: { number: 29, frames: 900, parts: [] },
    decisions: [art, segment, show],
    timeline: {
      frames: 900,
      shots: [],
      sounds: [],
      markers: [
        { decision: "show", kind: "show", out: 0 },
        { decision: "segment-100", kind: "segment", out: 100 },
      ],
    },
  };
  expect(ordered(state).map((d) => d.id)).toEqual(["show", "segment-100"]);
  expect(changes([show, segment, art], [show, segment])).toEqual({
    added: [],
    removed: [],
    moved: [],
    updated: [],
  });
});

/** A part's Generate, with a prompt save that ends when the test says. */
function generate() {
  const pending = new Set<Pending>();
  const saves: ((saved: boolean) => void)[] = [];
  let jobs = 0;
  const click = () =>
    startStillsOnce(pending, {
      save: () => new Promise<boolean>((done) => saves.push(done)),
      start: async () => {
        jobs += 1;
      },
      changed: () => {},
    });
  return { pending, saves, click, jobs: () => jobs };
}

it("starts one stills job for two clicks while the prompt is being saved", async () => {
  const part = generate();
  const first = part.click();
  const second = part.click();
  // The button is marked from the first click, before the save has ended.
  expect(part.pending.has("stills")).toBe(true);
  for (const saved of part.saves) saved(true);
  expect(await Promise.all([first, second])).toEqual([true, false]);
  expect(part.jobs()).toBe(1);
  expect(part.saves).toHaveLength(1);
  // The mark stays until the job ends.
  expect(part.pending.has("stills")).toBe(true);
});

it("takes the mark off when the prompt was not saved or the job did not start, so Generate can be clicked again", async () => {
  const part = generate();
  const unsaved = part.click();
  part.saves[0]!(false);
  expect(await unsaved).toBe(false);
  expect(part.jobs()).toBe(0);
  expect(part.pending.has("stills")).toBe(false);

  const failing = startStillsOnce(part.pending, {
    save: async () => true,
    start: () => Promise.reject(new Error("the server is gone")),
    changed: () => {},
  });
  await expect(failing).rejects.toThrow("the server is gone");
  expect(part.pending.has("stills")).toBe(false);
});
