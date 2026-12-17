import { FRAME_RATE, frameToSeconds } from "../core/time.ts";
import type { Decision, Media, Slot } from "../core/types.ts";
import { get, post, request } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import { fileUrl } from "./models.ts";
import type { State } from "./timeline.ts";
import { clock, el, errorText, esc, icon, nameOf } from "./view.ts";

type Slotted = Extract<Decision, { slot: Slot }>;
type Device = { id: string; name: string };
type Devices = Device[] | "loading" | { error: string };
type Operation = { owner: { id: string; label: string } } & (
  | { phase: "starting" | "removing" }
  | { phase: "recording"; since: number }
  | { phase: "preparing"; ended: boolean }
);
interface Actions {
  apply: (next: State) => void;
  pause: () => void;
  notify: (message: string) => void;
}
const route = (id: string) => `/api/slots/${encodeURIComponent(id)}/voice-over`;

export function elapsed(ms: number) {
  return `${clock(Math.floor((ms * FRAME_RATE) / 1000))}.${Math.floor(ms / 100) % 10}`;
}

function microphone(devices: Devices, selected: string, busy: boolean) {
  if (devices === "loading") return "<small>Finding microphones…</small>";
  if ("error" in devices)
    return `<p>${esc(devices.error)}</p><button id="retry-mics">Retry</button>`;
  const options = devices.map(
    ({ id, name }) =>
      `<option value="${esc(id)}" ${id === selected ? "selected" : ""}>${esc(name)}</option>`,
  );
  return `<select aria-label="Microphone" ${busy ? "disabled" : ""}>
    <option value="">Default microphone</option>${options.join("")}</select>`;
}

function recordLabel(phase: Operation["phase"] | undefined, media: Media | null) {
  switch (phase) {
    case "recording":
      return "Stop";
    case "starting":
      return "Starting…";
    case "preparing":
      return "Preparing…";
    case "removing":
      return "Removing…";
    case undefined:
      return media ? "Record again" : "Record";
  }
}

function takeRow(media: Media) {
  return `<div class="take">
    <button id="play-take">${icon("play")}Play take</button>
    <span>${frameToSeconds(media.frames).toFixed(2)} s</span>
    <button id="remove-take">${icon("trash")}Remove take</button>
  </div><div id="local-take" hidden>
    <p role="alert"></p><small>For local playback, choose this file:</small>
    <code>${esc(media.path)}</code><input type="file" accept=".wav" aria-label="Local voice-over WAV">
  </div>`;
}

/** A take plays on its own, even before the segment has a video in the mix. */
function bindTake(media: Media, pause: () => void) {
  const button = el<HTMLButtonElement>("#play-take");
  const local = el("#local-take");
  const file = el<HTMLInputElement>("#local-take input");
  const audio = new Audio();
  let url: string | undefined;
  function failed(error: unknown) {
    local.hidden = false;
    local.querySelector("p")!.textContent = errorText(error);
  }
  audio.onplay = () => (button.innerHTML = `${icon("pause")}Pause`);
  audio.onpause = () => (button.innerHTML = `${icon("play")}Play take`);
  audio.onerror = () => failed(audio.error?.message || "Cannot decode this take.");
  async function play(chosen?: File) {
    button.disabled = true;
    try {
      if (!url || chosen) {
        const wav = chosen ?? (await (await request(fileUrl(media.path))).blob());
        if (!button.isConnected) return;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(wav);
        audio.src = url;
      }
      pause();
      await audio.play();
      if (chosen) local.hidden = true;
    } catch (error) {
      if (button.isConnected) failed(error);
    } finally {
      button.disabled = false;
    }
  }
  button.onclick = () => (audio.paused ? play() : audio.pause());
  // Some servers only serve pictures and video at /api/file. Never change the slot for playback.
  file.onchange = () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    if (chosen.name !== media.path.split("/").at(-1)) return failed("Choose the named take.");
    void play(chosen);
  };
  return () => {
    audio.pause();
    if (url) URL.revokeObjectURL(url);
  };
}

async function changeVoice(url: string, method: "POST" | "DELETE"): Promise<State> {
  if (method === "POST") return post<State>(url, {});
  return (await request(url, { method })).json();
}

/** One microphone across all slots. A job belongs to a particular take, not just its slot. */
export function recorder(
  jobs: Pick<Jobs, "start">,
  actions: Actions & { draw: () => void; now: () => number },
  change = changeVoice,
) {
  let operation: Operation | undefined;
  async function start(d: Slotted, device: string) {
    if (operation) return;
    actions.pause();
    const owner = { id: d.id, label: nameOf(d) };
    operation = { owner, phase: "starting" };
    actions.draw();
    try {
      await jobs.start("voice-over", `${route(d.id)}/start`, device ? { device } : {}, {
        owner,
        finish() {
          // podio can exit (or hit its limit) before Stop, even before the POST returns.
          if (operation?.owner !== owner) return;
          if (operation.phase === "preparing") operation.ended = true;
          else {
            operation = undefined;
            actions.draw();
          }
        },
      });
      if (operation?.owner === owner)
        operation = { owner, phase: "recording", since: actions.now() };
    } catch (error) {
      operation = undefined;
      actions.notify(errorText(error));
    }
    actions.draw();
  }
  async function stop() {
    if (operation?.phase !== "recording") return;
    const recording = operation;
    const preparing: Operation = { owner: recording.owner, phase: "preparing", ended: false };
    operation = preparing;
    actions.draw();
    let next: State;
    try {
      next = await change(`${route(recording.owner.id)}/stop`, "POST");
    } catch (error) {
      // A transport failure may mean Stop never reached podio. Keep Stop available until the job ends.
      const disconnected = error instanceof TypeError || error instanceof DOMException;
      operation = disconnected && !preparing.ended ? recording : undefined;
      actions.notify(errorText(error));
      actions.draw();
      return;
    }
    operation = undefined;
    actions.apply(next);
    actions.draw();
  }
  async function remove(d: Slotted) {
    if (operation) return;
    operation = { owner: { id: d.id, label: nameOf(d) }, phase: "removing" };
    actions.draw();
    let next: State;
    try {
      next = await change(route(d.id), "DELETE");
    } catch (error) {
      actions.notify(errorText(error));
      return;
    } finally {
      operation = undefined;
      actions.draw();
    }
    actions.apply(next);
  }
  return {
    start,
    stop,
    remove,
    get operation() {
      return operation;
    },
  };
}

export function voiceOver(jobs: Jobs, actions: Actions & { selected: () => Decision }) {
  const away = el<HTMLButtonElement>("#stop-take");
  const mic = recorder(jobs, { ...actions, draw, now: () => performance.now() });
  let devices: Devices | undefined;
  let device = "";
  let timer: HTMLElement | undefined;
  let release: (() => void) | undefined;

  async function loadDevices() {
    devices = "loading";
    draw();
    try {
      const list = await get<Device[]>("/api/devices");
      devices = list.length ? list : { error: "No microphones found." };
    } catch (error) {
      devices = { error: errorText(error) };
    }
    draw();
  }
  function tick(stamp: number) {
    const { operation } = mic;
    if (timer && operation?.phase === "recording") {
      const value = elapsed(Math.max(0, stamp - operation.since));
      if (value !== timer.textContent) timer.textContent = value;
    }
  }
  function draw() {
    release?.();
    release = undefined;
    timer = undefined;
    const d = actions.selected();
    const { operation } = mic;
    const active = operation?.owner.id === d.id;
    const hidden = document.body.matches(".script:not(.board)");
    away.hidden = operation?.phase !== "recording" || (active && !hidden);
    if (!away.hidden && operation) {
      away.innerHTML = `<span>Stop · ${esc(operation.owner.label)}</span> <time></time>`;
      away.onclick = mic.stop;
      timer = el("#stop-take time");
    }
    if (!("slot" in d)) return;
    if (!devices) return void loadDevices();
    el<HTMLButtonElement>('.editor [data-act="remove"]').disabled = active;
    const root = el("#voice");
    const media = d.slot.voiceOver;
    const recording = active && operation?.phase === "recording";
    const label = recordLabel(active ? operation?.phase : undefined, media);
    const ready = Array.isArray(devices);
    const enabled = recording || (ready && !operation);
    const picker = microphone(devices, device, !!operation);
    root.innerHTML = `<div class="voice-title">${icon("mic")}Voice-over${recording ? "<time>00:00.0</time>" : ""}</div>
      <div class="capture">${picker}<button id="record" class="${recording ? "stop" : ""}" ${enabled ? "" : "disabled"}>${label}</button></div>
      ${media && !operation ? takeRow(media) : ""}`;
    // These are recorder inputs, not edits to a Decision.
    root.onchange = (event) => event.stopPropagation();
    if (ready) {
      const select = el<HTMLSelectElement>("#voice select");
      select.title = select.selectedOptions[0]!.text;
      select.onchange = () => {
        device = select.value;
        select.title = select.selectedOptions[0]!.text;
      };
    } else if (devices !== "loading") el("#retry-mics").onclick = loadDevices;
    el("#record").onclick = recording ? mic.stop : () => mic.start(d, device);
    if (recording && !hidden) timer = el("#voice time");
    if (media && !operation) {
      release = bindTake(media, actions.pause);
      el("#remove-take").onclick = () => mic.remove(d);
    }
  }
  return {
    draw,
    tick,
    get busy() {
      return mic.operation !== undefined;
    },
  };
}
