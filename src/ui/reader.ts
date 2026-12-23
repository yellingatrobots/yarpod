// A list that the server projects from the event log, as this page last read
// it. It is read one time after another, so no answer can overtake a later
// one; and while the list says that something is still being made it is read
// again every few seconds, so a page that missed an event still learns of it.
import { esc, errorText } from "./view.ts";
import { get } from "./api.ts";

/** How often a list is asked for again when the server does not answer, and how long between. */
export const READS_MAX = 3;
export const READ_AGAIN_MS = 2000;
/** While something is being made, the list is read again every this many seconds. */
export const POLL_TICKS = 10;

/** Minutes and seconds from a time the server gave to now, never below zero. */
export function elapsed(since: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Said beside a list that could not be read again. Its button reads it again. */
export function staleNotice(list: { stale: string | undefined; what: string }) {
  if (list.stale === undefined) return "";
  return `<span class="stale">${list.what} could not be read: ${esc(list.stale)} <button data-read="${list.what}">Read again</button></span>`;
}

export type Reader<List> = ReturnType<typeof reader<List>>;

export function reader<List>(options: {
  url: string;
  /** What it lists, as it is named to the owner. */
  what: string;
  empty: List;
  /** Whether anything in the list is still being made. */
  busy: (list: List) => boolean;
  notify: (message: string) => void;
}) {
  const { url, what, busy, notify } = options;
  let list = options.empty;
  /** The read in hand. */
  let reading: Promise<void> | undefined;
  /** Whether the list was asked for again while it was being read. */
  let again = false;
  /** Why the list may be out of date, when the server stopped answering. */
  let stale: string | undefined;
  let clock: number | undefined;
  let ticks = 0;
  const listeners: (() => void)[] = [];
  /**
   * A listener that cannot draw is reported, here and in the console. It
   * stops neither the other listeners nor the reading.
   */
  function tell() {
    for (const changed of listeners) {
      try {
        changed();
      } catch (error) {
        console.error(error);
        notify(`Showing ${what.toLowerCase()}: ${errorText(error)}`);
      }
    }
  }
  /** Once a second while something is being made. A stale list is read again by hand. */
  function tick() {
    for (const time of document.querySelectorAll<HTMLElement>("time[data-since]"))
      time.textContent = elapsed(time.dataset.since!, Date.now());
    ticks += 1;
    // Not while a read is out: the clock never adds to one that the server is slow to answer.
    if (ticks % POLL_TICKS === 0 && stale === undefined && reading === undefined) void refresh();
  }
  function keepTime() {
    if (busy(list) && clock === undefined) clock = window.setInterval(tick, 1000);
    if (!busy(list) && clock !== undefined) {
      clearInterval(clock);
      clock = undefined;
      ticks = 0;
    }
  }
  /**
   * The list, asked for at most READS_MAX times. Each try answers every
   * question asked before it was sent, so a question that comes while the
   * server does not answer adds no try: the bound holds whatever comes.
   */
  async function read(): Promise<{ list: List } | { problem: string }> {
    let problem = "";
    for (let attempt = 1; attempt <= READS_MAX; attempt += 1) {
      again = false;
      try {
        return { list: await get<List>(url) };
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
        if ("list" in answer) {
          list = answer.list;
          stale = undefined;
          keepTime();
        } else {
          // The list may be out of date: the page says so, and it is read again by hand.
          stale = answer.problem;
          notify(`${what}: ${answer.problem}`);
        }
        tell();
      } while (again);
    } finally {
      // In the same turn as the last look at `again`: a question that comes
      // after it finds no read in hand and starts one.
      reading = undefined;
    }
  }
  /** Read the list, and show it. Asked during a read, it is answered by one more read after it. */
  function refresh(): Promise<void> {
    if (reading !== undefined) {
      again = true;
      return reading;
    }
    reading = readAll();
    return reading;
  }
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest(`[data-read="${what}"]`))
      void refresh();
  });
  return {
    refresh,
    what,
    get list() {
      return list;
    },
    get stale() {
      return stale;
    },
    changed(listener: () => void) {
      listeners.push(listener);
    },
    tell,
  };
}
