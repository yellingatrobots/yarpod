// Goal: in the Art panel a refusal or a failure stands where its picture
// would, in order, an agent still at work stands where its picture will, and
// a candidate that was filed cannot be filed again.
// Method: the markup the panel builds, read as text; no browser.
import { expect, it } from "vitest";
import type { Candidate, StillsSet } from "../../src/ui/api.ts";
import { defaultCutAudio, emptyArt, emptySlot } from "../../src/core/index.ts";
import type { Decision } from "../../src/core/types.ts";
import {
  artFiled,
  artTiles,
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

const setOf = (list: StillsSet["candidates"], state: StillsSet["state"] = "done"): StillsSet => ({
  for: { art: "cover" },
  job: "stills-1",
  state,
  prompt: "Two plush hosts.",
  time: "2026-12-16T12:00:00.000Z",
  candidates: list,
});
const artCandidates = (list: Candidate[], filed: Map<string, string>, busy: boolean) =>
  artTiles(
    setOf(
      list.map((each) => {
        const at = "file" in each ? filed.get(each.file) : undefined;
        return at === undefined ? each : { ...each, filed: at };
      }),
    ),
    busy,
  ).join("");

it("has one tile for each alternate, an agent at work in the place of a picture not made yet", () => {
  const tiles = artTiles(setOf([candidates[0]!, null, candidates[2]!, null], "running"), false);
  expect(tiles).toHaveLength(4);
  expect(tiles[0]).toContain('data-candidate="0"');
  expect(tiles[1]).toBe('<span class="agent running"><b>Agent 2</b>working…</span>');
  expect(tiles[2]).toBe("<span>Failed: codex exited with 1</span>");
  expect(tiles[3]).toContain("Agent 4");
});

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
  expect(html.match(/<button data-candidate/g)).toHaveLength(2);
  expect(html).not.toContain("disabled");
});

it("marks a filed candidate and takes no second click on it, nor any while one is being filed", () => {
  const first = "/state/generated/stills-a/podcast_cover_1.png";
  const filed = artCandidates(candidates, new Map([[first, "/library/podcast_cover.png"]]), false);
  expect(filed).toMatch(/data-candidate="0" data-job="stills-1" aria-pressed="true" disabled/);
  expect(filed).toMatch(/data-candidate="3" data-job="stills-1" aria-pressed="false" title/);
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
  stop: 100,
  at: 100,
  audio: defaultCutAudio(),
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
    undo: {},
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

/** A part's Generate, with a prompt save and a request for the job that end when the test says. */
function generate() {
  const pending = new Set<Pending>();
  const saves: ((saved: boolean) => void)[] = [];
  const asks: (() => void)[] = [];
  const click = () =>
    startStillsOnce(pending, {
      save: () => new Promise<boolean>((done) => saves.push(done)),
      start: () => new Promise<void>((done) => asks.push(done)),
      changed: () => {},
    });
  return { pending, saves, asks, click, jobs: () => asks.length };
}
const turn = () => new Promise<void>((done) => setTimeout(done, 0));

it("starts one stills job for two clicks while the prompt is being saved", async () => {
  const part = generate();
  const first = part.click();
  const second = part.click();
  // The button is marked from the first click, before the save has ended.
  expect(part.pending.has("stills")).toBe(true);
  for (const saved of part.saves) saved(true);
  await turn();
  // Still marked while the job is being asked for: a third click starts nothing.
  expect(part.pending.has("stills")).toBe(true);
  expect(await part.click()).toBe(false);
  for (const asked of part.asks) asked();
  expect(await Promise.all([first, second])).toEqual([true, false]);
  expect(part.jobs()).toBe(1);
  expect(part.saves).toHaveLength(1);
  // From here the server's set says whether stills are being made. The page
  // holds no mark for a job whose end it may never hear of.
  expect(part.pending.has("stills")).toBe(false);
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

it("shows a filed picture large too, though it cannot be filed again", () => {
  const file = "/state/generated/stills-a/podcast_cover_1.png";
  const [tile] = artTiles(setOf([{ file, reply: "", filed: "/lib/cover.png" }]), true);
  expect(tile).toMatch(/<button data-large (?![^>]*disabled)/);
  expect(tile).toMatch(/<button data-candidate="0" [^>]*disabled/);
});
