// Goal: Save puts what the finished episode uses in its places in the library; run again it
// changes nothing; and no file that was in the library is ever lost to it.
// Method: a property on real files for the copying; then real HTTP over the stand-in generate
// and master for what counts as used.
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  finalNameOf,
  saveAssets,
  savedBefore,
  withTargets,
  type Asset,
  type AssetKind,
} from "../../src/server/save.ts";
import {
  cut,
  getJson,
  jobEnd,
  media,
  postJson,
  segment,
  slot,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

/** Every file under a folder, by its path in it, with what it holds. */
async function contents(dir: string): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  const read = files.map(async (entry) => {
    const path = join(entry.parentPath, entry.name);
    return [relative(dir, path), await readFile(path, "utf8")] as const;
  });
  return Object.fromEntries((await Promise.all(read)).toSorted(([a], [b]) => (a < b ? -1 : 1)));
}

const names = fc.constantFrom("a", "b", "c");
const texts = fc.constantFrom("one", "two", "three");
const round = fc.uniqueArray(
  fc.record({
    kind: fc.constantFrom("bumper", "cover", "final") as fc.Arbitrary<AssetKind>,
    name: names,
    text: texts,
  }),
  { selector: ({ kind, name }) => `${kind}/${name}`, maxLength: 6 },
);

test.prop([fc.dictionary(names, texts), fc.array(round, { minLength: 1, maxLength: 4 })], {
  numRuns: 40,
})(
  "after any run of Saves each asset is in its place, a second Save writes nothing, and nothing of the owner's is lost",
  async (owners, rounds) => {
    const root = await tempDir("save");
    const library = join(root, "library");
    await mkdir(join(library, "bumper"), { recursive: true });
    for (const [name, text] of Object.entries(owners))
      await writeFile(join(library, "bumper", `${name}.mp4`), `owner's ${text}`);
    const results: unknown[] = [];
    for (const [at, wanted] of rounds.entries()) {
      const assets: Asset[] = [];
      for (const { kind, name, text } of wanted) {
        const source = join(root, `source-${at}`, kind, `${name}.mp4`);
        await mkdir(join(source, ".."), { recursive: true });
        await writeFile(source, text);
        assets.push({ kind, source, target: join(library, kind, `${name}.mp4`) });
      }
      const save = async () => {
        const result = await saveAssets(assets, { saved: savedBefore(results), keep: new Set() });
        // As the log has it.
        results.push(JSON.parse(JSON.stringify(result)));
        return result;
      };
      await save();
      const after = await contents(library);
      for (const { target, source } of assets)
        expect(await readFile(target, "utf8")).toBe(await readFile(source, "utf8"));
      const again = await save();
      expect(again.archived).toEqual([]);
      expect(again.files.every(({ was }) => was === "there")).toBe(true);
      expect(await contents(library)).toEqual(after);
      // No half-copied file is left under any name.
      expect(Object.keys(after).filter((path) => basename(path).startsWith("."))).toEqual([]);
    }
    const held = Object.values(await contents(library));
    for (const text of Object.values(owners)) expect(held).toContain(`owner's ${text}`);
  },
  // Hundreds of small files: seconds on a busy machine.
  60_000,
);

describe("the places", () => {
  it("leaves what lies in the library where it is, and numbers another of its name", () => {
    const folder = "/l/BUMPERS";
    const wanted = ["/ep/BUMPERS/closing.mp4", "/l/BUMPERS/closing.mp4"].map((source) => ({
      kind: "bumper" as const,
      source,
      folder,
    }));
    expect(withTargets(wanted).map(({ target }) => target)).toEqual([
      "/l/BUMPERS/closing_2.mp4",
      "/l/BUMPERS/closing.mp4",
    ]);
  });
  it("names an episode as the ones before it are named", () => {
    expect(finalNameOf(29)).toBe("yelling_at_robots_s01_e29.mp4");
    expect(finalNameOf(7)).toBe("yelling_at_robots_s01_e07.mp4");
  });
  it("saves nothing at all when a file that is used is gone", async () => {
    const root = await tempDir("save-gone");
    await writeFile(join(root, "here.mp4"), "here");
    const assets = ["here", "gone"].map((name) => ({
      kind: "bumper" as const,
      source: join(root, `${name}.mp4`),
      target: join(root, "library", `${name}.mp4`),
    }));
    const options = { saved: new Map(), keep: new Set<string>() };
    await expect(saveAssets(assets, options)).rejects.toThrow(/nothing was saved.*gone\.mp4/);
    expect(await readdir(root)).toEqual(["here.mp4"]);
  });
});

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const LIBRARY = "ASSETS/episode99";
const FINAL = "FINAL_CUTS/yelling_at_robots_s01_e99.mp4";

/** An episode with a segment, a still to make its videos from, and a cover. */
async function episode() {
  const harness = await startServer();
  open.push(harness);
  const { url, stateDir } = harness;
  let job = 0;
  const put = async (decision: object) => {
    const { revision } = (await getJson(`${url}/api/state`)).body as any;
    const answer = await postJson(`${url}/api/decisions`, {
      revision,
      ops: [{ op: "put", decision }],
    });
    expect(answer.status).toBe(200);
  };
  await put(segment("seg-1", 30, "The Tax Audit!"));
  await mkdir(join(stateDir, "generated", "s"), { recursive: true });
  const still = join(stateDir, "generated", "s", "hand_1.png");
  await writeFile(still, "png bytes");
  return {
    harness,
    put,
    still,
    video: async () => {
      const body = { still, prompt: "x", model: "seedance", seconds: 8 };
      const asked = await postJson(`${url}/api/slots/seg-1/video`, body);
      expect((await jobEnd(harness, asked.body.job)).state).toBe("done");
    },
    cover: async (text: string) => {
      await writeFile(join(stateDir, "generated", "s", "c.png"), text);
      const picked = await postJson(`${url}/api/art/cover/pick`, {
        still: join(stateDir, "generated", "s", "c.png"),
      });
      expect(picked.status).toBe(200);
    },
    master: async () => {
      const asked = await postJson(`${url}/api/render`, { master: true });
      expect((await jobEnd(harness, asked.body.job)).state).toBe("done");
    },
    save: async () => {
      const asked = await postJson(`${url}/api/save`, {});
      expect(asked).toEqual({ status: 200, body: { job: `save-${(job += 1)}` } });
      const done = await jobEnd(harness, asked.body.job);
      expect(done.message).toBeUndefined();
      return done.result;
    },
    library: () => contents(harness.libraryDir),
  };
}

describe("Save", () => {
  it("copies the bumper, its still, the cover and the master, and the second time nothing", async () => {
    const { harness, video, cover, master, save, library } = await episode();
    await video();
    await cover("first");
    await master();
    // While it is assembled the library is not written to.
    expect(await library()).toEqual({});

    const result = await save();
    expect(result.note).toBeUndefined();
    expect(result.files.map(({ kind, was }: any) => [kind, was])).toEqual([
      ["bumper", "copied"],
      ["still", "copied"],
      ["cover", "copied"],
      ["final", "copied"],
    ]);
    const saved = await library();
    expect(saved).toEqual({
      [`${LIBRARY}/BUMPERS/the_tax_audit.mp4`]: "mp4",
      [`${LIBRARY}/GFX/the_tax_audit.png`]: "png bytes",
      [`${LIBRARY}/podcast_cover.png`]: "1000x1000 of first",
      [FINAL]: "the master of episode-99-revision-2.mov",
    });
    // The master is in the episode's folder too, by the same name.
    const final = join(harness.assetsDir, basename(FINAL));
    expect(await readFile(final, "utf8")).toBe(saved[FINAL]);

    const at = (await stat(join(harness.libraryDir, FINAL))).mtimeMs;
    const again = await save();
    expect(again.files.map(({ was }: any) => was)).toEqual(["there", "there", "there", "there"]);
    expect(again.archived).toEqual([]);
    expect(await library()).toEqual(saved);
    expect((await stat(join(harness.libraryDir, FINAL))).mtimeMs).toBe(at);
  });

  it("follows the episode: what it replaces or no longer uses is archived, and the new is in place", async () => {
    const { harness, put, video, cover, save, library } = await episode();
    await video();
    await cover("first");
    await save();
    await cover("second");
    await put(segment("seg-1", 30, "The Tax Audit!", slot()));
    // Not Save's: it stays, whatever the episode uses.
    const theirs = join(harness.libraryDir, LIBRARY, "BUMPERS", "by_hand.mp4");
    await writeFile(theirs, "by hand");
    await save();
    expect(await library()).toEqual({
      [`${LIBRARY}/BUMPERS/archive/the_tax_audit_1.mp4`]: "mp4",
      [`${LIBRARY}/BUMPERS/by_hand.mp4`]: "by hand",
      [`${LIBRARY}/GFX/archive/the_tax_audit_1.png`]: "png bytes",
      [`${LIBRARY}/archive/podcast_cover_1.png`]: "1000x1000 of first",
      [`${LIBRARY}/podcast_cover.png`]: "1000x1000 of second",
    });
  });

  it("does not publish a master that is not of the show as it is, and leaves the one that is there", async () => {
    const { put, master, save, library } = await episode();
    expect((await save()).note).toMatch(/no master yet/);
    await master();
    await save();
    const saved = await library();
    // A title is not in the picture or the sound: the master is still the show.
    await put(segment("seg-1", 30, "Another title"));
    expect((await save()).note).toBeUndefined();
    await put(cut("c", 40, 50));
    const stale = await save();
    expect(stale.note).toMatch(/revision 1, and the show has changed since/);
    expect(stale.files).toEqual([]);
    expect(await library()).toEqual(saved);

    await master();
    await save();
    // The last master is in the episode's folder still: here it is replaced, not kept twice.
    expect(await library()).toEqual({ [FINAL]: "the master of episode-99-revision-3.mov" });
  });

  it("archives a finished episode that something else put there", async () => {
    const { harness, master, save, library } = await episode();
    await mkdir(join(harness.libraryDir, "FINAL_CUTS"));
    await writeFile(join(harness.libraryDir, FINAL), "from Kdenlive");
    await master();
    await save();
    expect(await library()).toEqual({
      "FINAL_CUTS/archive/yelling_at_robots_s01_e99_1.mp4": "from Kdenlive",
      [FINAL]: "the master of episode-99-revision-1.mov",
    });
  });

  it("leaves a video that was filed in the library before there was a Save where it is", async () => {
    const { harness, put, save, library } = await episode();
    const filed = join(harness.libraryDir, LIBRARY, "BUMPERS", "closing_2.mp4");
    await mkdir(join(filed, ".."), { recursive: true });
    await writeFile(filed, "old");
    await put(segment("seg-1", 30, "T", slot(media(filed, 192))));
    const result = await save();
    expect(result.files).toMatchObject([{ kind: "bumper", file: filed, was: "there" }]);
    // It was not Save that put it there, so it stays when it is not used either.
    await put(segment("seg-1", 30, "T", slot()));
    await save();
    expect(await library()).toEqual({ [`${LIBRARY}/BUMPERS/closing_2.mp4`]: "old" });
  });

  it("saves the rest without a still that is gone, and says so", async () => {
    const { harness, video, save, library } = await episode();
    await video();
    await rm(join(harness.assetsDir, "GFX"), { recursive: true });
    expect((await save()).note).toMatch(/the_tax_audit\.png is gone and was not saved/);
    expect(Object.keys(await library())).toEqual([`${LIBRARY}/BUMPERS/the_tax_audit.mp4`]);
  });

  it("fails when a video of the show is gone, and saves nothing", async () => {
    const { harness, video, library } = await episode();
    await video();
    await rm(join(harness.assetsDir, "BUMPERS", "the_tax_audit.mp4"));
    await postJson(`${harness.url}/api/save`, {});
    const ended = await jobEnd(harness, "save-1");
    expect(ended).toMatchObject({ state: "failed" });
    expect(ended.message).toMatch(/nothing was saved.*the_tax_audit\.mp4/);
    expect(await library()).toEqual({});
  });
});
