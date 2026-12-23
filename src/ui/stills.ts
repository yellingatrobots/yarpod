// The stills of the episode as the server holds them: the newest set for each
// slot and each kind of art. Nothing of a set is kept only in this page, so a
// page loaded again, or one that missed a job's last event, still shows it.
import { STILLS_COUNT_DEFAULT, STILLS_COUNT_MAX } from "../core/rules.ts";
import { get, type StillsSet, type StillsTarget } from "./api.ts";
import { errorText, esc } from "./view.ts";

export type StillSets = ReturnType<typeof stillSets>;

const COUNT_KEY = "yarpod.stills.count";
/** How often the list is asked for again when the server does not answer, and how long between. */
export const READS_MAX = 3;
export const READ_AGAIN_MS = 2000;
/** While a set is being made, the list is read again every this many seconds. */
export const POLL_TICKS = 10;

export function validCount(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= STILLS_COUNT_MAX
  );
}

function keyOf(target: StillsTarget) {
  return "slot" in target ? `slot:${target.slot}` : `art:${target.art}`;
}

export const COUNT_HELP = `Choose 1 to ${STILLS_COUNT_MAX} stills.`;

/**
 * The picture that a click on a candidate means. None when the set was
 * replaced after the button was drawn: the same place then holds another picture.
 */
export function pickedFile(set: StillsSet | undefined, job: string | undefined, index: number) {
  if (!set || set.job !== job) return null;
  const result = set.candidates[index];
  return result && "file" in result ? result.file : null;
}

/** Whether a set's agents have not all ended. */
export function stillsBusy(set: StillsSet | undefined) {
  return set?.state === "waiting" || set?.state === "running";
}

/** Said in place of trust in a list that could not be read again. Its button reads it again. */
export function staleNotice(problem: string | undefined) {
  if (problem === undefined) return "";
  return `<span class="stale">The stills could not be read: ${esc(problem)} <button data-stills="read">Read again</button></span>`;
}

export function countField(count: number) {
  return `<label class="still-count">How many <input type="number" name="stillCount" min="1" max="${STILLS_COUNT_MAX}" step="1" value="${count}" required title="1 to ${STILLS_COUNT_MAX} stills, each made by its own agent"></label>`;
}

export function generateLabel(count: number, busy: boolean) {
  if (busy) return "Generating stills…";
  return `Generate ${count} ${count === 1 ? "still" : "stills"}`;
}

/** Minutes and seconds from a time the server gave to now, never below zero. */
export function elapsed(since: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One line on where a set is: what its agents are doing, or how it ended. */
export function stillsStatus(set: StillsSet | undefined, now: number) {
  if (!set) return "";
  const total = set.candidates.length;
  const agents = `${total} ${total === 1 ? "agent" : "agents"}`;
  const clock = `<time data-since="${esc(set.time)}">${elapsed(set.time, now)}</time>`;
  if (set.state === "waiting") return `${agents} waiting for a turn · ${clock}`;
  const ended = set.candidates.filter((candidate) => candidate !== null);
  if (set.state === "running")
    return `${total - ended.length} of ${agents} working · ${ended.length} finished · ${clock}`;
  if (set.state === "failed") return `Stills failed: ${esc(set.error ?? "no reason given")}`;
  const pictures = ended.filter((candidate) => "file" in candidate).length;
  if (pictures === total) return "";
  return `${pictures} of ${total} stills made. The others say why not.`;
}

/** The place of an alternate whose agent has not ended, or never will. */
export function agentTile(set: StillsSet, index: number) {
  const words =
    set.state === "waiting" ? "waiting" : set.state === "running" ? "working…" : "did not finish";
  return `<span class="agent ${set.state}"><b>Agent ${index + 1}</b>${words}</span>`;
}

/**
 * Put one element per tile in a gallery, replacing only the tiles that
 * changed, so a picture already shown is not loaded again when another agent
 * ends. A different `owner` (another set, another decision) starts over.
 */
export function tileDrawer() {
  const shown = new WeakMap<HTMLElement, { owner: string; tiles: readonly string[] }>();
  return function draw(gallery: HTMLElement, owner: string, tiles: readonly string[]) {
    const before = shown.get(gallery);
    shown.set(gallery, { owner, tiles });
    if (!before || before.owner !== owner || before.tiles.length !== tiles.length) {
      gallery.innerHTML = tiles.join("");
      return;
    }
    for (const [index, tile] of tiles.entries()) {
      if (tile === before.tiles[index]) continue;
      const old = gallery.children[index];
      if (!old) throw Error(`Missing still ${index + 1}`);
      old.outerHTML = tile;
    }
  };
}

export function stillSets(notify: (message: string) => void) {
  let sets = new Map<string, StillsSet>();
  let count = STILLS_COUNT_DEFAULT;
  /** The read in hand. There is one at a time, so answers are shown in the order of the questions. */
  let reading: Promise<void> | undefined;
  /** Whether the list was asked for again while it was being read. */
  let again = false;
  /** How many times the server was asked for the list. A read's number says what it can know of. */
  let reads = 0;
  /** Sets the server has just taken, each with the number of the last read asked before it was. */
  const taken = new Map<string, { set: StillsSet; after: number }>();
  /** Why the list shown may be out of date, when the server stopped answering. */
  let stale: string | undefined;
  let clock: number | undefined;
  let ticks = 0;
  const listeners: (() => void)[] = [];
  /**
   * A listener that cannot draw is reported, here and in the console. It
   * stops neither the other listeners nor the reading: a list that is not
   * read again is how a button stays held for good.
   */
  function tell() {
    for (const changed of listeners) {
      try {
        changed();
      } catch (error) {
        console.error(error);
        notify(`Showing the stills: ${errorText(error)}`);
      }
    }
  }
  try {
    const kept = Number(localStorage.getItem(COUNT_KEY));
    if (validCount(kept)) count = kept;
  } catch (error) {
    notify(`Cannot read the number of stills: ${errorText(error)}`);
  }
  /**
   * Once a second while a set is being made: the clocks move, and every
   * POLL_TICKS the list is read again, so a page that never hears of a
   * set's end still learns of it. A stale list is read again by hand.
   */
  function tick() {
    for (const time of document.querySelectorAll<HTMLElement>("time[data-since]"))
      time.textContent = elapsed(time.dataset.since!, Date.now());
    ticks += 1;
    // Not while a read is out: the clock never adds to one that the server is slow to answer.
    if (ticks % POLL_TICKS === 0 && stale === undefined && reading === undefined) void refresh();
  }
  function keepTime() {
    const busy = [...sets.values()].some(stillsBusy);
    if (busy && clock === undefined) clock = window.setInterval(tick, 1000);
    if (!busy && clock !== undefined) {
      clearInterval(clock);
      clock = undefined;
      ticks = 0;
    }
  }
  function show(list: StillsSet[], number: number) {
    sets = new Map(list.map((set) => [keyOf(set.for), set]));
    for (const [key, { set, after }] of taken) {
      // A read asked before the server took a set cannot know of it: the set stays as taken.
      if (number <= after) sets.set(key, set);
      else taken.delete(key);
    }
    stale = undefined;
    keepTime();
    tell();
  }
  /**
   * The list, asked for at most READS_MAX times. Each try answers every
   * question asked before it was sent, so a question that comes while the
   * server does not answer adds no try: the bound holds whatever comes.
   */
  async function read(): Promise<{ list: StillsSet[]; number: number } | { problem: string }> {
    let problem = "";
    for (let attempt = 1; attempt <= READS_MAX; attempt += 1) {
      again = false;
      reads += 1;
      const number = reads;
      try {
        return { list: await get<StillsSet[]>("/api/stills"), number };
      } catch (error) {
        problem = errorText(error);
      }
      if (attempt < READS_MAX) await new Promise((done) => setTimeout(done, READ_AGAIN_MS));
    }
    return { problem };
  }
  /** One pass for the questions asked so far, and one more for each that comes during a pass's last try. */
  async function readAll() {
    try {
      do {
        const answer = await read();
        if ("list" in answer) show(answer.list, answer.number);
        else {
          // The list shown is no longer relied on: the owner can go on, and read it again by hand.
          stale = answer.problem;
          notify(`Stills: ${answer.problem}`);
          tell();
        }
      } while (again);
    } finally {
      // In the same turn as the last look at `again`: a question that comes
      // after it finds no read in hand and starts one.
      reading = undefined;
    }
  }
  /**
   * Ask the server for the list, and show its answer. A question asked
   * during a read does not start a second read beside it: it is answered by
   * one more read after it, so no answer can overtake a later one.
   */
  function refresh(): Promise<void> {
    if (reading !== undefined) {
      again = true;
      return reading;
    }
    reading = readAll();
    return reading;
  }
  function choose(value: number) {
    if (!validCount(value)) return false;
    count = value;
    try {
      localStorage.setItem(COUNT_KEY, String(count));
    } catch (error) {
      notify(`Cannot remember the number of stills: ${errorText(error)}`);
    }
    tell();
    return true;
  }
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest('[data-stills="read"]'))
      void refresh();
  });
  return {
    refresh,
    of: (target: StillsTarget) => sets.get(keyOf(target)),
    /** Set while the list shown could not be read again: it is then not to be relied on. */
    get stale() {
      return stale;
    },
    /** Whether stills for a target are being made, as far as the page can know. */
    making: (target: StillsTarget) => stale === undefined && stillsBusy(sets.get(keyOf(target))),
    changed(listener: () => void) {
      listeners.push(listener);
    },
    /** The number of stills the owner last chose: what a box shows before it is changed. */
    get count() {
      return count;
    },
    /** Take the number from its box. False, with the browser's own message, when it is none. */
    take: (input: HTMLInputElement) => input.reportValidity() && choose(input.valueAsNumber),
    /**
     * A set the server has just taken, shown at once as waiting. It asks for
     * the list, and the first answer that can know of the set takes its place.
     */
    expect(target: StillsTarget, job: string, prompt: string, alternates: number) {
      // The list can have the set before the answer that named its job comes: it then stays as it is.
      if (sets.get(keyOf(target))?.job === job) return void refresh();
      const set: StillsSet = {
        for: target,
        job,
        state: "waiting",
        prompt,
        time: new Date().toISOString(),
        candidates: Array.from({ length: alternates }, () => null),
      };
      taken.set(keyOf(target), { set, after: reads });
      sets.set(keyOf(target), set);
      void refresh();
      keepTime();
      tell();
    },
  };
}
