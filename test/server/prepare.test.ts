// Goal: the start of the command prepares before it loads, tells the terminal what podio is
// doing and for how long, and stops when the loaded episode does not use what was prepared.
// Method: `prepare` with a stand-in for ingest's runner and a clock set by hand; the two checks
// on episodes built in memory; the command line as text.
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Episode } from "../../src/core/types.ts";
import { parseCommand } from "../../src/server/main.ts";
import {
  checkPreparedLoaded,
  elapsedOf,
  prepare,
  wordlessTakes,
} from "../../src/server/prepare.ts";
import { episode, media } from "./helpers.ts";

/** The helpers' episode with Ian's take read from `path`, with or without words. */
function withIan(path: string, words: boolean): Episode {
  const part = episode.parts[0]!;
  const ian = part.takes.ian;
  return {
    ...episode,
    parts: [
      {
        ...part,
        takes: {
          ...part.takes,
          ian: { ...ian, media: media(path, 1000), words: words ? ian.words : [] },
        },
      },
    ],
  };
}

describe("prepare", () => {
  it("prints each part and each line of podio with the time since the part began", async () => {
    let clock = 0;
    const lines: string[] = [];
    const prepared = await prepare("/media/ep50", {
      log: (line) => lines.push(line),
      now: () => clock,
      run: (dir, options) => {
        expect(dir).toBe("/media/ep50");
        expect(options.deadlineMs).toBeGreaterThanOrEqual(2 * 60 * 60 * 1000);
        clock = 5_000;
        options.onPart("pt1", ["josh", "ian"], "/media/ep50/pt1/yarpod/prep");
        clock = 20_000;
        options.onProgress("  … transcribing josh (15s)");
        options.onProgress("");
        clock = 5_000 + 3_725_000;
        options.onProgress("ian    wrote ian_prepped.mov");
        options.onPart("pt2", ["ian"], "/media/ep50/pt2/yarpod/prep");
        clock += 61_000;
        options.onProgress("ian    wrote ian_prepped.mov");
        return Promise.resolve([
          { part: "pt1", host: "josh", prepped: "/p/josh_prepped.mov", fresh: true },
        ]);
      },
    });
    expect(prepared).toHaveLength(1);
    expect(lines).toEqual([
      "yarpod: preparing pt1 (Josh and Ian) with podio in /media/ep50/pt1/yarpod/prep. " +
        "An hour of recording takes from 25 minutes to an hour.",
      "podio pt1 [0:15]   … transcribing josh (15s)",
      "podio pt1 [1:02:05] ian    wrote ian_prepped.mov",
      "yarpod: preparing pt2 (Ian) with podio in /media/ep50/pt2/yarpod/prep. " +
        "An hour of recording takes from 25 minutes to an hour.",
      "podio pt2 [1:01] ian    wrote ian_prepped.mov",
      "yarpod: prepared 2 part(s) in 1:03:11",
    ]);
  });

  it("says nothing when nothing needed preparing, and passes a failure on", async () => {
    const lines: string[] = [];
    const deps = { log: (line: string) => lines.push(line), now: () => 0 };
    expect(await prepare("/media/ep50", { ...deps, run: () => Promise.resolve([]) })).toEqual([]);
    expect(lines).toEqual([]);
    await expect(
      prepare("/media/ep50", {
        ...deps,
        run: () => Promise.reject(new Error("podio is not on PATH")),
      }),
    ).rejects.toThrow("podio is not on PATH");
  });

  it("writes times as m:ss and h:mm:ss", () => {
    expect(elapsedOf(0)).toBe("0:00");
    expect(elapsedOf(59_999)).toBe("0:59");
    expect(elapsedOf(60_000)).toBe("1:00");
    expect(elapsedOf(3_600_000)).toBe("1:00:00");
    expect(elapsedOf(3_661_000)).toBe("1:01:01");
  });
});

describe("after loading", () => {
  const prepped = "/media/ep99/yarpod/prep/ian_prepped.mov";
  const prepared = [{ part: "pt1", host: "ian" as const, prepped, fresh: false }];

  it("passes an episode that uses every prepared take", () => {
    expect(() => checkPreparedLoaded(withIan(prepped, true), prepared)).not.toThrow();
    expect(() => checkPreparedLoaded(episode, [])).not.toThrow();
  });

  it("stops when a prepared take was loaded raw, or its part is not there", () => {
    expect(() => checkPreparedLoaded(withIan("/media/ep99/foz.mp4", false), prepared)).toThrow(
      /pt1: Ian's take is prepared at .*ian_prepped\.mov, but the episode was loaded with \/media\/ep99\/foz\.mp4/,
    );
    expect(() => checkPreparedLoaded(episode, [{ ...prepared[0]!, part: "pt7" }])).toThrow(
      /pt7: .*no such part/,
    );
  });

  it("names each take that has no words, and what that costs", () => {
    expect(wordlessTakes(episode)).toEqual([]);
    expect(wordlessTakes(withIan("/media/ep99/foz.mp4", false))).toEqual([
      "yarpod: pt1: Ian's take has no words (/media/ep99/foz.mp4); " +
        "no edit can be proposed without them",
    ]);
  });
});

describe("the command line", () => {
  it("prepares unless told not to", () => {
    expect(parseCommand(["ep29"])).toMatchObject({ help: false, prep: true });
    const raw = parseCommand(["--no-prep", "ep29", "--no-open"]);
    expect(raw).toMatchObject({ help: false, prep: false });
    expect(raw.help === false && raw.args).toEqual({
      episodeDir: resolve("ep29"),
      port: 4930,
      open: false,
      propose: true,
      first: null,
    });
  });

  it("gives help before anything else, and still refuses what it does not know", () => {
    expect(parseCommand(["--help"])).toEqual({ help: true });
    expect(parseCommand(["ep29", "--bogus", "-h"])).toEqual({ help: true });
    expect(() => parseCommand(["ep29", "--prep"])).toThrow("unknown option --prep");
    expect(() => parseCommand(["--no-prep"])).toThrow("usage: yarpod");
  });
});
