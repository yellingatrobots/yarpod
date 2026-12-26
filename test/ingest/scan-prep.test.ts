// Goal: a part's prepared takes are found in yarpod's prep folder as well as in the part folder,
// the part folder winning, and the links in the prep folder are never taken for recordings.
// Method: listings written by hand, as `listEpisode` makes them; no disk.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { HOSTS } from "../../src/core/types.ts";
import { filesOf, scan, type ListedFile } from "../../src/ingest/scan.ts";

let nextSize = 5000;
function listing(...paths: string[]): ListedFile[] {
  return paths.map((path) => ({ path, size: nextSize++, digest: null }));
}

const raw = ["josh.mp4", "josh.wav", "ian.mp4", "ian.wav"];
/** What podio leaves for one host in the folder it ran in. */
function podioOutputs(host: string, dir: string): string[] {
  return [
    `${dir}${host}_prepped.mov`,
    `${dir}kept/${host}/${host}_transcript.json`,
    `${dir}kept/${host}/${host}_manifest.json`,
    `${dir}kept/${host}/audio_analysis.toml`,
    `${dir}kept/${host}/${host}_cleaned.wav`,
  ];
}
const prep = "yarpod/prep/";

const OUTSIDE = "../../.cache/yarpod/ep30-0123456789abcdef/prep/pt1/";
/** Which of podio's five outputs for one host are listed in one folder. */
const someOutputs = fc.subarray([0, 1, 2, 3, 4]);
const hostFiles = fc.record({
  byHand: someOutputs,
  prepared: someOutputs,
  prepIsOutside: fc.boolean(),
  linksListed: fc.boolean(),
});

describe("scan with a prep folder, whatever is in it", () => {
  // Invariants: the raw files are always the part's own, a prepared take is read from one
  // folder only, and it is the part folder exactly when that holds a prepped take.
  test.prop([hostFiles, hostFiles])("reads each take from one place", (josh, ian) => {
    const paths = [...raw];
    for (const [host, files] of [
      ["josh", josh],
      ["ian", ian],
    ] as const) {
      const prepDir = files.prepIsOutside ? OUTSIDE : "yarpod/prep/";
      paths.push(...files.byHand.map((index) => podioOutputs(host, "")[index]!));
      paths.push(...files.prepared.map((index) => podioOutputs(host, prepDir)[index]!));
      if (files.linksListed) paths.push(`${prepDir}${host}.mp4`, `${prepDir}${host}.wav`);
    }
    const [part] = scan(listing(...paths));
    expect(paths).toEqual(expect.arrayContaining(filesOf(part!)));
    for (const host of HOSTS) {
      const take = part!.takes[host];
      expect(take.camera).toBe(`${host}.mp4`);
      expect(take.sound).toBe(`${host}.wav`);
      const byHand = paths.includes(`${host}_prepped.mov`);
      const prepared = [take.prepped, take.transcript, take.manifest, take.analysis].filter(
        (path) => path !== null,
      );
      const inPrep = (path: string): boolean =>
        path.startsWith("yarpod/prep/") || path.startsWith(OUTSIDE);
      expect(prepared.every((path) => inPrep(path) !== byHand)).toBe(true);
      expect(take.prepped !== null).toBe(
        byHand || paths.some((path) => inPrep(path) && path.endsWith(`${host}_prepped.mov`)),
      );
    }
  });
});

describe("scan with a prep folder", () => {
  it("reads a flat episode's prepared takes from yarpod/prep", () => {
    const [part] = scan(
      listing(...raw, ...podioOutputs("josh", prep), ...podioOutputs("ian", prep)),
    );
    expect(part!.takes.josh).toEqual({
      camera: "josh.mp4",
      sound: "josh.wav",
      pieces: [],
      prepped: "yarpod/prep/josh_prepped.mov",
      transcript: "yarpod/prep/kept/josh/josh_transcript.json",
      manifest: "yarpod/prep/kept/josh/josh_manifest.json",
      analysis: "yarpod/prep/kept/josh/audio_analysis.toml",
    });
    expect(part!.takes.ian.prepped).toBe("yarpod/prep/ian_prepped.mov");
    expect(filesOf(part!)).toContain("yarpod/prep/kept/ian/audio_analysis.toml");
    expect(filesOf(part!)).not.toContain("yarpod/prep/kept/ian/ian_cleaned.wav");
  });

  it("never takes what else is in the prep folder for a recording", () => {
    // The camera is foz.mp4; the prep folder holds it under the name podio expects.
    const [part] = scan(
      listing(
        "josh.mp4",
        "josh.wav",
        "foz.mp4",
        "ian.wav",
        "screenshare1.mp4",
        ...raw.map((name) => `${prep}${name}`),
        `${prep}screenshare1.mp4`,
        ...podioOutputs("ian", prep),
      ),
    );
    expect(part!.takes.ian.camera).toBe("foz.mp4");
    expect(part!.takes.ian.sound).toBe("ian.wav");
    expect(part!.takes.ian.prepped).toBe("yarpod/prep/ian_prepped.mov");
    expect(part!.takes.ian.transcript).toBe("yarpod/prep/kept/ian/ian_transcript.json");
    expect(part!.takes.josh.camera).toBe("josh.mp4");
    expect(part!.takes.josh.prepped).toBeNull();
    expect(part!.shares).toEqual([{ id: "screenshare1", path: "screenshare1.mp4" }]);
  });

  it("is not a recording by itself: a prep folder without raw files is no episode", () => {
    expect(() => scan(listing(...podioOutputs("josh", prep)))).toThrow(/no recording found/);
  });

  it("lets the part folder win, a whole take at a time", () => {
    const [part] = scan(
      listing(
        ...raw,
        // Josh by hand without --keep-temp; Ian not by hand.
        "josh_prepped.mov",
        ...podioOutputs("josh", prep),
        ...podioOutputs("ian", prep),
      ),
    );
    // No words are borrowed from another run of podio: its delay may differ.
    expect(part!.takes.josh).toMatchObject({
      prepped: "josh_prepped.mov",
      transcript: null,
      manifest: null,
      analysis: null,
    });
    expect(part!.takes.ian.prepped).toBe("yarpod/prep/ian_prepped.mov");

    const [byHand] = scan(
      listing(...raw, ...podioOutputs("josh", ""), ...podioOutputs("josh", prep)),
    );
    expect(byHand!.takes.josh.prepped).toBe("josh_prepped.mov");
    expect(byHand!.takes.josh.transcript).toBe("kept/josh/josh_transcript.json");
  });

  it("does not take a half-written take for a finished one", () => {
    // podio writes under a hidden name and renames; an interrupted run leaves this.
    const [part] = scan(
      listing(
        ...raw,
        `${prep}.ian_prepped.mov`,
        `${prep}kept/ian/ian_transcript.json`,
        `${prep}kept/ian/audio_analysis.toml`,
      ),
    );
    expect(part!.takes.ian.prepped).toBeNull();
  });

  it("gives each part its own prep folder", () => {
    const parts = scan(
      listing(
        ...raw.map((name) => `pt1/${name}`),
        ...raw.map((name) => `pt2/${name}`),
        ...podioOutputs("josh", `pt2/${prep}`),
        ...podioOutputs("ian", `pt2/${prep}`),
      ),
    );
    expect(parts[0]!.takes.josh.prepped).toBeNull();
    expect(parts[1]!.takes.josh.prepped).toBe("pt2/yarpod/prep/josh_prepped.mov");
    expect(parts[1]!.takes.ian.analysis).toBe("pt2/yarpod/prep/kept/ian/audio_analysis.toml");
  });

  it("reads a prep folder outside a read-only episode folder, by its part id", () => {
    const outside = "../../.cache/yarpod/ep30-0123456789abcdef/prep/";
    const parts = scan(
      listing(
        ...raw.map((name) => `pt1/${name}`),
        ...raw.map((name) => `pt02/${name}`),
        ...podioOutputs("ian", `${outside}pt2/`),
      ),
    );
    expect(parts[0]!.takes.ian.prepped).toBeNull();
    expect(parts[1]!.takes.ian.prepped).toBe(`${outside}pt2/ian_prepped.mov`);
    expect(parts[1]!.takes.ian.transcript).toBe(`${outside}pt2/kept/ian/ian_transcript.json`);

    const [flat] = scan(listing(...raw, ...podioOutputs("josh", `${outside}pt1/`)));
    expect(flat!.takes.josh.prepped).toBe(`${outside}pt1/josh_prepped.mov`);
    expect(flat!.takes.josh.camera).toBe("josh.mp4");
  });

  it("refuses two prep folders that both prepared one take", () => {
    const files = listing(
      ...raw,
      ...podioOutputs("josh", prep),
      ...podioOutputs("josh", "../cache/prep/pt1/"),
    );
    expect(() => scan(files)).toThrow(/are both Josh's prepped take and differ/);
  });
});
