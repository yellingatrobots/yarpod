import { emptyNotes } from "../core/defaults.ts";
import { chapterClock, chaptersNow, notesOf, notesText } from "../core/notes.ts";
import type { Frame } from "../core/time.ts";
import type { Chapter, Decision, NotesDecision } from "../core/types.ts";
import { get, type Job } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import type { State } from "./timeline.ts";
import { el, errorText, esc, icon, panel } from "./view.ts";

/** The notes as they would be pasted now; empty while there are none. */
export function notesNow({ decisions, episode, timeline }: State): string {
  const notes = notesOf(decisions);
  if (notes === undefined) return "";
  return notesText(notes.summary, chaptersNow(episode.parts, timeline, notes.chapters));
}

/** One line of the list for each chapter, in the order of the show; one that is not in it comes last. */
export interface Row {
  readonly index: number;
  readonly title: string;
  /** Null for one that an edit left nothing or too little of. */
  readonly out: Frame | null;
}

export function rowsOf({ decisions, episode, timeline }: State): Row[] {
  const chapters = notesOf(decisions)?.chapters ?? [];
  const placed = chaptersNow(episode.parts, timeline, chapters);
  const isPlaced = new Set(placed.map(({ index }) => index));
  return [
    ...placed.map(({ index, out }) => ({ index, title: chapters[index]!.title, out })),
    ...chapters.flatMap(({ title }, index) =>
      isPlaced.has(index) ? [] : [{ index, title, out: null }],
    ),
  ];
}

export function rowMarkup({ index, title, out }: Row, disabled: boolean): string {
  const off = disabled ? " disabled" : "";
  const time =
    out === null
      ? `<span class="tc" title="Too short, without a title, or cut: it is left out">—</span>`
      : `<button class="tc" data-note-act="seek" data-out="${out}" title="Go there">${chapterClock(out)}</button>`;
  return `<li data-index="${index}">${time}<input aria-label="Title of the chapter" maxlength="200" value="${esc(title)}"${off}><button data-note-act="remove" title="Remove the chapter" aria-label="Remove the chapter"${off}>${icon("close")}</button></li>`;
}

/** Where a chapter is among others: at `index` if it is there still, else wherever it went; -1 if nowhere. */
export function placeIn(chapters: readonly Chapter[], about: Chapter, index: number): number {
  const isIt = (chapter: Chapter | undefined) =>
    chapter?.at === about.at && chapter.segment === about.segment && chapter.title === about.title;
  return isIt(chapters[index]) ? index : chapters.findIndex(isIt);
}

/** The notes with one thing about them changed; they are made on first use. */
export function notesWith(
  decisions: readonly Decision[],
  change: Partial<Pick<NotesDecision, "summary" | "chapters" | "heard">>,
): NotesDecision {
  return { ...(notesOf(decisions) ?? emptyNotes()), ...change };
}

interface NotesActions {
  readonly notify: (message: string) => void;
  readonly state: () => State;
  readonly put: (decision: Decision) => Promise<Decision | undefined>;
  readonly seek: (out: Frame) => void;
  /** The frame of the recording at the playhead; null, and said, when there is none. */
  readonly source: () => Frame | null;
}

/** The Notes panel: all it shows is the notes decision's, and every box is saved when it is left. */
export function shownotes(jobs: Jobs, actions: NotesActions) {
  const { notify, state } = actions;
  const root = el("#shownotes");
  const summary = el<HTMLTextAreaElement>("#notes-summary");
  const list = el("#notes-chapters");
  const write = el<HTMLButtonElement>("#write-notes");
  const copy = el<HTMLButtonElement>("#copy-notes");
  const add = el<HTMLButtonElement>("#add-chapter");
  const stale = el("#notes-stale");
  const message = el("#notes-message");
  /** The summary as the decision held it when the panel last looked. */
  let stored = "";
  let shown = "";
  /** The chapters as the list was drawn from them: what a row is about, wherever it is by now. */
  let drawn: readonly Chapter[] = [];
  let writing = false;
  /** What is heard in the show at a revision, as the server names it. */
  let heard: { readonly revision: number; readonly key: string } | null = null;

  const isStale = ({ heard: then }: NotesDecision) =>
    then !== null && heard !== null && heard.key !== then;

  function draw() {
    const now = state();
    const notes = notesOf(now.decisions);
    const has = notes !== undefined && (notes.summary !== "" || notes.chapters.length > 0);
    write.disabled = writing;
    write.ariaBusy = String(writing);
    write.innerHTML = writing
      ? '<span class="wheel" aria-hidden="true"></span>Writing…'
      : `${icon("magic")}${has ? "Write again" : "Write notes"}`;
    copy.disabled = writing || notesNow(now) === "";
    add.disabled = summary.readOnly = writing;
    stale.hidden = writing || !has || !isStale(notes);
    const held = notes?.summary ?? "";
    // Text that was not saved is left alone, so a save that failed loses nothing.
    if (summary.value === stored) summary.value = held;
    stored = held;
    drawList(now);
  }

  function drawList(now: State) {
    const html = rowsOf(now)
      .map((row) => rowMarkup(row, writing))
      .join("");
    if (html === shown) return;
    const active = document.activeElement;
    const at = active !== null && list.contains(active) ? active : null;
    // Never under the owner's typing: it is drawn when that is saved.
    if (at instanceof HTMLInputElement && at.value !== at.defaultValue) return;
    const line = at?.closest<HTMLElement>("li");
    const place = line && at ? [...line.children].indexOf(at) : -1;
    list.innerHTML = shown = html;
    drawn = notesOf(now.decisions)?.chapters ?? [];
    // Whoever goes from box to box with Tab stays where he is.
    const same = list.querySelector(`li[data-index="${line?.dataset.index}"]`)?.children[place];
    if (same instanceof HTMLElement) same.focus();
  }

  /** Whether the notes are still about what is heard; asked only while the panel is open. */
  async function check() {
    const { revision, decisions } = state();
    if (root.hidden || !notesOf(decisions)?.heard || heard?.revision === revision) return;
    try {
      const { heard: key } = await get<{ heard: string }>("/api/notes");
      heard = { revision, key };
      draw();
    } catch (error) {
      notify(errorText(error));
    }
  }

  /** One write at a time: the next starts from the decisions the last one left. */
  let saving: Promise<unknown> = Promise.resolve();
  function save(change: (notes: NotesDecision) => Parameters<typeof notesWith>[1] | null) {
    const run = async () => {
      const { decisions } = state();
      const changed = change(notesWith(decisions, {}));
      if (changed === null) return true;
      return (await actions.put(notesWith(decisions, changed))) !== undefined;
    };
    const saved = saving.then(run, run);
    saving = saved;
    return saved;
  }
  const saveSummary = () =>
    save((notes) => (notes.summary === summary.value ? null : { summary: summary.value }));
  /** Change the chapter that a row was drawn from; `null` takes it away. */
  function saveRow(row: Element, change: (chapter: Chapter) => Chapter | null) {
    const index = Number(row.closest("li")?.dataset.index);
    const about = drawn[index];
    if (about === undefined) return;
    void save(({ chapters }) => {
      const at = placeIn(chapters, about, index);
      if (at === -1) {
        notify("That chapter was changed elsewhere meanwhile. Nothing was changed here.");
        return null;
      }
      const next = change(chapters[at]!);
      return { chapters: chapters.toSpliced(at, 1, ...(next === null ? [] : [next])) };
    });
  }

  async function start() {
    message.textContent = "";
    writing = true;
    draw();
    try {
      // What is typed is in the log first, for Undo to bring back.
      if (!(await saveSummary())) return follow(false);
      await jobs.start("notes", "/api/notes/write", {});
    } catch (error) {
      message.textContent = errorText(error);
      follow(false);
    }
  }
  function follow(now: boolean) {
    writing = now;
    draw();
  }

  write.onclick = () => void start();
  copy.onclick = async () => {
    // Not saved, and he has been told why: the notes on the clipboard would be the old ones.
    if (!(await saveSummary())) return;
    try {
      await navigator.clipboard.writeText(notesNow(state()));
      notify("The show notes are on the clipboard.");
    } catch (error) {
      message.textContent = `They could not be copied: ${errorText(error)}`;
    }
  };
  add.onclick = () => {
    const at = actions.source();
    if (at === null) return;
    const chapter: Chapter = { title: "New chapter", segment: null, at };
    void save(({ chapters }) => ({ chapters: [...chapters, chapter] }));
  };
  el("#notes-fit").onclick = () => {
    if (heard === null) return;
    const { key } = heard;
    void save(() => ({ heard: key }));
  };
  summary.onchange = () => void saveSummary();
  list.onchange = (event) => {
    const box = event.target;
    if (!(box instanceof HTMLInputElement)) return;
    const title = box.value;
    // It is what the box holds from here: a list that is drawn after this may replace it.
    box.defaultValue = title;
    saveRow(box, (chapter) => ({ ...chapter, title }));
  };
  list.onclick = (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (button?.dataset.noteAct === "seek") actions.seek(Number(button.dataset.out));
    if (button?.dataset.noteAct === "remove") saveRow(button, () => null);
  };
  el("#notes").onclick = () => {
    panel(root.hidden ? "shownotes" : undefined);
    draw();
    void check();
  };
  draw();
  return {
    /** The decisions or the show changed. */
    sync() {
      draw();
      void check();
    },
    /** How the job that writes them stands: also one that another page or an earlier start asked for. */
    observe({ kind, state: stands, message: why }: Job) {
      if (kind !== "notes") return;
      if (stands === "running") message.textContent = "";
      if (stands === "failed") message.textContent = why ?? "The show notes were not written.";
      follow(stands === "running");
    },
  };
}
