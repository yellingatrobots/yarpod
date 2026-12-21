import { frameToSeconds, type Frame } from "../core/time.ts";
import { errorText } from "./view.ts";

export interface LoadedChunk {
  key: string;
  audio: ArrayBuffer | null;
}

/** A step can arrive before its preview chunk, during decode, or while the last step sounds. */
export function frameSound(video: HTMLVideoElement, report: (message: string) => void) {
  let context: AudioContext | undefined;
  let current: { key: string; resolve: (bytes: ArrayBuffer | null) => void } | undefined;
  let decoded: { bytes: ArrayBuffer; buffer: Promise<AudioBuffer> } | undefined;
  let source: AudioBufferSourceNode | undefined;
  let reported = false;

  function stop() {
    current?.resolve(null);
    current = undefined;
    source?.stop();
    source = undefined;
  }
  video.addEventListener("volumechange", () => {
    if (video.muted) stop();
  });

  function ready(chunk: LoadedChunk) {
    if (chunk.audio && current?.key === chunk.key) current.resolve(chunk.audio);
  }
  function decode(audio: AudioContext, bytes: ArrayBuffer) {
    if (decoded?.bytes === bytes) return decoded.buffer;
    // decodeAudioData takes ownership of its input. Keep the preview bytes for later steps.
    const buffer = audio.decodeAudioData(bytes.slice(0));
    decoded = { bytes, buffer };
    return buffer.catch((error) => {
      if (decoded?.buffer === buffer) decoded = undefined;
      throw error;
    });
  }
  async function step(key: string, offset: Frame, loaded: LoadedChunk | undefined) {
    stop();
    if (video.muted) return;
    const data = Promise.withResolvers<ArrayBuffer | null>();
    const request = { key, resolve: data.resolve };
    current = request;
    if (loaded) ready(loaded);
    try {
      // Resume during the key gesture, even if the player is still fetching this chunk.
      context ??= new AudioContext({ latencyHint: "interactive" });
      if (context.state !== "running") await context.resume();
      const bytes = await data.promise;
      if (!bytes || current !== request) return;
      const buffer = await decode(context, bytes);
      if (current !== request || video.muted) return;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      node.start(0, frameToSeconds(offset), frameToSeconds(1));
      source = node;
      if (reported) report("");
      reported = false;
    } catch (error) {
      if (current !== request) return;
      reported = true;
      report(`Frame sound: ${errorText(error)}`);
    }
  }
  return { ready, step, stop };
}
