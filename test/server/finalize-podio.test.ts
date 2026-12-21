// Goal: what Finalize rests on holds for the podio installed here: prepared
// under a second name with bleeping, a recording comes back with its length
// to the sample, beside it, with a manifest where yarpod reads it.
// Method: the real `openVoice().finalize` on four seconds cut from episode
// 29's Josh track into scratch. Nothing is recorded and nothing in the
// library is written. Skipped, with a message, when podio or the media is
// absent. A podio that is installed and does not answer `--version` is not
// absent: the suite runs and fails.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { finalizePathsOf, openVoice } from "../../src/server/voice.ts";

const library = process.env.YELLING_AT_ROBOTS_LIBRARY ?? "/home/jshlyd/sbox/yellingatrobots";
const source = join(library, "ep29", "josh.wav");
const SECONDS = 4;

/** What `podio --version` failed with, or null when it answered. */
function versionFault(): Error | null {
  try {
    execFileSync("podio", ["--version"], { timeout: 30_000, stdio: "ignore" });
    return null;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}
const fault = versionFault();
/** No such program: the one failure that means podio is not installed. */
const installed = !(fault !== null && "code" in fault && fault.code === "ENOENT");

function absent(): string | null {
  if (!existsSync(source)) return `: skipped, ${source} is absent`;
  if (!installed) return ": skipped, podio is not installed";
  return null;
}
const why = absent();

/** The length of a file's sound in samples, as ffprobe counts them. */
function samplesOf(path: string): number {
  const args = ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration_ts"];
  const printed = execFileSync("ffprobe", [...args, "-of", "csv=p=0", path], { timeout: 30_000 });
  return Number(printed.toString("utf8").trim());
}

let dir = "";
afterAll(async () => {
  if (dir !== "") await rm(dir, { recursive: true, force: true });
});

describe.skipIf(why !== null)(`finalize on the real podio${why ?? ""}`, () => {
  it("has a podio that answers --version", () => {
    if (fault !== null) {
      throw new Error(`podio is installed, and \`podio --version\` failed: ${fault.message}`, {
        cause: fault,
      });
    }
  });

  it("gives a file of the recording's length, to the sample, and a manifest", async () => {
    dir = await mkdtemp(join(tmpdir(), "yarpod-finalize-"));
    const raw = join(dir, "line.wav");
    execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-ss",
        "120",
        "-t",
        String(SECONDS),
        "-i",
        source,
        "-c:a",
        "pcm_s24le",
        raw,
      ],
      { timeout: 60_000 },
    );
    const voice = openVoice();
    const finished = await voice.finalize(raw);

    const paths = finalizePathsOf(raw, 1);
    expect(finished.file).toBe(join(dir, "line_final_1_prepped.wav"));
    expect(samplesOf(raw)).toBe(SECONDS * 48_000);
    expect(samplesOf(finished.file)).toBe(samplesOf(raw));
    expect((await voice.measure(finished.file)).frames).toBe(SECONDS * 24);
    // The recording itself is as it was, under both names.
    expect(await readFile(paths.second)).toEqual(await readFile(raw));
    const manifest = JSON.parse(await readFile(paths.manifest, "utf8")) as { spans: unknown[] };
    expect(finished.bleeps).toBe(manifest.spans.length);
  }, 180_000);
});
