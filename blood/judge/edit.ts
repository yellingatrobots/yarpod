import * as fc from "fast-check";
import * as a from "../../src/core/around.ts";
import * as c from "../../src/core/clips.ts";
import * as t from "../../src/core/clock.ts";
import * as n from "../../src/core/notes.ts";
import * as p from "../../src/core/pictures.ts";
import * as sc from "../../src/core/segment-cut.ts";
import * as sh from "../../src/core/share.ts";
import * as core from "../../src/core/index.ts";
import * as s from "../../test/core/scenario.ts";
import type { Decision, Episode, ShareLayout } from "../../src/core/types.ts";
import { compare, random, real, report } from "./run.ts";

const pick = random(1054);
function check(episode: Episode, decisions: readonly Decision[]) {
  const ds = core.parseDecisions(decisions, episode);
  const at = pick(episode.frames);
  const show = ds.find((d) => d.kind === "show")!;
  const existing = ds.find((d) => d.kind === "cut");
  const start = show.range.start + pick(show.range.end - show.range.start);
  const cut = s.cut(
    existing && pick(2) ? existing.id : "new",
    start,
    Math.min(show.range.end, start + 1 + pick(500)),
    s.cover("josh", "ian"),
  );
  const before = existing?.range ?? null;
  const picture = s.picture("newp", at, Math.min(episode.frames, at + 1 + pick(300)), {
    kind: "single",
    host: "ian",
  });
  const segments = ds.filter((d) => d.kind === "segment");
  const chapters = [
    ...Array.from({ length: 6 }, (_, i) => ({
      title: i === 0 ? "" : "  Chapter 🎬 " + i,
      at: pick(episode.frames + 500),
      segment: null,
    })),
    ...segments.map((seg) => ({ title: seg.title, at: 0, segment: seg.id })),
  ];
  const summary = "   Summary\n";
  const newId = "judge-pic";
  compare(
    { op: "edit", episode, decisions: ds, at, cut, before, picture, chapters, summary, newId },
    () => {
      const timeline = core.derive(episode, ds);
      const joined = a.joinedCut(ds, cut);
      const after = [
        ...ds.filter((d) => d.id !== cut.id && !joined.gone.includes(d.id)),
        joined.cut,
      ];
      const placed = n.chaptersNow(episode.parts, timeline, chapters);
      return {
        clips: c.clipsOf(ds),
        clip: c.clipAt(ds, at) ?? null,
        recorded: c.recordedShare(episode, at),
        share: c.shareClip(episode, ds, at),
        along: c.picturesAlong(episode, ds, after),
        pictures: ds
          .filter((d) => d.kind === "picture")
          .map((d) => ({ count: c.clipsIn(ds, d), part: c.partForClip(ds, d, at) })),
        joined,
        around: a.segmentsAround(ds, joined.cut, before),
        free: a.outOfCuts(ds, at),
        segments: segments.map((seg) => ({
          moved: sc.segmentAt(ds, seg, at),
          limits: sc.segmentLimits(episode, ds, seg),
        })),
        split: p.pictureMakesWay(ds, picture, () => newId),
        starts: timeline.shots.map((shot) => t.shotStart(episode.parts, shot)),
        out: t.outAtOrAfter(episode.parts, timeline, at),
        notes: n.notesOf(ds) ?? null,
        placed,
        text: n.notesText(summary, placed),
        clock: n.chapterClock(at),
      };
    },
  );
}
for (const { episode, decisions } of fc.sample(s.aScenario, { numRuns: 170, seed: 24 }))
  check(episode, decisions);
const episode = s.episodeOf([
  { frames: 600, shares: [[{ start: 10, end: 590 }]] },
  { frames: 900 },
]);
for (let run = 0; run < 90; run++) {
  const audio = () => ({ in: pick(71) - 35, out: pick(71) - 35 });
  const ds = [
    s.show(0, 1490),
    s.cut("c", 12, 95, s.cover("josh", "josh")),
    s.cut("d", 95, 170),
    s.cut("e", 650, 700),
    s.segment("s", 700, { video: s.media("/v", 45) }),
    {
      ...s.segment("s2", 224, { video: pick(2) ? null : s.media("/v2", 16) }),
      stop: 170,
      audio: { josh: audio(), ian: audio() },
    },
    s.segment("s3", 227),
    s.picture("p", 15, 50, sh.plainShare("screenshare1")),
    s.picture("q", 50, 540, sh.plainShare("screenshare1")),
    core.emptyNotes(),
  ];
  check(episode, ds);
}
for (const n of [29, 30, 31]) {
  const { episode, saved } = real(n);
  check(episode, saved.decisions);
}
for (const view of fc.sample(s.aView, { numRuns: 170, seed: 19 }).concat([sh.PLAIN_VIEW])) {
  const size = { width: 1 + pick(4000), height: 1 + pick(3000) };
  const layout: ShareLayout = {
    kind: "share",
    share: "s",
    preset: (["overlay", "rail", "shelf", "loupe"] as const)[pick(4)]!,
    corner: (["topLeft", "topRight", "bottomLeft", "bottomRight"] as const)[pick(4)]!,
  };
  const { preset } = layout;
  const by = { x: pick(2500) - 1000, y: pick(1600) - 800 };
  const zoom = pick(1200) / 100;
  compare({ op: "share", layout, view, size, by, zoom }, () => ({
    plain: sh.isPlainView(view),
    layout: sh.withView(layout, view),
    view: sh.viewOfShare(layout),
    area: sh.shareArea(preset),
    hosts: sh.hostsArea(layout),
    zooms: sh.zoomsOf(size, preset),
    placed: sh.placeShare(size, preset, view),
    moved: sh.movedView(size, preset, view, by),
    zoomed: sh.zoomedView(size, preset, view, zoom, by),
    centred: sh.zoomedView(size, preset, view, zoom),
  }));
}
// Accepted commands advance the aggregate. A refused command must leave
// the next one exactly the same state on both sides.
for (let run = 0; run < 60; run++) {
  const commands = Array.from({ length: 24 }, () =>
    Array.from({ length: 1 + pick(3) }, () => {
      const id = `d${pick(8)}`;
      const at = pick(1510);
      const end = at + 1 + pick(400);
      const decision = [
        s.cut(id, at, end),
        s.segment(id, at),
        s.mute(id, "josh", at, end),
        s.picture(id, at, end, { kind: "twoUp" }),
        s.segment(id, at, { video: s.media("/v", 90) }),
      ][pick(5)];
      return pick(4) ? { op: "put", decision } : pick(3) ? { op: "remove", id } : { op: "bad" };
    }),
  );
  compare({ op: "commands", episode, commands }, () => {
    let decisions = core.defaultDecisions(episode);
    return commands.map((cmd) => {
      try {
        const ops = cmd.map((op, i) => core.parseOp(op, `ops[${i}]`));
        const next = core.parseDecisions(core.applyOps(decisions, ops), episode);
        decisions = next;
        return { ok: { decisions, timeline: core.derive(episode, decisions) } };
      } catch (error) {
        if (!(error instanceof core.EventError || error instanceof core.DecisionError)) throw error;
        return { error: error.constructor.name, message: error.message };
      }
    });
  });
}
report("edit");
