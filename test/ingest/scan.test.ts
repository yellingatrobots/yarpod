// Goal: every file of an episode folder gets the right job, whatever the layout and naming.
// Method: listings written by hand, as the folders on disk look; no disk.
import { describe, expect, it } from "vitest";
import { ScanError, filesOf, scan, type ListedFile } from "../../src/ingest/scan.ts";

let nextSize = 1000;
/** A listing in which no two files are duplicates unless given the same size and digest. */
function listing(...paths: string[]): ListedFile[] {
  return paths.map((path) => ({ path, size: nextSize++, digest: null }));
}

const raw = ["josh.mp4", "josh.wav", "ian.mp4", "ian.wav"];
const prepared = [
  ...raw,
  "josh_prepped.mov",
  "ian_prepped.mov",
  "kept/josh/josh_transcript.json",
  "kept/josh/josh_manifest.json",
  "kept/josh/audio_analysis.toml",
  "kept/josh/josh_cleaned.wav",
  "kept/ian/ian_transcript.json",
  "kept/ian/ian_manifest.json",
  "kept/ian/audio_analysis.toml",
];

describe("scan", () => {
  it("reads a flat, prepared folder as one part", () => {
    const parts = scan(listing(...prepared, "prep.stdout", "sample_turns.md"));
    expect(parts).toHaveLength(1);
    expect(parts[0]).toEqual({
      id: "pt1",
      dir: "",
      takes: {
        josh: {
          camera: "josh.mp4",
          sound: "josh.wav",
          prepped: "josh_prepped.mov",
          transcript: "kept/josh/josh_transcript.json",
          manifest: "kept/josh/josh_manifest.json",
          analysis: "kept/josh/audio_analysis.toml",
        },
        ian: {
          camera: "ian.mp4",
          sound: "ian.wav",
          prepped: "ian_prepped.mov",
          transcript: "kept/ian/ian_transcript.json",
          manifest: "kept/ian/ian_manifest.json",
          analysis: "kept/ian/audio_analysis.toml",
        },
      },
      shares: [],
    });
  });

  it("names only the files with a job", () => {
    const [part] = scan(listing(...prepared, "prep.stdout"));
    expect(filesOf(part!).toSorted()).toEqual(
      prepared.filter((path) => path !== "kept/josh/josh_cleaned.wav").toSorted(),
    );
  });

  it("reads a raw folder: no prepped take, no podio files", () => {
    const [part] = scan(listing(...raw));
    expect(part!.takes.josh).toEqual({
      camera: "josh.mp4",
      sound: "josh.wav",
      prepped: null,
      transcript: null,
      manifest: null,
      analysis: null,
    });
  });

  it("puts parts in number order, each with its own files", () => {
    const parts = scan(
      listing(
        ...raw.map((path) => `pt10/${path}`),
        ...raw.map((path) => `pt2/${path}`),
        ...prepared.map((path) => `pt1/${path}`),
        "pt2/screenshare1.mp4",
        "notes.txt",
      ),
    );
    expect(parts.map((part) => part.id)).toEqual(["pt1", "pt2", "pt10"]);
    expect(parts.map((part) => part.dir)).toEqual(["pt1", "pt2", "pt10"]);
    expect(parts[0]!.takes.ian.transcript).toBe("pt1/kept/ian/ian_transcript.json");
    expect(parts[1]!.takes.josh.camera).toBe("pt2/josh.mp4");
    expect(parts[1]!.takes.josh.prepped).toBeNull();
    expect(parts[0]!.shares).toEqual([]);
    expect(parts[1]!.shares).toEqual([{ id: "screenshare1", path: "pt2/screenshare1.mp4" }]);
  });

  it("takes foz for Ian, file by file", () => {
    // ep30/pt1 as recorded: the camera is foz, the sound is ian.
    const [part] = scan(listing("josh.mp4", "josh.wav", "foz.mp4", "ian.wav"));
    expect(part!.takes.ian.camera).toBe("foz.mp4");
    expect(part!.takes.ian.sound).toBe("ian.wav");

    const [prepped] = scan(
      listing(...raw.slice(0, 2), "foz.mp4", "foz_prepped.mov", "kept/foz/foz_transcript.json"),
    );
    expect(prepped!.takes.ian.prepped).toBe("foz_prepped.mov");
    expect(prepped!.takes.ian.transcript).toBe("kept/foz/foz_transcript.json");
  });

  it("refuses two different files for one job", () => {
    expect(() => scan(listing(...raw, "foz.mp4"))).toThrow(/foz\.mp4 and ian\.mp4.*Ian's camera/);
  });

  it("counts exact duplicates once", () => {
    const copy = { size: 96757883, digest: "same" };
    const parts = scan([
      ...listing("josh.mp4", "josh.wav", "screenshare2.mp4", "screenshare10.mp4"),
      { path: "screenshare-b9101267-2-CFR (1).mp4", ...copy },
      { path: "screenshare-b9101267-2-CFR.mp4", ...copy },
      { path: "foz.mp4", size: 5, digest: "camera" },
      { path: "ian.mp4", size: 5, digest: "camera" },
    ]);
    // One of the two copies, under the shorter name; 2 before 10.
    expect(parts[0]!.shares.map((share) => share.id)).toEqual([
      "screenshare-b9101267-2-CFR",
      "screenshare2",
      "screenshare10",
    ]);
    expect(parts[0]!.takes.ian.camera).toBe("foz.mp4");
  });

  it("keeps files of one size that differ", () => {
    const [part] = scan([
      ...listing(...raw),
      { path: "screenshare1.mp4", size: 7, digest: "one" },
      { path: "screenshare2.mp4", size: 7, digest: "two" },
    ]);
    expect(part!.shares).toHaveLength(2);
  });

  it("names the part and the host when a host is missing", () => {
    const files = listing(...raw.map((path) => `pt1/${path}`), "pt2/josh.mp4", "pt2/josh.wav");
    expect(() => scan(files)).toThrow(ScanError);
    expect(() => scan(files)).toThrow(/pt2 is missing Ian/);
    expect(() => scan(listing("ian.mp4", "ian.wav"))).toThrow(/pt1 is missing Josh/);
    // Sound alone is not a take: there is no picture to show.
    expect(() => scan(listing("josh.mp4", "ian.wav"))).toThrow(/pt1 is missing Ian/);
  });

  it("refuses a folder that is flat and in parts at once, and one with no recording", () => {
    expect(() => scan(listing(...raw, "pt1/josh.mp4"))).toThrow(/flat or in parts/);
    expect(() => scan(listing("notes.txt"))).toThrow(/no recording found/);
    expect(() => scan(listing("pt1/josh.mp4", "pt01/ian.mp4"))).toThrow(/both part 1/);
  });
});
