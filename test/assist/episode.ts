import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { frameToSeconds, secondsToFrame } from "../../src/core/time.ts";
import type { Episode, HostId, Media, Take, Word } from "../../src/core/types.ts";

export const episode29Dir = join(homedir(), ".cache/yarpod/research/ep29-prep");

// Stand-in: assist only reads word times, claps and the source clock.
export function episode(frames = 2400): Episode {
  const media: Media = {
    path: "/unused",
    frames,
    width: 1280,
    height: 720,
    hasAudio: true,
    hasVideo: true,
  };
  const take = (host: HostId): Take => ({ host, media, words: [], bleeps: [] });
  return {
    number: 29,
    dir: episode29Dir,
    frames,
    assets: { opening: media, closing: media, transitionMusic: media },
    parts: [
      {
        id: "one",
        offset: 0,
        frames,
        takes: { josh: take("josh"), ian: take("ian") },
        shares: [],
        claps: [],
      },
    ],
  };
}

async function prepared(take: Take, delayFrames: number): Promise<Take> {
  const host = take.host;
  const path = join(episode29Dir, "kept", host, `${host}_transcript.json`);
  const transcript: { words: Word[] } = JSON.parse(await readFile(path, "utf8"));
  const delay = frameToSeconds(delayFrames);
  return {
    ...take,
    media: {
      ...take.media,
      path: join(episode29Dir, `${host}_prepped.mov`),
      frames: host === "josh" ? 85944 : 85941,
    },
    words: transcript.words.map(({ text, start, end, confidence }) => ({
      text,
      start: start + delay,
      end: end + delay,
      confidence,
    })),
  };
}

export async function episode29(): Promise<Episode> {
  const source = episode(85941); // Shorter prepped video, measured by ffprobe.
  const part = source.parts[0]!;
  const josh = await prepared(part.takes.josh, 4);
  const ian = await prepared(part.takes.ian, 0);
  const claps = [14.66, 543.634, 2173.576, 3561.025].map(secondsToFrame);
  return { ...source, parts: [{ ...part, takes: { josh, ian }, claps }] };
}
