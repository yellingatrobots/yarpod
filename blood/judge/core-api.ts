// Test-only adapter for the unchanged Vitest suite. All domain operations run
// in Blood. Reconstitute JS errors, undefined and the caller's callbacks here.
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";
import { afterAll } from "vitest";
import { response, target } from "./run.ts";

function nativeSuite() {
  const { port1, port2 } = new MessageChannel();
  const ready = new Int32Array(new SharedArrayBuffer(4));
  const binary = new URL("../out/yarpod", import.meta.url).pathname;
  const worker = new Worker(new URL("./core-worker.ts", import.meta.url), {
    execArgv: [],
    workerData: { binary, ready, port: port2 },
    transferList: [port2],
  });
  afterAll(
    () =>
      new Promise<void>((resolve, reject) => {
        worker.once("exit", (code) =>
          code === 0 ? resolve() : reject(new Error(`core worker exited ${code}`)),
        );
        port1.postMessage(null);
        port1.close();
      }),
  );
  return (request: object) => {
    Atomics.store(ready, 0, 0);
    port1.postMessage(JSON.stringify(request));
    if (Atomics.wait(ready, 0, 0, 30000) === "timed-out")
      throw new Error("native core reply timed out");
    return JSON.parse(receiveMessageOnPort(port1)!.message);
  };
}
const exchange = target === "native" ? nativeSuite() : response;
export class EventError extends Error {}
export class DecisionError extends Error {}
function ask(request: object) {
  const r = exchange(request);
  if (r.error) {
    const Type =
      r.error === "EventError" ? EventError : r.error === "DecisionError" ? DecisionError : Error;
    throw new Type(r.message);
  }
  return r.ok;
}
function call(name: string, ...args: unknown[]) {
  return ask({ op: "call", name, args });
}
const fn =
  (name: string) =>
  (...args: unknown[]) =>
    call(name, ...args);
export const {
  FRAME_RATE,
  HOSTS,
  CHAPTER_FRAMES_MIN,
  PLAIN_VIEW,
  VARIETY_OFF,
  PREFERENCES_DEFAULT,
  STALLED_NEXT,
} = call("constants");
export const defaultDecisions = fn("defaultDecisions"),
  defaultCutAudio = fn("defaultCutAudio"),
  emptyNotes = fn("emptyNotes");
export const parseEpisode = fn("parseEpisode"),
  parseDecisions = fn("parseDecisions");
export const derive = (episode: unknown, decisions: unknown) =>
  ask({ op: "derive", episode, decisions });
// Frame-by-frame checks can ask millions of membership questions. Amortise
// the pipe round trip, not the check: Blood still tests each frame itself.
type Span = { start: number; end: number };
const pages = new WeakMap<Span, Span & { first: number; values: boolean[] }>();
export function contains(r: Span, at: number) {
  if (target === "wasm") return call("contains", r, at);
  const first = Math.floor(at / 128) * 128;
  let page = pages.get(r);
  if (!page || page.first !== first || page.start !== r.start || page.end !== r.end) {
    const values = call(
      "containsMany",
      r,
      Array.from({ length: 128 }, (_, i) => first + i),
    );
    page = { ...r, first, values };
    pages.set(r, page);
  }
  return page.values[at - first];
}
export const range = fn("range"),
  lengthOf = fn("lengthOf"),
  overlaps = fn("overlaps"),
  intersect = fn("intersect");
export const timecode = fn("timecode"),
  secondsToFrame = fn("secondsToFrame"),
  frameToSeconds = fn("frameToSeconds");
export const readEvents = (text: string) => ask({ op: "readEvents", text });
export const decodeLog = (bytes: Uint8Array) => ask({ op: "decodeLog", bytes: [...bytes] });
export const countEvents = fn("countEvents"),
  applyOps = fn("applyOps"),
  projectDecisions = fn("projectDecisions"),
  projectDecisionsAt = fn("projectDecisionsAt");
export const projectStills = fn("projectStills"),
  projectVideos = fn("projectVideos"),
  projectBakeoffs = fn("projectBakeoffs"),
  projectCredits = fn("projectCredits"),
  projectWork = fn("projectWork");
export const filedStill = (events: unknown, stills: Set<string>) =>
  call("filedStill", events, [...stills]);
export const placeOf = fn("placeOf"),
  slotNames = fn("slotNames"),
  slotCarried = fn("slotCarried"),
  recordingChanged = fn("recordingChanged");
export const slotNow = (events: unknown) => (slot: string, line: number) =>
  call("slotNow", events, slot, line);
export const projectSetups = fn("projectSetups"),
  setupContext = fn("setupContext");
export const projectUndo = fn("projectUndo"),
  projectHistory = fn("projectHistory");
export function projectPlace(events: unknown, exists: (id: string) => boolean) {
  const candidates: string[] = call("selectionCandidates", events);
  return call("projectPlace", events, candidates.filter(exists));
}
export function swapOf(
  entry: unknown,
  direction: string,
  ds: unknown,
  used: Set<string>,
  keep: (ds: unknown, d: unknown) => unknown,
) {
  // The host chooses how to retain a slot. Supply answers in callback order.
  const answers: unknown[] = [];
  for (;;) {
    const result = call("swapOf", entry, direction, ds, [...used], answers);
    if (!result.keep) return result;
    answers.push(keep(result.keep.decisions, result.keep.decision));
  }
}
export const marksOf = (v: unknown) => call("marksOf", v).value;
export const preferenceOf = (name: unknown, v: unknown) =>
  call("preferenceOf", name, v) ?? undefined;
export const viewOf = (v: unknown) => call("viewOf", v) ?? undefined;
export const calledName = (name: string) => call("calledName", name),
  characterName = (stem: string) => call("characterName", stem);
export const charactersIn = (prompt: string, characters: unknown[]) =>
  ask({ op: "characters", prompt, characters }).found;
export const joinedCut = fn("joinedCut"),
  segmentsAround = fn("segmentsAround"),
  outOfCuts = fn("outOfCuts");
export const clipsOf = fn("clipsOf"),
  clipAt = (ds: unknown, at: number) => call("clipAt", ds, at) ?? undefined;
export const clipsIn = fn("clipsIn"),
  partForClip = fn("partForClip"),
  picturesAlong = fn("picturesAlong"),
  shareClip = fn("shareClip");
export function pictureMakesWay(ds: unknown, placed: unknown, newId: () => string) {
  const count: number = call("splitCount", ds, placed);
  return call(
    "pictureMakesWay",
    ds,
    placed,
    Array.from({ length: count }, () => newId()),
  );
}
export const audibleRanges = fn("audibleRanges"),
  mutedRanges = fn("mutedRanges"),
  joinedMute = fn("joinedMute");
export const chapterClock = fn("chapterClock"),
  chaptersNow = fn("chaptersNow"),
  notesText = fn("notesText");
export const plainShare = fn("plainShare"),
  withView = fn("withView"),
  shareArea = fn("shareArea"),
  placeShare = fn("placeShare"),
  zoomsOf = fn("zoomsOf"),
  movedView = fn("movedView"),
  zoomedView = fn("zoomedView");
