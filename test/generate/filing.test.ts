// Goal: filing a result never overwrites anything, and puts it where the
// show's own scripts would.
// Method: a property on the name chosen against any folder listing; then real
// files in a scratch library.
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { fileStill, fileVideo, nextFreeStem } from "../../src/generate/filing.ts";

const stem = fc.constantFrom("hand", "hand_2", "hand_3", "octoclop", "hand_2_2");
const extension = fc.constantFrom("", ".png", ".mp4", ".tar.gz", ".JPG");
const listing = fc.array(
  fc.tuple(stem, extension).map(([name, suffix]) => `${name}${suffix}`),
  { maxLength: 12 },
);

describe("nextFreeStem", () => {
  test.prop([listing, stem])(
    "is a name no file in the folder has, whatever its extension",
    (names, wanted) => {
      const free = nextFreeStem(names, wanted);
      const taken = names.map((name) => name.replace(/\.[^.]*$/, ""));
      expect(taken).not.toContain(free);
      expect(free === wanted || free.startsWith(`${wanted}_`)).toBe(true);
      // It is the first free one: every earlier name in the series is taken.
      if (free !== wanted) {
        expect(taken).toContain(wanted);
        const index = Number(free.slice(wanted.length + 1));
        for (let earlier = 2; earlier < index; earlier++) {
          expect(taken).toContain(`${wanted}_${earlier}`);
        }
      }
    },
  );
});

describe("filing in the library", () => {
  it("files a still under GFX and a video under BUMPERS of the episode", async () => {
    const library = await mkdtemp(join(tmpdir(), "yarpod-library-"));
    const source = join(library, "candidate_2.PNG");
    await writeFile(source, "picture");
    const still = await fileStill({ library, episode: 7, source, name: "chess_piece" });
    expect(still).toBe(join(library, "ASSETS", "episode07", "GFX", "chess_piece.png"));
    const clip = join(library, "clip.mp4");
    await writeFile(clip, "video");
    const video = await fileVideo({ library, episode: 31, source: clip, name: "chess_piece" });
    expect(video).toBe(join(library, "ASSETS", "episode31", "BUMPERS", "chess_piece.mp4"));
  });

  it("never overwrites: a taken name gets _2, then _3", async () => {
    const library = await mkdtemp(join(tmpdir(), "yarpod-library-"));
    const filed: string[] = [];
    for (const content of ["first", "second", "third"]) {
      const source = join(library, `${content}.png`);
      await writeFile(source, content);
      filed.push(await fileStill({ library, episode: 29, source, name: "hand" }));
    }
    const gfx = join(library, "ASSETS", "episode29", "GFX");
    expect((await readdir(gfx)).sort()).toEqual(["hand.png", "hand_2.png", "hand_3.png"]);
    expect(await Promise.all(filed.map((path) => readFile(path, "utf8")))).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("rejects a name that is not a bare stem, and an episode that is not a number", async () => {
    const library = await mkdtemp(join(tmpdir(), "yarpod-library-"));
    const source = join(library, "a.png");
    await writeFile(source, "picture");
    await expect(fileStill({ library, episode: 1, source, name: "../up" })).rejects.toThrow(/name/);
    expect(() => fileStill({ library, episode: 0, source, name: "a" })).toThrow(/episode/);
  });
});
