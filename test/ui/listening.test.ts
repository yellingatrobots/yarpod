// The listening passes are driven through the real player on a stand-in
// browser, so what is asserted is what the owner hears: where playback is,
// whether it runs, and whether it comes round again.
import { afterEach, expect, it, vi } from "vitest";
import { range } from "../../src/core/time.ts";
import { cut, stage } from "./stage.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("goes on looping the selected cut after its cover leg changes", async () => {
  const { hearing, preview, world, change, settle, reach } = await stage();
  await hearing.play("around", true);
  await settle();
  expect(preview.looping).toBe(true);

  const changed = change({ cover: { ...cut.cover!, after: { host: "josh", frames: 48 } } });
  hearing.revise(true);
  await settle();

  expect(world.notes).toEqual([]);
  expect(preview.looping).toBe(true);
  expect(preview.rate).toBe(1);
  expect(hearing.pass).toMatchObject({ mode: "around", cut: changed, span: range(52, 148) });
  await reach(148);
  expect(preview.frame()).toBe(52);
  expect(preview.rate).toBe(1);
});
it("goes on looping the restored cut at the new revision", async () => {
  const { hearing, preview, world, change, settle } = await stage();
  await hearing.play("uncut", true);
  await settle();
  expect(preview.state.without).toBe(cut.id);

  change({ certainty: "judgment" });
  hearing.revise(true);
  await settle();

  expect(world.notes).toEqual([]);
  expect(preview.looping).toBe(true);
  expect(preview.state).toMatchObject({ without: cut.id, revision: 2 });
  expect(hearing.pass).toMatchObject({ mode: "uncut", span: range(52, 298) });
});
it.each(["around", "uncut"] as const)(
  "does not start a paused loop of the cut %s when the cut changes, and leaves it ready",
  async (mode) => {
    const { hearing, preview, change, settle } = await stage();
    await hearing.play(mode, true);
    await settle();
    preview.pause();
    change({ range: range(1000, 1151) });
    hearing.revise(true);
    await settle();
    expect(preview.rate).toBe(0);
    expect(preview.looping).toBe(true);
    expect(preview.state).toMatchObject({ without: undefined, revision: 2 });
  },
);
it("ends a pass that was played once, and a loop over a decision no longer selected", async () => {
  const { hearing, preview, change, settle } = await stage();
  await hearing.play("uncut", false);
  await settle();
  change();
  hearing.revise(true);
  await settle();
  expect(hearing.pass).toBeNull();
  expect(preview.state).toMatchObject({ without: undefined, revision: 2 });

  await hearing.play("around", true);
  change();
  hearing.revise(false);
  await settle();
  expect(hearing.pass).toBeNull();
  expect(preview.looping).toBe(false);
});

it("ends the pass on reverse; Space then plays the show on, past Out", async () => {
  const { hearing, preview, world, settle, reach } = await stage();
  await hearing.play("around", false);
  await settle();
  await reach(120);
  const { draws } = world;

  hearing.reverse(-1);
  expect(hearing.pass).toBeNull();
  expect(world.draws).toBe(draws + 1);
  expect(preview.rate).toBe(-1);

  preview.pause();
  await settle();
  const from = preview.frame();
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(from);
  await reach(160);
  expect(preview.rate).toBe(1);
  expect(preview.frame()).toBe(160);
});
it("ends the pass on a seek outside its span; Space plays on from there, not back at the cut", async () => {
  const { hearing, preview, settle, reach } = await stage();
  await hearing.play("around", false);
  await settle();
  await reach(148);
  expect(preview.rate).toBe(0);
  expect(preview.frame()).toBe(147);

  hearing.seek(200);
  expect(hearing.pass).toBeNull();
  await settle();
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(200);
  expect(preview.rate).toBe(1);
});
it("keeps the pass on a seek inside its span: Space plays to Out and stops", async () => {
  const { hearing, preview, settle, reach } = await stage();
  await hearing.play("around", true);
  await settle();
  hearing.seek(60);
  expect(hearing.pass).toMatchObject({ mode: "around", span: range(52, 148) });
  expect(preview.looping).toBe(false);
  hearing.seek(100);
  await settle();
  preview.toggle();
  await reach(148);
  expect(preview.rate).toBe(0);
  expect(preview.frame()).toBe(147);
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(52);
});
it("returns to the finished show, at the same source frame, when a seek leaves a restored pass", async () => {
  const { hearing, preview, settle } = await stage();
  await hearing.play("uncut", false);
  await settle();
  // Frame 350 of the restored show is frame 200 of the finished one.
  hearing.seek(350);
  await settle();
  expect(hearing.pass).toBeNull();
  expect(preview.state.without).toBeUndefined();
  expect(preview.frame()).toBe(200);
});
it("ends the pass when a bleep is played instead", async () => {
  const { hearing, preview, settle, reach } = await stage();
  await hearing.play("only", true);
  await settle();
  hearing.hear(range(10, 40));
  await settle();
  expect(hearing.pass).toBeNull();
  expect(preview.state.without).toBeUndefined();
  expect(preview.looping).toBe(false);
  expect(preview.frame()).toBe(10);
  await reach(60);
  expect(preview.rate).toBe(1);
});

it("plays only the pass asked for last when another is still being fetched", async () => {
  const { hearing, preview, world, settle } = await stage();
  const first = hearing.play("uncut", false);
  expect(hearing.mode).toBe("uncut");
  expect(hearing.pass).toBeNull();
  const second = hearing.play("only", true);
  expect(hearing.mode).toBe("only");
  await Promise.all([first, second]);
  await settle();
  expect(hearing.pass).toMatchObject({ mode: "only", span: range(100, 250) });
  expect(preview.looping).toBe(true);
  expect(preview.frame()).toBe(100);
  expect(world.notes).toEqual([]);
});
it("leaves a pass still being fetched, and has nothing to leave after", async () => {
  const { hearing, preview, settle } = await stage();
  const asked = hearing.play("uncut", false);
  expect(hearing.leave()).toBe(true);
  await asked;
  await settle();
  expect(hearing.pass).toBeNull();
  expect(hearing.mode).toBeUndefined();
  expect(preview.state.without).toBeUndefined();
  expect(preview.rate).toBe(0);
  expect(hearing.leave()).toBe(false);
});
it("returns from a restored cut to the finished show on leaving", async () => {
  const { hearing, preview, settle } = await stage();
  await hearing.play("only", false);
  await settle();
  expect(preview.state).toMatchObject({ without: cut.id, timeline: { frames: 400 } });
  expect(hearing.leave()).toBe(true);
  await settle();
  expect(preview.state).toMatchObject({ without: undefined, timeline: { frames: 250 } });
  expect(hearing.pass).toBeNull();
  // The first frame of the cut belongs at its join in the finished show.
  expect(preview.frame()).toBe(100);
});
it("says why no pass plays: no cut selected, or a show that changed under the request", async () => {
  const { hearing, world, settle } = await stage();
  // Another change was accepted first: the server answers for a later revision.
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({ revision: world.state.revision + 1, timeline: world.state.timeline }),
  }));
  await hearing.play("uncut", false);
  await settle();
  expect(world.notes).toEqual(["The show changed. Play this cut again."]);
  expect(hearing.pass).toBeNull();
  expect(hearing.mode).toBeUndefined();

  world.selected = { id: "show", kind: "show", origin: "user", reason: "", range: range(0, 1500) };
  await hearing.play("around", false);
  expect(world.notes.at(-1)).toBe("Select a cut first.");
});
