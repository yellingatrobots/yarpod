// A stand-in browser for the player and the listening passes: a video element
// that goes where it is told, a Media Source that accepts every chunk, and a
// server that answers chunk and without-cut requests. Playback is advanced by
// hand: set the playhead, then tick.
import { defaultCutAudio } from "../../src/core/defaults.ts";
import { PREFERENCES_DEFAULT, type Preferences } from "../../src/core/editor.ts";
import { vi } from "vitest";
import { frameToSeconds, range, type Frame } from "../../src/core/time.ts";
import type { CutDecision, Decision, Shot } from "../../src/core/types.ts";
import { listening } from "../../src/ui/listening.ts";
import { player } from "../../src/ui/player.ts";
import type { State } from "../../src/ui/timeline.ts";

export const cut: CutDecision = {
  id: "removed",
  kind: "cut",
  origin: "user",
  reason: "",
  certainty: "certain",
  audio: defaultCutAudio(),
  cover: { before: { host: "josh", frames: 110 }, after: { host: "ian", frames: 96 } },
  range: range(1000, 1150),
};
function hosts(start: number, end: number, source: number): Shot {
  return {
    out: range(start, end),
    decision: null,
    source: { kind: "hosts", start: source, part: "b", layout: { kind: "twoUp" } },
  };
}
const episode: State["episode"] = {
  number: 29,
  frames: 1500,
  parts: [{ id: "b", offset: 500, frames: 1000, claps: [], shares: [], bleeps: [] }],
};
/** The finished show: 400 frames with the cut's 150 taken out at frame 100. */
export const show: State = {
  revision: 1,
  undo: {},
  decisions: [cut],
  episode,
  timeline: {
    frames: 250,
    sounds: [],
    markers: [{ decision: cut.id, kind: "cut", out: 100 }],
    shots: [hosts(0, 100, 400), hosts(100, 250, 650)],
  },
};
/** What the server plays when the cut is put back. */
export const restored: State["timeline"] = {
  frames: 400,
  sounds: [],
  markers: [],
  shots: [hosts(0, 100, 400), hosts(100, 250, 500), hosts(250, 400, 650)],
};

class Buffer {
  onupdateend = () => {};
  onerror = () => {};
  appendWindowStart = 0;
  appendWindowEnd = 0;
  timestampOffset = 0;
  appendBuffer() {
    queueMicrotask(() => this.onupdateend());
  }
  remove() {
    queueMicrotask(() => this.onupdateend());
  }
}
class Source {
  static isTypeSupported = () => true;
  readyState = "open";
  duration = 0;
  addEventListener(_type: string, opened: () => void) {
    queueMicrotask(opened);
  }
  addSourceBuffer = () => new Buffer();
  endOfStream() {}
}

export async function stage(preferences: Partial<Preferences> = {}) {
  const events = new EventTarget();
  const video = {
    muted: false,
    currentTime: 0,
    playbackRate: 1,
    ended: false,
    paused: true,
    poster: "",
    src: "",
    pause() {
      this.paused = true;
    },
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  const world = {
    state: show,
    selected: show.decisions[0] as Decision,
    notes: [] as string[],
    problems: [] as string[],
    draws: 0,
    ended: 0,
  };
  vi.stubGlobal("MediaSource", Source);
  vi.stubGlobal("document", { querySelectorAll: () => [] });
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true,
    arrayBuffer: async () => new TextEncoder().encode(url).buffer,
    json: async () => {
      if (!url.startsWith("/api/without/")) throw Error(`Unexpected request: ${url}`);
      return { revision: world.state.revision, timeline: restored };
    },
  }));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:stage");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
  const preview = player(video as unknown as HTMLVideoElement, show, (problem) =>
    world.problems.push(problem),
  );
  const hearing = listening(preview, {
    show: () => world.state,
    selected: () => world.selected,
    changed: () => world.draws++,
    ended: () => world.ended++,
    notify: (note) => world.notes.push(note),
    places: { preferences: { ...PREFERENCES_DEFAULT, ...preferences }, prefer() {} },
  });
  /** Let every request and buffer update in flight finish. */
  const settle = () => new Promise<void>((done) => setTimeout(done, 0));
  /** Play on to this frame, as the browser would, and let the player see it. */
  async function reach(frame: Frame) {
    video.currentTime = frameToSeconds(frame);
    preview.tick(0);
    await settle();
  }
  /** An accepted change: the same cut, one revision on. */
  function change(next: Partial<CutDecision> = {}) {
    const selected = { ...cut, ...next };
    world.state = { ...world.state, revision: world.state.revision + 1, decisions: [selected] };
    world.selected = selected;
    return selected;
  }
  await settle();
  return { video, world, preview, hearing, settle, reach, change };
}
