// Goal: Render & master refuses while a voice-over that plays in the show is
// not finalized, naming each decision as the owner knows it, and goes ahead
// otherwise; and `GET /api/peaks/file` gives the loudness of a file the
// timeline plays, measured once while the file does not change, and of no
// other file.
// Method: real HTTP over core's own `derive` and `parseDecisions`, so "plays"
// is what the show plays, and ingest's own measuring with the real ffmpeg on
// a WAV written here: a second of silence, then a second of a tone at half
// scale.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionError, derive, parseDecisions } from "../../src/core/index.ts";
import type { Decision, Media, Timeline, VoiceOver } from "../../src/core/types.ts";
import { filePeaksOf, type FilePeaks } from "../../src/ingest/index.ts";
import { FILE_PEAKS_WAITING_MAX, createFilePeaks, playsFile } from "../../src/server/file-peaks.ts";
import { notFinalized } from "../../src/server/voice.ts";
import {
  closing,
  episode,
  getJson,
  jobEnd,
  media,
  postJson,
  segment,
  show,
  slot,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const SAMPLE_RATE = 48_000;

/** A mono 16-bit WAV at 48 kHz: `silent` samples of nothing, then `loud` of a 1 kHz tone at half scale. */
function wav(silent: number, loud: number): Buffer {
  const data = Buffer.alloc((silent + loud) * 2);
  for (let n = 0; n < loud; n += 1) {
    const level = 0.5 * Math.sin((2 * Math.PI * 1000 * n) / SAMPLE_RATE);
    data.writeInt16LE(Math.round(level * 32767), (silent + n) * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(SAMPLE_RATE, 24);
  head.writeUInt32LE(SAMPLE_RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

function sound(path: string, frames: number): Media {
  return { path, frames, width: 0, height: 0, hasVideo: false, hasAudio: true };
}

function voiceOver(recorded: Media, finalized: Media | null = null): VoiceOver {
  return { recorded, finalized, range: { start: 0, end: recorded.frames }, offset: 8 };
}

interface Rig {
  readonly harness: Harness;
  /** How often a file's sound was measured, by path. */
  readonly measured: string[];
  /** A file in the episode's generated folder, which a slot may name. */
  readonly file: (name: string, content: Buffer | string) => Promise<string>;
  /** Replace the decisions that are there with these, as the browser would. */
  readonly put: (...decisions: Decision[]) => Promise<void>;
}

async function rig(): Promise<Rig> {
  const measured: string[] = [];
  const harness = await startServer({
    overrides: {
      derive,
      parseDecisions,
      DecisionError,
      filePeaksOf: (path) => {
        measured.push(path);
        return filePeaksOf(path);
      },
    },
  });
  open.push(harness);
  const folder = join(harness.stateDir, "generated");
  await mkdir(folder, { recursive: true });
  return {
    harness,
    measured,
    file: async (name, content) => {
      const path = join(folder, name);
      await writeFile(path, content);
      return path;
    },
    put: async (...decisions) => {
      const { body } = await getJson(`${harness.url}/api/state`);
      const { revision } = body as { revision: number };
      const changed = await postJson(`${harness.url}/api/decisions`, {
        revision,
        ops: decisions.map((decision) => ({ op: "put", decision })),
      });
      expect(changed).toMatchObject({ status: 200 });
    },
  };
}

describe("Render & master and voice-overs that are not finalized", () => {
  it("refuses with the names, renders once they are finalized, and ignores one that does not play", async () => {
    const { harness, file, put } = await rig();
    const video = media(await file("audit.mp4", "mp4"), 192);
    const line = sound(await file("line_prepped.wav", "wav"), 48);
    const done = sound(await file("line_final_prepped.wav", "wav"), 48);
    const audit = (finalized: Media | null) =>
      segment("seg-1", 30, "The Tax Audit!", {
        ...slot(video),
        voiceOver: voiceOver(line, finalized),
      });
    const end = (finalized: Media | null) =>
      closing({ ...slot(), voiceOver: voiceOver(line, finalized) });
    // A segment with no video plays nothing, so its voice-over is not heard.
    const silent = segment("seg-2", 60, "No Picture", { ...slot(), voiceOver: voiceOver(line) });
    await put(audit(null), silent, end(null));

    const refused = await postJson(`${harness.url}/api/render`, {});
    expect(refused).toEqual({
      status: 409,
      body: {
        error:
          'a voice-over that plays in the show is not finalized: the segment "The Tax Audit!", ' +
          "the closing. Finalize each, or remove it, and render again",
      },
    });
    expect(harness.calls.finals).toEqual([]);
    expect((await getJson(`${harness.url}/api/jobs`)).body).toEqual([]);

    // One of the two is not enough.
    await put(audit(done));
    const half = await postJson(`${harness.url}/api/render`, { master: true });
    expect(half.status).toBe(409);
    expect(half.body.error).toContain("is not finalized: the closing. Finalize");
    expect(harness.calls.finals).toEqual([]);

    await put(end(done));
    const started = await postJson(`${harness.url}/api/render`, {});
    expect(started).toEqual({ status: 200, body: { job: "render-1" } });
    expect((await jobEnd(harness, "render-1")).state).toBe("done");
    expect(harness.calls.finals).toHaveLength(1);
    // The one that does not play is still as it was recorded.
    const state = (await getJson(`${harness.url}/api/state`)).body as { decisions: Decision[] };
    expect(state.decisions.find((decision) => decision.id === "seg-2")).toEqual(silent);
  });

  it("names a segment without a title by its id, and each decision once", () => {
    const line = sound("/v/line_prepped.wav", 48);
    const decisions = [
      show(0, 100),
      segment("seg-1", 30, " ", { ...slot(media("/v/a.mp4", 96)), voiceOver: voiceOver(line) }),
    ];
    const timeline = derive(episode, parseDecisions(decisions, episode));
    expect(notFinalized(timeline, decisions)).toEqual(['the segment with id "seg-1"']);
    const twice = { ...timeline, sounds: [...timeline.sounds, ...timeline.sounds] };
    expect(notFinalized(twice, decisions)).toEqual(['the segment with id "seg-1"']);
  });
});

describe("the peaks of a file", () => {
  it("is asked only of a file that a sound other than the hosts' plays", () => {
    const line = sound("/v/line_prepped.wav", 48);
    const decisions = [
      show(0, 100),
      segment("seg-1", 30, "One", { ...slot(media("/v/a.mp4", 96)), voiceOver: voiceOver(line) }),
    ];
    const timeline = derive(episode, parseDecisions(decisions, episode));
    expect(playsFile(timeline, line.path)).toBe(true);
    expect(playsFile(timeline, episode.assets.transitionMusic.path)).toBe(true);
    expect(playsFile(timeline, episode.assets.opening.path)).toBe(true);
    expect(playsFile(timeline, "/v/a.mp4")).toBe(false);
    // A host's sound that came as a file is still a host's: `/api/peaks` draws it.
    const hosted = timeline.sounds.map((played) => ({ ...played, role: "host" as const }));
    expect(playsFile({ ...timeline, sounds: hosted }, line.path)).toBe(false);
  });

  it("holds the measurements that wait to a bound, and answers 503 to one past it", async () => {
    // Method: a measuring that ends only when the test says, over files that are there.
    const dir = await tempDir("peaks");
    const paths: string[] = [];
    for (let index = 0; index <= FILE_PEAKS_WAITING_MAX; index += 1) {
      paths.push(join(dir, `line-${index}.wav`));
      await writeFile(paths[index]!, "");
    }
    const timeline: Timeline = {
      frames: 10,
      shots: [],
      markers: [],
      sounds: paths.map((path) => ({
        out: { start: 0, end: 1 },
        source: { kind: "file", media: media(path, 1), start: 0 },
        gainDb: 0,
        role: "voiceOver",
        decision: null,
      })),
    };
    const started: string[] = [];
    let end: (peaks: FilePeaks) => void = () => undefined;
    const peaks = createFilePeaks((path) => {
      started.push(path);
      return new Promise<FilePeaks>((resolve) => {
        end = resolve;
      });
    });
    const measured: FilePeaks = { framesPerPeak: 1, peaks: [0] };
    // One more than may wait, asked at once. Which one comes last is the file system's to say.
    const asked = paths.map((path) => peaks.of(timeline, path));
    const refused = await Promise.race(
      asked.map((answer, index) =>
        answer.then(
          () => new Promise<never>(() => undefined),
          (error: unknown) => ({ index, error }),
        ),
      ),
    );
    expect(refused.error).toMatchObject({
      status: 503,
      message: expect.stringContaining(`${FILE_PEAKS_WAITING_MAX} files are waiting`),
    });
    const accepted = asked.filter((_, index) => index !== refused.index);
    // A file that is waiting already is joined, not refused and not counted twice.
    const joined = peaks.of(timeline, paths[refused.index === 0 ? 1 : 0]!);

    // One ends, and there is room for the one refused.
    await expect.poll(() => started.length).toBe(1);
    end(measured);
    expect(await asked[paths.indexOf(started[0]!)]).toEqual(measured);
    const again = peaks.of(timeline, paths[refused.index]!);
    for (let count = 2; count <= paths.length; count += 1) {
      await expect.poll(() => started.length).toBe(count);
      end(measured);
    }
    expect(await Promise.all([...accepted, joined, again])).toHaveLength(paths.length + 1);
    // Each file was measured once, and the refused request's only when it was asked again.
    expect(started.at(-1)).toBe(paths[refused.index]);
    expect([...started].sort()).toEqual([...paths].sort());
  });

  const peaksUrl = (harness: Harness, path: string) =>
    `${harness.url}/api/peaks/file?path=${encodeURIComponent(path)}`;

  it("gives a value a frame for a file the timeline plays, measured once until it changes", async () => {
    const { harness, file, put, measured } = await rig();
    const video = media(await file("audit.mp4", "mp4"), 192);
    const path = await file("line_prepped.wav", wav(SAMPLE_RATE, SAMPLE_RATE));
    await put(
      segment("seg-1", 30, "The Tax Audit!", {
        ...slot(video),
        voiceOver: voiceOver(sound(path, 48)),
      }),
    );

    const [first, second] = await Promise.all([
      getJson(peaksUrl(harness, path)),
      getJson(peaksUrl(harness, path)),
    ]);
    expect(first.status).toBe(200);
    const { framesPerPeak, peaks } = first.body as { framesPerPeak: number; peaks: number[] };
    expect(framesPerPeak).toBe(1);
    expect(peaks).toHaveLength(48);
    // Silence for a second, but for what the resampler rings into its last frame; then the tone.
    expect(Math.max(...peaks.slice(0, 23))).toBe(0);
    expect(peaks[23]).toBeLessThan(0.1);
    for (const level of peaks.slice(24)) expect(level).toBeCloseTo(0.5, 1);
    expect(second).toEqual(first);
    expect(await getJson(peaksUrl(harness, path))).toEqual(first);
    expect(measured).toEqual([path]);

    // The file changes on disk: half the length, and loud from the start.
    await writeFile(path, wav(0, SAMPLE_RATE / 2));
    const changed = await getJson(peaksUrl(harness, path));
    const after = (changed.body as { peaks: number[] }).peaks;
    expect(after).toHaveLength(12);
    expect(after[0]).toBeCloseTo(0.5, 1);
    expect(measured).toEqual([path, path]);
  });

  it("answers 404 for a file no sound of the timeline plays", async () => {
    const { harness, file, put, measured } = await rig();
    const video = media(await file("audit.mp4", "mp4"), 192);
    const path = await file("line_prepped.wav", wav(0, SAMPLE_RATE));
    const unheard = await file("unheard_prepped.wav", wav(0, SAMPLE_RATE));
    await put(
      segment("seg-1", 30, "The Tax Audit!", {
        ...slot(video),
        voiceOver: voiceOver(sound(path, 24)),
      }),
      // No video: the segment plays nothing, and its voice-over is on no lane.
      segment("seg-2", 60, "No Picture", { ...slot(), voiceOver: voiceOver(sound(unheard, 24)) }),
    );
    expect((await getJson(peaksUrl(harness, path))).status).toBe(200);

    for (const other of [
      unheard,
      video.path,
      join(harness.stateDir, "decisions.json"),
      "/etc/passwd",
      episode.parts[0]!.takes.josh.media.path,
      `${path}/../line_prepped.wav`,
    ]) {
      const refused = await getJson(peaksUrl(harness, other));
      expect(refused).toEqual({
        status: 404,
        body: {
          error: `no sound of the timeline, other than the hosts', plays ${JSON.stringify(other)}`,
        },
      });
    }
    // The music plays under the bumper, and this episode's is nowhere on disk.
    const missing = await getJson(peaksUrl(harness, episode.assets.transitionMusic.path));
    expect(missing.status).toBe(404);
    expect((missing.body as { error: string }).error).toContain("the file is not there");
    expect((await getJson(`${harness.url}/api/peaks/file`)).status).toBe(400);
    expect((await postJson(peaksUrl(harness, path), {})).status).toBe(405);
    expect(measured).toEqual([path]);
  });
});
