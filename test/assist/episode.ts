import type { Episode, HostId, Media, Take } from "../../src/core/types.ts";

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
  const take = (host: HostId): Take => ({ host, media, words: [], bleeps: [], away: [] });
  return {
    number: 29,
    dir: "/episodes/ep29",
    frames,
    assets: { opening: media, codingOpening: null, closing: media, transitionMusic: media },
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
