import { get, post, type Job, type Kind, type Ledger } from "./api.ts";
import { el, errorText, esc, panel } from "./view.ts";

const labels: Record<Kind, string> = {
  "starting-point": "Starting point",
  "voice-over": "Voice-over",
  finalize: "Finalize voice-over",
  learn: "Learn",
  stills: "Still candidates",
  bakeoff: "Bake-off",
  video: "Slot video",
  render: "Render & master",
};

type Finish = (event: Job) => void;
interface Owner {
  id: string;
  label: string;
}
export type Jobs = ReturnType<typeof jobs>;

/** A completion can beat its POST response. A snapshot can arrive after either. */
export function jobBook() {
  const latest = new Map<string, Job>();
  const listeners = new Map<string, Finish>();
  function deliver(event: Job) {
    if (event.state === "running") return;
    const finish = listeners.get(event.job);
    listeners.delete(event.job);
    finish?.(event);
  }
  return {
    latest,
    receive(event: Job, snapshot = false) {
      const previous = latest.get(event.job);
      if (previous && (previous.state !== "running" || (snapshot && event.state === "running")))
        return false;
      latest.set(event.job, event);
      deliver(event);
      return true;
    },
    subscribe(id: string, finish: Finish) {
      listeners.set(id, finish);
      const known = latest.get(id);
      if (known) deliver(known);
    },
  };
}

function detail(event: Job) {
  if (event.state !== "done") return esc(event.message ?? "");
  const line = (value: string) => `<code>${esc(value)}</code>`;
  switch (event.kind) {
    case "render": {
      const { revision, mov, mastered } = event.result;
      return `Revision ${revision}${line(mov)}${mastered ? line(mastered) : ""}`;
    }
    case "starting-point":
      return `Proposal ${event.result.proposal}`;
    case "voice-over":
      return "Take prepared";
    case "finalize":
      return `${bleepCount(event.result.bleeps)}${line(event.result.media.path)}`;
    case "learn":
      return event.result.lesson ? `Draft ${esc(event.result.lesson)}` : "Nothing to learn.";
    case "video":
      return "media" in event.result
        ? `<span title="${esc(event.result.media.path)}">Video in slot</span>`
        : esc(event.result.refused);
    case "stills":
      return `${event.result.candidates.filter((c) => "file" in c).length} of ${event.result.candidates.length} stills ready`;
    case "bakeoff":
      return `${event.result.filter((c) => "media" in c).length} of ${event.result.length} videos ready`;
  }
}

export function bleepCount(count: number) {
  return `${count} ${count === 1 ? "word" : "words"} bleeped`;
}

export function dollars(credits: number, ledger: Ledger) {
  return `$${(credits / ledger.creditsPerUsd).toFixed(2)}`;
}

export function jobs(
  notify: (message: string) => void,
  proposed: () => void,
  pricesChanged: () => void,
) {
  const book = jobBook();
  const owners = new Map<string, Owner>();
  const tray = el("#tray");
  const render = el<HTMLButtonElement>("#render");
  const refusal = el("#render-error");
  const propose = el<HTMLButtonElement>("#propose");
  let ledger: Ledger | undefined;
  let requestNumber = 0;
  async function balance() {
    const request = ++requestNumber;
    const rate = ledger?.creditsPerUsd;
    try {
      const value = await get<Ledger>("/api/ledger");
      if (request !== requestNumber) return;
      ledger = value;
      const { reservedCredits, ceilingCredits } = value;
      el("#ledger").innerHTML =
        `${dollars(reservedCredits, value)} / ${dollars(ceilingCredits, value)}
        <meter aria-label="Credits reserved" min="0" max="${ceilingCredits}" value="${reservedCredits}"></meter>`;
    } catch (error) {
      if (request !== requestNumber) return;
      ledger = undefined;
      el("#ledger").textContent = "No balance";
      notify(errorText(error));
    }
    if (rate !== ledger?.creditsPerUsd) pricesChanged();
  }
  function row(event: Job) {
    const { state, kind, progress, job } = event;
    const owner = owners.get(job);
    const refused = event.state === "done" && event.kind === "video" && "refused" in event.result;
    const status = refused ? "refused" : state;
    const percent = progress === undefined ? "" : ` · ${Math.round(progress * 100)}%`;
    return `<article class="${status}"><div class="row"><b>${labels[kind]}</b><span>${status}${percent}</span></div>
      ${state === "running" && progress !== undefined ? `<progress max="1" value="${progress}"></progress>` : ""}
      <div>${detail(event)}</div>${owner ? `<button data-act="inspect" data-id="${esc(owner.id)}">Open · ${esc(owner.label)}</button>` : ""}</article>`;
  }
  function draw() {
    const events = [...book.latest.values()].reverse();
    const active = events.filter((job) => job.state === "running");
    const count = el("#jobs .count");
    count.textContent = String(active.length || events.length);
    count.classList.toggle("busy", active.length > 0);
    const final = active.find((job) => job.kind === "render");
    render.disabled = !!final;
    if (final) {
      refusal.hidden = true;
      render.textContent = final.message ?? `Rendering ${Math.round((final.progress ?? 0) * 100)}%`;
    } else render.textContent = "Render & master";
    propose.disabled = active.some((job) => job.kind === "starting-point");
    propose.textContent = propose.disabled ? "Running…" : "Run again";
    el("#starting").classList.toggle("busy", propose.disabled);
    el("#starting span").textContent = propose.disabled ? "Proposing…" : "Starting point";
    const finished = events.filter((job) => job.state !== "running");
    el("#job-list").innerHTML = [...active, ...finished].map(row).join("") || "No jobs yet.";
  }
  let reservationTimer: number;
  function receive(event: Job, snapshot = false) {
    if (!book.receive(event, snapshot)) return;
    if (snapshot) return;
    draw();
    if (event.kind === "video" || event.kind === "bakeoff") {
      // A running event precedes the reservation on the server.
      clearTimeout(reservationTimer);
      reservationTimer = window.setTimeout(balance, event.state === "running" ? 1000 : 0);
    }
    if (event.state === "done" && event.kind === "starting-point") proposed();
    if (event.state === "failed") notify(`${labels[event.kind]}: ${event.message ?? "failed"}`);
    if (
      event.state === "done" &&
      tray.hidden &&
      event.kind !== "learn" &&
      event.kind !== "voice-over"
    )
      notify(`${labels[event.kind]} finished · See Jobs`);
  }
  async function start(
    kind: Kind,
    url: string,
    body: object,
    watch?: { owner?: Owner; finish: Finish },
  ) {
    const { job } = await post<{ job: string }>(url, body);
    if (watch) {
      if (watch.owner) owners.set(job, watch.owner);
      book.subscribe(job, watch.finish);
    }
    if (!book.latest.has(job)) receive({ type: "job", job, kind, state: "running" });
    else draw();
    return job;
  }
  el("#jobs").onclick = () => {
    panel(tray.hidden ? "tray" : undefined);
    void balance();
  };
  el("#render-error button").onclick = () => {
    refusal.hidden = true;
  };
  render.onclick = async () => {
    render.disabled = true;
    try {
      await start("render", "/api/render", { master: true });
      // A completion can reach the job book before the POST returns.
      refusal.hidden = true;
      panel("tray");
    } catch (error) {
      el("#render-error span").textContent = errorText(error);
      refusal.hidden = false;
      draw();
    }
  };
  async function refresh() {
    try {
      const snapshot = await get<Job[]>("/api/jobs");
      for (const event of snapshot) receive(event, true);
      draw();
    } catch (error) {
      notify(errorText(error));
    }
  }
  void balance();
  return {
    refresh,
    receive,
    start,
    balance,
    get ledger() {
      return ledger;
    },
  };
}
