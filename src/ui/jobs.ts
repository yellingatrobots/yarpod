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
  save: "Save episode",
  notes: "Show notes",
};

type Finish = (event: Job) => void;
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
      const known = latest.get(event.job);
      // Only the list says when a job was asked for, and what its slot is called now.
      const about = snapshot ? event : known;
      const { slot = event.slot, time } = about ?? {};
      if (known) latest.set(event.job, { ...known, ...(slot && { slot }), ...(time && { time }) });
      const previous = known;
      // What is done stays done. What failed can be gone on with by the next start of the
      // server, under the same job. A list can be older than what the stream said since.
      if (previous?.state === "done") return false;
      if (previous && snapshot && event.state === "running") return false;
      if (previous?.state === "failed" && event.state === "failed") return false;
      latest.set(event.job, { ...event, ...(slot && { slot }), ...(time && { time }) });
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
      const { revision, mov, mastered, final } = event.result;
      return `Revision ${revision}${line(mov)}${mastered ? line(final ?? mastered) : ""}`;
    }
    case "save": {
      const { files, archived, note } = event.result;
      const copied = files.filter(({ was }) => was === "copied");
      return `${esc(savedWords(event.result))}${copied.map(({ file }) => line(file)).join("")}${archived
        .map(({ from, to }) => `<small>Archived ${esc(from)}</small>${line(to)}`)
        .join("")}${note === undefined ? "" : `<p role="alert">${esc(note)}</p>`}`;
    }
    case "starting-point":
      return `Proposal ${event.result.proposal}`;
    case "voice-over":
      return "Take placed";
    case "finalize":
      return `${bleepCount(event.result.bleeps)}${line(event.result.media.path)}`;
    case "learn":
      return event.result.lesson ? `Draft ${esc(event.result.lesson)}` : "Nothing to learn.";
    case "notes":
      return `${event.result.chapters} chapters`;
    case "video":
      return "media" in event.result
        ? `<span title="${esc(event.result.media.path)}">Video in slot</span>`
        : esc(event.result.refused);
    case "stills":
      return `${event.result.candidates.filter((c) => c && "file" in c).length} of ${event.result.candidates.length} stills ready`;
    case "bakeoff":
      return `${event.result.filter((c) => "media" in c).length} of ${event.result.length} videos ready`;
  }
}

/** How a Save went, in one line. */
export function savedWords({
  files,
  archived,
}: Extract<Job, { kind: "save"; state: "done" }>["result"]) {
  const copied = files.filter(({ was }) => was === "copied").length;
  const there = files.length - copied;
  const moved = archived.length ? `, ${archived.length} archived` : "";
  if (!copied)
    return files.length ? `All ${there} files were there already${moved}` : "Nothing to save";
  return `${copied} ${copied === 1 ? "file" : "files"} copied, ${there} there already${moved}`;
}

export function bleepCount(count: number) {
  return `${count} ${count === 1 ? "word" : "words"} bleeped`;
}

const whole = new Intl.NumberFormat("en-US");
/** A price in credits, rounded up. */
export const credited = (credits: number) => `${whole.format(Math.ceil(credits))} credits`;
/** What there is, rounded down. */
const leftOver = (credits: number) => whole.format(Math.floor(credits + CREDIT_ROUNDING));
/** Prices are in hundredths: less than one of them is no shortage. */
const CREDIT_ROUNDING = 0.01;

/**
 * What a generation leaves in the Comfy account; null while that is not known. A price is
 * yarpod's estimate: some models bill the time they took, or choose their own length.
 */
export function afterCost(cost: number | null | undefined, left: number | undefined) {
  if (left === undefined) return null;
  const now = `${leftOver(left)} credits left in Comfy`;
  if (cost == null) return { words: now, isShort: false };
  const after = left - cost;
  if (after < -CREDIT_ROUNDING)
    return {
      words: `Not enough credits: this takes about ${whole.format(Math.ceil(cost))}, and ${leftOver(left)} are left in Comfy.`,
      isShort: true,
    };
  return { words: `${now} · about ${leftOver(after)} after this`, isShort: false };
}

export function dollars(credits: number, ledger: Ledger) {
  return `$${(credits / ledger.creditsPerUsd).toFixed(2)}`;
}

const CHARGED_MS = 10_000;

export function jobs(
  notify: (message: string) => void,
  proposed: () => void,
  pricesChanged: () => void,
  /** What a slot is called now; undefined for one that is gone. */
  slotName: (id: string) => string | undefined = () => undefined,
) {
  const book = jobBook();
  const tray = el("#tray");
  const render = el<HTMLButtonElement>("#render");
  const save = el<HTMLButtonElement>("#save");
  const refusal = el("#render-error");
  const propose = el<HTMLButtonElement>("#propose");
  let ledger: Ledger | undefined;
  /** What is left in the Comfy account, as it last said; undefined while that is not known. */
  let left: number | undefined;
  let whyUnknown = "It is being read.";
  let requestNumber = 0;
  function drawLedger() {
    if (!ledger) return;
    const { reservedCredits, ceilingCredits } = ledger;
    const known = left === undefined ? "Comfy credits: unknown" : `${leftOver(left)} credits left`;
    const why = left === undefined ? whyUnknown : "What is left in your Comfy account";
    el("#ledger").innerHTML = `<b title="${esc(why)}">${known}</b>
      <span title="What is reserved for this episode's videos, and the most that yarpod lets it come to">Episode ${dollars(reservedCredits, ledger)} / ${dollars(ceilingCredits, ledger)}</span>
      <meter aria-label="Credits reserved" min="0" max="${ceilingCredits}" value="${reservedCredits}"></meter>`;
  }
  let accountRequest = 0;
  /** Comfy is asked, over the network. Not to know is no reason to stop him: it is only said. */
  async function account() {
    const request = ++accountRequest;
    const before = left;
    try {
      const { credits } = await get<{ credits: number }>("/api/balance");
      if (request !== accountRequest) return;
      left = credits;
    } catch (error) {
      if (request !== accountRequest) return;
      left = undefined;
      whyUnknown = errorText(error);
    }
    drawLedger();
    if (before !== left) pricesChanged();
  }
  async function balance() {
    const request = ++requestNumber;
    const rate = ledger?.creditsPerUsd;
    try {
      const value = await get<Ledger>("/api/ledger");
      if (request !== requestNumber) return;
      ledger = value;
      drawLedger();
    } catch (error) {
      if (request !== requestNumber) return;
      ledger = undefined;
      el("#ledger").textContent = "No balance";
      notify(errorText(error));
    }
    if (rate !== ledger?.creditsPerUsd) pricesChanged();
  }
  function row(event: Job) {
    const { state, kind, progress, slot } = event;
    const owner = slot === undefined ? undefined : slotName(slot);
    const refused = event.state === "done" && event.kind === "video" && "refused" in event.result;
    const status = refused ? "refused" : state;
    const percent = progress === undefined ? "" : ` · ${Math.round(progress * 100)}%`;
    return `<article class="${status}"><div class="row"><b>${labels[kind]}</b><span>${status}${percent}</span></div>
      ${state === "running" && progress !== undefined ? `<progress max="1" value="${progress}"></progress>` : ""}
      <div>${detail(event)}</div>${owner !== undefined && slot !== undefined ? `<button data-act="inspect" data-id="${esc(slot)}">Open · ${esc(owner)}</button>` : ""}</article>`;
  }
  function draw() {
    // The newest first. One without a time was asked for in this page: it is newer than the list.
    const events = [...book.latest.values()]
      .reverse()
      .toSorted((a, b) => (b.time ?? "9").localeCompare(a.time ?? "9"));
    const active = events.filter((job) => job.state === "running");
    const count = el("#jobs .count");
    count.textContent = String(active.length);
    count.classList.toggle("busy", active.length > 0);
    const final = active.find((job) => job.kind === "render");
    render.disabled = !!final;
    if (final) {
      refusal.hidden = true;
      render.textContent = final.message ?? `Rendering ${Math.round((final.progress ?? 0) * 100)}%`;
    } else render.textContent = "Render & master";
    const saving = active.some((job) => job.kind === "save");
    save.disabled = saving || !!final;
    save.textContent = saving ? "Saving…" : "Save episode";
    render.disabled ||= saving;
    propose.disabled = active.some((job) => job.kind === "starting-point");
    propose.textContent = propose.disabled ? "Running…" : "Run again";
    el("#starting").classList.toggle("busy", propose.disabled);
    el("#starting span").textContent = propose.disabled ? "Proposing…" : "Starting point";
    const finished = events.filter((job) => job.state !== "running");
    el("#job-list").innerHTML = [...active, ...finished].map(row).join("") || "No jobs yet.";
  }
  let reservationTimer: number;
  let chargedTimer: number;
  function receive(event: Job, snapshot = false) {
    if (!book.receive(event, snapshot)) return;
    if (snapshot) return;
    draw();
    if (event.kind === "video" || event.kind === "bakeoff") {
      // A running event precedes the reservation on the server.
      clearTimeout(reservationTimer);
      reservationTimer = window.setTimeout(balance, event.state === "running" ? 1000 : 0);
      if (event.state !== "running") {
        // Comfy can take a moment to charge for what it made.
        clearTimeout(chargedTimer);
        void account().then(() => {
          clearTimeout(chargedTimer);
          chargedTimer = window.setTimeout(account, CHARGED_MS);
        });
      }
    }
    if (event.state === "done" && event.kind === "starting-point") proposed();
    if (event.state === "done" && event.kind === "save") {
      const { note } = event.result;
      return notify(`${savedWords(event.result)}.${note === undefined ? "" : ` ${note}`}`);
    }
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
    watch?: { slot?: string; finish: Finish },
  ) {
    const { job } = await post<{ job: string }>(url, body);
    if (watch) book.subscribe(job, watch.finish);
    const slot = watch?.slot === undefined ? {} : { slot: watch.slot };
    if (!book.latest.has(job)) receive({ type: "job", job, kind, ...slot, state: "running" });
    else draw();
    return job;
  }
  el("#jobs").onclick = () => {
    panel(tray.hidden ? "tray" : undefined);
    void balance();
    void account();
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
  save.onclick = async () => {
    save.disabled = true;
    try {
      await start("save", "/api/save", {});
      panel("tray");
    } catch (error) {
      notify(errorText(error));
      draw();
    }
  };
  async function refresh() {
    try {
      const snapshot = await get<Job[]>("/api/jobs");
      for (const event of snapshot) receive(event, true);
      draw();
      return snapshot;
    } catch (error) {
      notify(errorText(error));
    }
  }
  void balance();
  void account();
  return {
    refresh,
    receive,
    start,
    subscribe: (job: string, finish: Finish) => book.subscribe(job, finish),
    /** How a job stands by all that was heard of it: a list can be older than the stream. */
    latest: (job: string) => book.latest.get(job),
    balance,
    get ledger() {
      return ledger;
    },
    account,
    /** The credits left in the Comfy account; undefined while that is not known. */
    get left() {
      return left;
    },
  };
}
