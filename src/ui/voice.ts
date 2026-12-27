import { FRAME_RATE, frameToSeconds, lengthOf } from "../core/time.ts";
import type { VoiceOver } from "../core/types.ts";
import { voiceOverFile } from "../core/voice.ts";
import { get, post, request, type Job } from "./api.ts";
import { bleepCount, type Jobs } from "./jobs.ts";
import { fileUrl } from "./models.ts";
import type { State } from "./timeline.ts";
import { clock, el, errorText, esc, icon, nameOf } from "./view.ts";
import { hasRecording, voiceTrimming, type Slotted, type VoiceEdits } from "./voice-trim.ts";

const settingsUrl = "/api/settings";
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

export function deviceId(devices: Device[], name: string | null) {
  return devices.find((device) => device.name === name)?.id ?? "";
}

export function finalizer(jobs: Pick<Jobs, "start" | "subscribe">, changed: (id: string) => void) {
  type Submission = { recording: string; status: "running" | "updating" | { error: string } };
  const submitted = new Map<string, Submission>();
  const counts = new Map<string, number>();
  // A reload mid-job loses the start callback, but not the live completion.
  function observe(job: Job) {
    if (job.state !== "done" || job.kind !== "finalize") return false;
    const { media, bleeps } = job.result;
    if (counts.has(media.path)) return false;
    counts.set(media.path, bleeps);
    return true;
  }
  function ended(slot: string, submission: Submission, job: Job) {
    if (job.state === "done") {
      observe(job);
      submission.status = "updating";
    } else submission.status = { error: job.message ?? "Finalize failed" };
    changed(slot);
  }
  /** A page that was loaded again goes on with a Finalize that runs. */
  function adopt(d: Slotted, job: string) {
    const take = d.slot.voiceOver;
    if (!take || submitted.get(d.id)?.status === "running") return;
    const submission: Submission = { recording: take.recorded.path, status: "running" };
    submitted.set(d.id, submission);
    jobs.subscribe(job, (event) => ended(d.id, submission, event));
    changed(d.id);
  }
  async function start(d: Slotted) {
    const take = d.slot.voiceOver;
    if (!take || take.finalized) return;
    const recording = take.recorded.path;
    const previous = submitted.get(d.id);
    if (previous?.recording === recording && typeof previous.status === "string") return;
    const submission: Submission = { recording, status: "running" };
    submitted.set(d.id, submission);
    changed(d.id);
    try {
      await jobs.start(
        "finalize",
        `${route(d.id)}/finalize`,
        {},
        {
          slot: d.id,
          finish: (job) => ended(d.id, submission, job),
        },
      );
    } catch (error) {
      submission.status = { error: errorText(error) };
      changed(d.id);
    }
  }
  function view(d: Slotted) {
    const take = d.slot.voiceOver;
    if (!take) return "";
    if (take.finalized) {
      const count = counts.get(take.finalized.path);
      return `<b>Finalized${count === undefined ? "" : ` · ${bleepCount(count)}`}</b>`;
    }
    const submission = submitted.get(d.id);
    const status = submission?.recording === take.recorded.path ? submission.status : undefined;
    if (status === "running") return "<small>Finalizing…</small>";
    if (status === "updating") return "<small>Updating slot…</small>";
    const error = status?.error;
    return `<small>Not finalized</small><button class="primary" id="finalize">Finalize</button>${error ? `<p role="alert">${esc(error)}</p>` : ""}`;
  }
  return { start, view, observe, adopt };
}

/**
 * Trim to speech: In and Out go to where podio finds the speech of the take.
 * The position stays, and nothing plays. It runs only when the owner presses
 * its button: a take lands whole. When podio cannot find the speech, the
 * take says why until the next press.
 * While a trim runs no slot's button can be pressed, so `changed` is for
 * whichever slot is selected by then, not for the one the trim is of.
 */
export function speechTrimmer(
  actions: Pick<Actions, "apply">,
  changed: () => void,
  change = changeVoice,
) {
  /** Why the last press of the button left a recording as it was. The log has nothing of it: nothing changed. */
  const failed = new Map<string, string>();
  let running: string | undefined;
  async function start(d: Slotted) {
    const take = d.slot.voiceOver;
    if (!take || running !== undefined) return;
    const recording = take.recorded.path;
    running = recording;
    failed.delete(recording);
    changed();
    try {
      actions.apply(await change(`${route(d.id)}/trim`, "POST"));
    } catch (error) {
      failed.set(recording, errorText(error));
    } finally {
      running = undefined;
      changed();
    }
  }
  function view(d: Slotted) {
    const take = d.slot.voiceOver;
    if (!take) return "";
    const recording = take.recorded.path;
    const why = failed.get(recording);
    const label = running === recording ? "Trimming…" : "Trim to speech";
    const title = "Set In and Out to where the speech starts and ends";
    return `<button id="trim-speech" title="${title}" ${running === undefined ? "" : "disabled"}>${icon("cut")}${label}</button>${
      why === undefined ? "" : `<p role="alert">Not trimmed: ${esc(why)}</p>`
    }`;
  }
  return {
    start,
    view,
    /** Whether a trim has been asked of the server and has not been answered. */
    get running() {
      return running !== undefined;
    },
  };
}

export function elapsed(ms: number) {
  return `${clock(Math.floor((ms * FRAME_RATE) / 1000))}.${Math.floor(ms / 100) % 10}`;
}

/** Why a picked microphone cannot be recorded from, or null when it can. */
function missing(devices: Device[], name: string | null) {
  return name && !deviceId(devices, name)
    ? `${name} is not connected. Connect it or pick another microphone.`
    : null;
}

function microphone(devices: Devices, name: string | null, busy: boolean) {
  if (devices === "loading") return "<small>Finding microphones…</small>";
  const available = Array.isArray(devices) ? devices : [];
  const options = available.map(
    (device) =>
      `<option value="${esc(device.name)}" ${device.name === name ? "selected" : ""}>${esc(device.name)}</option>`,
  );
  if (name !== null && !deviceId(available, name))
    options.unshift(
      `<option value="${esc(name)}" selected disabled>${esc(name)} (unavailable)</option>`,
    );
  return `<select aria-label="Microphone" ${busy ? "disabled" : ""}>
    <option value="">Default microphone</option>${options.join("")}</select>`;
}

function recordLabel(phase: Operation["phase"] | undefined, take: VoiceOver | null) {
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
      return take ? "Record again" : "Record";
  }
}

function takeRow(take: VoiceOver) {
  return `<div id="voice-trim" class="trim-controls"></div><div id="speech-trim" role="status"></div><div class="take">
    <button id="play-take">${icon("play")}Play take</button>
    <span>${frameToSeconds(lengthOf(take.range)).toFixed(2)} s</span>
    <button id="remove-take">${icon("trash")}Remove take</button>
  </div><div id="final-status" role="status"></div><div id="local-take" hidden>
    <p role="alert"></p><small>For local playback, choose this file:</small>
    <code>${esc(voiceOverFile(take).path)}</code><input type="file" accept=".wav" aria-label="Local voice-over WAV">
  </div>`;
}

/** A take plays on its own, even before the segment has a video in the mix. */
function bindTake(take: VoiceOver, actions: Actions) {
  const media = voiceOverFile(take);
  const button = el<HTMLButtonElement>("#play-take");
  const local = el("#local-take");
  const file = el<HTMLInputElement>("#local-take input");
  let audio: AudioContext | undefined;
  let buffer: AudioBuffer | undefined;
  let source: AudioBufferSourceNode | undefined;
  function failed(error: unknown) {
    local.hidden = false;
    local.querySelector("p")!.textContent = errorText(error);
  }
  function label() {
    button.innerHTML =
      source && audio?.state === "running" ? `${icon("pause")}Pause` : `${icon("play")}Play take`;
  }
  async function play(chosen?: File) {
    button.disabled = file.disabled = true;
    try {
      audio ??= new AudioContext();
      if (source && audio.state === "running") return await audio.suspend();
      actions.pause();
      await audio.resume();
      if (source) return;
      if (!buffer || chosen) {
        const wav = chosen ?? (await request(fileUrl(media.path)));
        if (!button.isConnected) return;
        buffer = await audio.decodeAudioData(await wav.arrayBuffer());
      }
      if (!button.isConnected) return;
      source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => {
        source = undefined;
        label();
      };
      source.start(0, frameToSeconds(take.range.start), frameToSeconds(lengthOf(take.range)));
      local.hidden = true;
    } catch (error) {
      if (button.isConnected) failed(error);
    } finally {
      label();
      button.disabled = file.disabled = false;
    }
  }
  button.onclick = () => play();
  // Some servers only serve pictures and video at /api/file. Never change the slot for playback.
  file.onchange = () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    if (chosen.name !== media.path.split("/").at(-1)) return failed("Choose the named take.");
    void play(chosen);
  };
  return () => {
    void audio?.close().catch((error) => actions.notify(errorText(error)));
  };
}

async function changeVoice(url: string, method: "POST" | "DELETE"): Promise<State> {
  if (method === "POST") return post<State>(url, {});
  return (await request(url, { method })).json();
}

/** One microphone across all slots. A job belongs to a particular take, not just its slot. */
export function recorder(
  jobs: Pick<Jobs, "start" | "subscribe">,
  actions: Actions & { draw: () => void; now: () => number; devices: () => Promise<Device[]> },
  change = changeVoice,
) {
  let operation: Operation | undefined;
  /** podio can exit (or hit its limit) before Stop, even before the POST returns. */
  function ended(owner: Operation["owner"]) {
    if (operation?.owner !== owner) return;
    if (operation.phase === "preparing") operation.ended = true;
    else {
      operation = undefined;
      actions.draw();
    }
  }
  /** A page that was loaded again has the Stop of a recording that runs. */
  function adopt(owner: Operation["owner"], job: string, startedMsAgo: number) {
    if (operation) return;
    operation = { owner, phase: "recording", since: actions.now() - startedMsAgo };
    jobs.subscribe(job, () => ended(owner));
    actions.draw();
  }
  async function start(d: Slotted, name: string | null) {
    if (operation) return;
    actions.pause();
    const owner = { id: d.id, label: nameOf(d) };
    operation = { owner, phase: "starting" };
    actions.draw();
    try {
      // Never another microphone than the one that was picked, and never by its
      // number: podio lists anew when it records, and the numbers may have moved.
      const why = missing(await actions.devices(), name);
      if (why !== null) throw new Error(`Nothing was recorded: ${why}`);
      await jobs.start("voice-over", `${route(d.id)}/start`, name ? { device: name } : {}, {
        slot: d.id,
        finish: () => ended(owner),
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
    adopt,
    get operation() {
      return operation;
    },
  };
}

export function voiceOver(
  jobs: Pick<Jobs, "start" | "subscribe">,
  actions: Actions & VoiceEdits & { seek: (out: number) => void },
) {
  const away = el<HTMLButtonElement>("#stop-take");
  const mic = recorder(jobs, {
    ...actions,
    draw,
    devices: listDevices,
    now: () => performance.now(),
  });
  const speech = speechTrimmer(actions, drawSpeech);
  const trim = voiceTrimming({
    ...actions,
    // A move made while a trim runs is saved after it, as after any change that is being saved.
    save: async (d) => (speech.running ? "busy" : actions.save(d)),
  });
  const finalize = finalizer(jobs, drawStatus);
  /** A press of Trim to speech that has not ended: an edit that waits, as a move that is not saved yet. */
  let trimming: Promise<void> | undefined;
  let devices: Devices | undefined;
  let selected: string | null = null;
  const settingsReady = loadMicrophone();
  let saving = false;
  let timer: HTMLElement | undefined;
  let release: (() => void) | undefined;

  async function loadMicrophone() {
    try {
      selected = (await get<{ microphone: string | null }>(settingsUrl)).microphone;
    } catch (error) {
      actions.notify(`Cannot read microphone setting: ${errorText(error)}`);
    }
  }
  async function saveMicrophone() {
    // While one write is in flight, only the latest pick still needs saving.
    if (saving) return;
    saving = true;
    const microphone = selected;
    try {
      await request(settingsUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ microphone }),
      });
    } catch (error) {
      actions.notify(`Cannot remember microphone: ${errorText(error)}`);
    } finally {
      saving = false;
      if (selected !== microphone) void saveMicrophone();
    }
  }
  async function listDevices() {
    const list = await get<Device[]>("/api/devices");
    devices = list.length ? list : { error: "No microphones found." };
    return list;
  }
  async function loadDevices() {
    devices = "loading";
    draw();
    try {
      await settingsReady;
      const why = missing(await listDevices(), selected);
      if (why !== null) actions.notify(why);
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
  function drawStatus(id: string) {
    const d = actions.selected();
    const status = document.querySelector("#final-status");
    if (!status || !("slot" in d) || d.id !== id) return;
    status.innerHTML = finalize.view(d);
    const button = status.querySelector<HTMLButtonElement>("#finalize");
    if (button) button.onclick = () => finalize.start(d);
  }
  /** The button of the selected slot, and what its take says about its trim. */
  function drawSpeech() {
    const d = actions.selected();
    const status = document.querySelector("#speech-trim");
    if (!status || !("slot" in d)) return;
    status.innerHTML = speech.view(d);
    const button = status.querySelector<HTMLButtonElement>("#trim-speech");
    if (button)
      button.onclick = () => {
        trimming ??= trimToSpeech(d.id)
          .catch((error: unknown) => actions.notify(errorText(error)))
          .finally(() => {
            trimming = undefined;
          });
      };
  }
  async function trimToSpeech(id: string) {
    // A move that waits to be saved is saved first, so that the trim comes after it.
    await trim.drain();
    const now = actions.selected();
    if ("slot" in now && now.id === id) await speech.start(now);
  }
  function bindDevice(devices: Devices) {
    if (devices === "loading") return;
    if ("error" in devices) el("#retry-mics").onclick = loadDevices;
    const select = el<HTMLSelectElement>("#voice select");
    select.title = select.selectedOptions[0]!.text;
    select.onchange = () => {
      selected = select.value || null;
      select.title = select.selectedOptions[0]!.text;
      void saveMicrophone();
    };
  }
  function drawStop(operation: Operation | undefined, visible: boolean) {
    timer = undefined;
    away.hidden = operation?.phase !== "recording" || visible;
    if (!away.hidden && operation) {
      away.innerHTML = `<span>Stop · ${esc(operation.owner.label)}</span> <time></time>`;
      away.onclick = mic.stop;
      timer = el("#stop-take time");
    }
  }
  function draw() {
    release?.();
    release = undefined;
    const d = actions.selected();
    const { operation } = mic;
    const active = operation?.owner.id === d.id;
    const hidden = document.body.matches(".script:not(.board)");
    drawStop(operation, active && !hidden);
    if (!("slot" in d)) return;
    if (!devices) return void loadDevices();
    drawSlot(d, devices, active, hidden);
  }
  function drawSlot(d: Slotted, devices: Devices, active: boolean, hidden: boolean) {
    const { operation } = mic;
    el<HTMLButtonElement>('.editor [data-act="remove"]').disabled = active;
    const root = el("#voice");
    const take = d.slot.voiceOver;
    const recording = active && operation?.phase === "recording";
    const label = recordLabel(active ? operation?.phase : undefined, take);
    const enabled = recording || (Array.isArray(devices) && !operation);
    const picker = microphone(devices, selected, !!operation);
    const retry =
      devices !== "loading" && "error" in devices
        ? `<p>${esc(devices.error)} <button id="retry-mics">Retry</button></p>`
        : "";
    root.innerHTML = `<div class="voice-title">${icon("mic")}Voice-over${recording ? "<time>00:00.0</time>" : ""}</div>
      <div class="capture">${picker}<button id="record" class="${recording ? "stop" : ""}" ${enabled ? "" : "disabled"}>${label}</button></div>
      ${retry}${take && !operation ? takeRow(take) : ""}`;
    // These are recorder inputs, not edits to a Decision.
    root.onchange = (event) => event.stopPropagation();
    bindDevice(devices);
    el("#record").onclick = recording ? mic.stop : () => mic.start(d, selected);
    if (recording && !hidden) timer = el("#voice time");
    if (hasRecording(d) && !operation) {
      trim.bind(el("#voice-trim"), d);
      drawSpeech();
      drawStatus(d.id);
      release = bindTake(d.slot.voiceOver, actions);
      el("#remove-take").onclick = () => mic.remove(d);
    }
  }
  return {
    draw,
    tick,
    key: trim.key,
    /** Resolves when no move waits to be saved and no trim to speech runs. */
    async drain() {
      await trim.drain();
      await trimming;
    },
    pending: () => trim.pending() || trimming !== undefined,
    observe(job: Job) {
      if (finalize.observe(job)) drawStatus(actions.selected().id);
    },
    /** What runs for a slot, as the server lists it: a page that was loaded again goes on with it. */
    adopt(list: readonly Job[]) {
      for (const job of list) {
        const d = actions.state().decisions.find(({ id }) => id === job.slot);
        if (job.state !== "running") finalize.observe(job);
        else if (d && "slot" in d && job.kind === "finalize") finalize.adopt(d, job.job);
        else if (d && "slot" in d && job.kind === "voice-over") {
          const ms = job.time === undefined ? 0 : Math.max(0, Date.now() - Date.parse(job.time));
          mic.adopt({ id: d.id, label: nameOf(d) }, job.job, ms);
        }
      }
      drawStatus(actions.selected().id);
    },
    get busy() {
      return mic.operation !== undefined;
    },
  };
}
