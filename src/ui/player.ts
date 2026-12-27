import { CHUNK_FRAMES } from "../core/rules.ts";
import { FRAME_RATE, frameToSeconds, type Frame, type Range } from "../core/time.ts";
import { request, withoutPath } from "./api.ts";
import { frameSound, type LoadedChunk } from "./scrub.ts";
import { chunkKey, reposition, type State, type Track } from "./timeline.ts";

type Screen = State & { without?: string };

const codecs = { video: 'video/mp4; codecs="avc1.64001f"', audio: 'audio/mp4; codecs="flac"' };
const tracks: Track[] = ["video", "audio"];
// The current chunk plus six seconds ahead; keep another 16 s either way for looping.
const ahead = 4;
const keep = 8;
const seconds = frameToSeconds(CHUNK_FRAMES);
function update(buffer: SourceBuffer, action: () => void) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Media Source update timed out")), 10000);
    buffer.onupdateend = () => {
      clearTimeout(timer);
      resolve();
    };
    buffer.onerror = () => reject(Error("Media Source rejected the preview chunk"));
    action();
  });
}

export function player(video: HTMLVideoElement, initial: State, report: (message: string) => void) {
  let state: Screen = initial;
  let target: Frame | null = 0;
  let rate = 0;
  let pass: Range | null = null;
  let looping = false;
  /** Set while a pass is being fetched. Every stop takes it away, and that pass does not start. */
  let awaited: object | null = null;
  let reverseStamp = 0;
  let media: MediaSource | undefined;
  let buffers: Record<Track, SourceBuffer> | undefined;
  const loaded: Record<Track, Map<number, LoadedChunk>> = { video: new Map(), audio: new Map() };
  const sound = frameSound(video, report);
  let busy = false,
    dirty = false,
    failed = false;
  let controller = new AbortController();

  function clamp(frame: Frame) {
    return Math.max(0, Math.min(frame, state.timeline.frames - 1));
  }
  // currentTime may be rounded down by a few microseconds at a frame boundary.
  function frame() {
    return target ?? clamp(Math.floor(video.currentTime * FRAME_RATE + 0.0001));
  }
  function pause() {
    sound.stop();
    rate = 0;
    awaited = null;
    video.pause();
  }
  function fail(error: unknown) {
    pause();
    failed = true;
    report(error instanceof Error ? error.message : String(error));
  }
  function resume() {
    video.playbackRate = rate;
    video.play().catch((error) => {
      if (error.name !== "AbortError") fail(error);
    });
  }
  function play(speed = 1) {
    sound.stop();
    if (failed) return;
    if (speed < 0) {
      video.pause();
      reverseStamp = performance.now();
      setLoop(null);
    } else if (pass && (frame() < pass.start || frame() >= pass.end - 1)) position(pass.start);
    else if (frame() === state.timeline.frames - 1) position(0);
    rate = speed;
    if (speed > 0 && target === null) resume();
    pump();
  }
  function position(out: Frame) {
    target = clamp(out);
    video.pause();
    if (failed) {
      video.poster = state.without ? "" : `/api/frame?out=${target}&width=960`;
      return;
    }
    pump();
  }
  function setLoop(span: Range | null) {
    pass = span;
    looping = span !== null;
  }
  function seek(out: Frame, span: Range | null = null) {
    pause();
    looping = false;
    pass = span;
    position(out);
  }

  function scrub() {
    if (failed) return;
    const out = frame();
    const n = Math.floor(out / CHUNK_FRAMES);
    void sound.step(chunkKey(state.timeline, "audio", n), out % CHUNK_FRAMES, loaded.audio.get(n));
  }

  async function prune(track: Track, near: number, snapshot: State) {
    const buffer = buffers![track];
    for (const [n, { key }] of loaded[track]) {
      if (
        Math.abs(n - near) <= keep &&
        n * CHUNK_FRAMES < snapshot.timeline.frames &&
        key === chunkKey(snapshot.timeline, track, n)
      )
        continue;
      await update(buffer, () => buffer.remove(n * seconds, (n + 1) * seconds));
      loaded[track].delete(n);
    }
  }
  function remember(track: Track, n: number, snapshot: Screen, bytes: ArrayBuffer) {
    const key = chunkKey(snapshot.timeline, track, n);
    const chunk = { key, audio: track === "audio" ? bytes : null };
    loaded[track].set(n, chunk);
    sound.ready(chunk);
  }
  async function append(track: Track, n: number, snapshot: Screen) {
    if (loaded[track].has(n)) return;
    const { signal } = controller;
    const base = snapshot.without ? withoutPath(snapshot.without) : "/api";
    const url = `${base}/chunk/${track}/${n}?rev=${snapshot.revision}`;
    let bytes: ArrayBuffer;
    try {
      bytes = await (await request(url, { signal })).arrayBuffer();
    } catch (error) {
      // Let the other track finish appending before another pass touches its buffer.
      if (snapshot !== state && signal.aborted && signal.reason.name === "AbortError") return;
      throw error;
    }
    if (snapshot !== state) return;
    const buffer = buffers![track];
    const start = n * seconds;
    await update(buffer, () => {
      buffer.appendWindowStart = 0;
      buffer.appendWindowEnd = start + seconds;
      buffer.appendWindowStart = start;
      buffer.timestampOffset = start;
      buffer.appendBuffer(bytes);
    });
    remember(track, n, snapshot, bytes);
  }

  // At most one pair in flight. A revision or a seek during an await schedules a fresh pass.
  async function fill(snapshot: State) {
    const first = Math.floor(frame() / CHUNK_FRAMES);
    await Promise.all(tracks.map((track) => prune(track, first, snapshot)));
    if (snapshot !== state) return;
    const duration = frameToSeconds(state.timeline.frames);
    if (media?.readyState === "open" && media.duration !== duration) media.duration = duration;
    for (let i = 0; i < ahead; i++) {
      const n = first + (rate < 0 ? -i : i);
      if (n < 0 || n * CHUNK_FRAMES >= snapshot.timeline.frames) break;
      await Promise.all(tracks.map((track) => append(track, n, snapshot)));
      if (snapshot !== state || Math.floor(frame() / CHUNK_FRAMES) !== first) return;
      // The decoder otherwise waits for another sample when seeking to the last frame.
      if ((n + 1) * CHUNK_FRAMES >= snapshot.timeline.frames && media?.readyState === "open") {
        media.endOfStream();
      }
      if (i === 0 && target !== null) {
        video.currentTime = frameToSeconds(target);
        target = null;
        if (rate > 0) resume();
      }
    }
  }
  function pump() {
    if (!buffers || failed) return;
    if (busy) {
      dirty = true;
      return;
    }
    busy = true;
    dirty = false;
    const snapshot = state;
    fill(snapshot)
      .catch(fail)
      .finally(() => {
        busy = false;
        if (dirty) pump();
      });
  }
  function replace(next: State, without?: string) {
    sound.stop();
    const out = frame();
    const moved = reposition(state, next, out);
    const n = Math.floor(out / CHUNK_FRAMES);
    const changed =
      out !== moved ||
      tracks.some(
        (track) => chunkKey(state.timeline, track, n) !== chunkKey(next.timeline, track, n),
      );
    state = { ...next, without };
    controller.abort();
    controller = new AbortController();
    if (changed) position(moved);
    else pump();
  }
  function tick(stamp: number) {
    if (!rate || target !== null) return;
    if (rate < 0) {
      // Browsers cannot play backwards. Shuttle by silent seeks at most 12 times/s.
      if (stamp - reverseStamp < 1000 / 12) return;
      const previous = frame();
      position(previous + Math.round((rate * (stamp - reverseStamp) * FRAME_RATE) / 1000));
      reverseStamp = stamp;
      if (frame() === 0) pause();
    } else if (pass && (video.ended || video.currentTime * FRAME_RATE >= pass.end)) {
      if (looping) position(pass.start);
      else {
        pause();
        position(pass.end - 1);
      }
    } else if (video.ended) pause();
  }
  function open() {
    if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(codecs.audio)) {
      fail(
        "Preview unavailable: this browser cannot play FLAC in MP4 through Media Source. Try Chromium.",
      );
    } else if (!MediaSource.isTypeSupported(codecs.video))
      fail("Preview unavailable: H.264 in MP4 is not supported.");
    if (failed) {
      position(0);
      return;
    }
    const source = (media = new MediaSource());
    const url = URL.createObjectURL(source);
    source.addEventListener(
      "sourceopen",
      () => {
        URL.revokeObjectURL(url);
        try {
          source.duration = frameToSeconds(state.timeline.frames);
          buffers = {
            video: source.addSourceBuffer(codecs.video),
            audio: source.addSourceBuffer(codecs.audio),
          };
          pump();
        } catch (error) {
          fail(error);
        }
      },
      { once: true },
    );
    video.addEventListener("timeupdate", pump);
    video.addEventListener("error", () =>
      fail(video.error?.message || "Cannot decode H.264 and FLAC in MP4"),
    );
    video.src = url;
  }
  open();
  return {
    frame,
    replace,
    tick,
    seek,
    scrub,
    pause,
    play,
    get rate() {
      return rate;
    },
    get state() {
      return state;
    },
    get looping() {
      return looping;
    },
    setLoop,
    stopRepeating() {
      looping = false;
    },
    toggle() {
      // A pass that is on its way counts as playing: Space stops it too.
      if (rate || awaited) pause();
      else play();
    },
    /**
     * Stop, to wait for a pass that is being fetched. The answer says whether that pass
     * may still start: not after a pause, a seek or any other stop, and not once another
     * pass is awaited.
     */
    standBy() {
      pause();
      const mine = (awaited = {});
      return () => awaited === mine;
    },
    /** The pass that was awaited is here, or will not come. */
    standDown() {
      awaited = null;
    },
    audition(span: Range, repeat: boolean, stop = false) {
      seek(span.start);
      if (repeat || stop) pass = span;
      looping = repeat;
      play();
    },
  };
}
