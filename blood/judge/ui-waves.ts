import type { HostId, Shot } from "../../src/core/types.ts";
import type { Range } from "../../src/core/time.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { Viewport } from "../../src/ui/zoom.ts";
import { instance } from "./ui-wasm.ts";
export { fit } from "./ui-screen.ts";
export { audioFrame } from "./ui-trim.ts";

const pure = instance();
const read = <T>(cmd: object) => pure.probe<T>({ Waves: { cmd } });
export const tracks = (state: State) => read({ Tracks: { 0: state } });
export const shotStart = (state: State, shot: Shot) => read({ Shot: { state, shot } });
export const audioMarks = (state: State, host: HostId, parts: object[]) =>
  read({ Marks: { state, host, parts } });
export function visible(_: State, view: Viewport, parts: object[]) {
  return read<{ out: Range; start: number }[]>({ Visible: { view, parts } }).map(
    ({ out, start }) => ({ out, source: start }),
  );
}
export function waveHeights(
  spans: { out: Range; source: number }[],
  canvas: object,
  { host, peaks, tiles }: { host: HostId; peaks: object; tiles: Map<number, object> },
) {
  const parts = spans.map(({ out, source }) => ({ out, start: source }));
  const fine = Array.from(tiles, ([start, data]) => ({
    ...data,
    range: { start, end: start + 720 },
  }));
  return Float32Array.from(
    read<number[]>({ Bars: { parts, ...canvas, host, peaks, tiles: fine } }),
  );
}
export const levels = (
  block: { source: { start: number }; out: Range },
  file: object,
  view: Viewport,
  width: number,
) =>
  read({
    Levels: {
      file,
      from: block.source.start + (view.left - block.out.start),
      span: view.span,
      width,
    },
  });

// Keep only the test's promises in JS. Admission, retention, retries,
// cached values and outage notices use the same path as the page.
export function filePeaks(notify: (text: string) => void, load: (path: string) => Promise<object>) {
  const stage = instance();
  const pending = new Map<string, Promise<object | undefined>>();
  const ask = <T>(cmd: object) => stage.probe<T>({ Waves: { cmd } });
  return {
    retain(paths: Set<string>) {
      ask({ Retain: { 0: [...paths] } });
    },
    read(path: string) {
      const { ticket, file } = ask<{ ticket: number | null; file: object | null }>({
        Read: { 0: path },
      });
      if (file) return Promise.resolve(file);
      if (ticket === null) return pending.get(path);
      function finish(ok: boolean, value: string) {
        const note = ask<string | null>({ Finish: { 0: { msg: `file:${ticket}`, ok, value } } });
        if (note) notify(note);
        if (pending.get(path) === request) pending.delete(path);
      }
      const request = load(path).then(
        (result) => {
          finish(true, JSON.stringify(result));
          return result;
        },
        (error) => {
          finish(false, error.message);
          return undefined;
        },
      );
      pending.set(path, request);
      return request;
    },
  };
}
