import { listFolder } from "../../src/ingest/episode.ts";
import { scan, filesOf } from "../../src/ingest/scan.ts";
import { audioDelayFramesOf, bleepsOfManifest, wordsOfTranscript } from "../../src/ingest/podio.ts";
import { compare, random, real, report } from "./run.ts";
const pick = random(9282);
const camera = (who: string, key: number) =>
  `riverside_${who}_raw-video-cfr_yelling at robots_${key}.mp4`;
const audio = (who: string, key: number) => `riverside_${who}_raw-audio_${key}.wav`;
const names = [
  "josh.mp4",
  "foz.mp4",
  "ian.wav",
  "ian.mp4",
  "JOSH_prepped.MOV",
  "kept/josh/josh_manifest.json",
  "kept/foz/foz_transcript.json",
  "yarpod/prep/ian_prepped.mov",
  "screenshare10.mp4",
  "screenshare2.mp4",
  "screenshare-a.mp4",
  "screenshare_3.mp4",
  "screenshare3.mp4",
  "screenshare (3).mp4",
  "josh-44dcfec4-e721-4fc3-b52a-1.mp4",
  camera("josh", 10),
  camera("josh", 2),
  audio("josh", 2),
  audio("josh", 10),
  camera("foz", 22),
  "unused.txt",
];
for (let n = 0; n < 115; n++) {
  const dirs = n % 3 ? [""] : ["pt10/", "PT02/"];
  const paths = dirs.flatMap((dir) =>
    [...names.filter(() => pick(4) === 0), ...(n % 2 ? ["josh.mp4", "ian.mp4"] : [])].map(
      (name) => dir + name,
    ),
  );
  if (n % 7 === 0) paths.push("../other/prep/pt1/josh_prepped.mov");
  if (n % 11 === 0) paths.push("pt2/ian.mp4");
  if (n % 13 === 0) paths.push(camera("guest", 4));
  const files = paths.map((path) => ({ path, size: pick(5), digest: pick(3) ? null : "same" }));
  compare({ op: "ingestScan", files }, () => scan(files));
  const delay = pick(30) - 15,
    where = "audio_analysis.toml";
  const analysis = [
    `  audio_delay_frames = ${delay}\r\n`,
    `audio_delay_frames=${delay}.25`,
    `audio_delay_frames = 1 # trailing`,
    `audio_delay_frames = 0\naudio_delay_frames = 1`,
  ][pick(4)]!;
  compare({ op: "ingestDelay", analysis, where }, () => audioDelayFramesOf(analysis, where));
  const entries = Array.from({ length: pick(12) }, (_, i) => ({
    text: `word ${i}`,
    term: "x",
    start: i / 7,
    end: (i + pick(4)) / 7,
    confidence: pick(100) / 100,
  }));
  const value = { version: pick(12) ? 1 : 2, words: entries, spans: entries };
  compare({ op: "ingestWords", value, delay, where }, () => wordsOfTranscript(value, delay, where));
  compare({ op: "ingestBleeps", value, delay, where }, () => bleepsOfManifest(value, delay, where));
}
for (const n of [29, 30, 31]) {
  const { episode } = real(n);
  const files = await listFolder(
    n === 31 ? `${process.env.HOME}/sbox/yellingatrobots/ep31` : episode.dir,
  );
  compare({ op: "ingestScan", files }, () => scan(files));
  for (const part of scan(files)) compare({ op: "ingestFiles", part }, () => filesOf(part));
  for (const part of episode.parts)
    for (const take of Object.values(part.takes)) {
      const value = { version: 1, words: take.words, spans: take.bleeps };
      const where = episode.dir,
        delay = -4;
      compare({ op: "ingestWords", value, delay, where }, () =>
        wordsOfTranscript(value, delay, where),
      );
      compare({ op: "ingestBleeps", value, delay, where }, () =>
        bleepsOfManifest(value, delay, where),
      );
    }
}
report("scan + podio times");
