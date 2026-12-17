import { contains, intersect, timecode, type Range } from "../core/time.ts";
import type { Decision, Turn } from "../core/types.ts";
import { bleepMarker, type Tone } from "./bleeps.ts";
import { el, esc, hostName, icon } from "./view.ts";

interface Actions {
  pause: () => void;
  jump: (source: number) => void;
  select: (span: Range) => void;
}
export function script(turns: Turn[], actions: Actions) {
  const pane = el("#words");
  const captions = el("#captions");
  const words = turns
    .flatMap((turn, row) => turn.words.map((word, position) => ({ turn, row, position, ...word })))
    .sort((a, b) => a.range.start - b.range.start);
  let nodes: HTMLElement[];
  let scriptKey = "";
  let cuts: Range[] = [];
  let active = -2;
  let speaking = false;
  let follow = true;
  let drag: number | null = null;
  let draggedTo: number | null = null;
  let selection: Range | null = null;

  function render(decisions: Decision[], tones: Tone[]) {
    cuts = decisions.filter((d) => d.kind === "cut").map((d) => d.range);
    const segments = decisions.filter((d) => d.kind === "segment").sort((a, b) => a.at - b.at);
    const key = JSON.stringify([cuts, segments.map(({ id, at, title }) => [id, at, title]), tones]);
    if (scriptKey === key) return;
    scriptKey = key;
    // Overlapping turns stay intact on paper; only segment breaks split a turn.
    let section = 0;
    const lines = words.map((word, index) => {
      while (section < segments.length && segments[section]!.at <= word.range.start) section++;
      return { word, index, section };
    });
    lines.sort((a, b) => a.section - b.section || a.word.row - b.word.row);
    let next = 0,
      turn: Turn | null = null;
    let html = "";
    // A censored term need not have an exact transcript word.
    const marks = new Map<number, string>();
    const nextWord = { josh: 0, ian: 0 };
    tones.forEach((tone, index) => {
      let i = nextWord[tone.host];
      while (
        i < words.length &&
        (words[i]!.turn.host !== tone.host || words[i]!.range.end <= tone.source.start)
      )
        i++;
      nextWord[tone.host] = i;
      const target = i < words.length ? i : context(tone.source.start);
      marks.set(target, (marks.get(target) ?? "") + bleepMarker(tone, index));
    });
    if (!words.length) html = marks.get(0) ?? "";
    function endLine() {
      if (turn) html += "</p></article>";
      turn = null;
    }
    function breaks(count: number) {
      while (next < count) {
        endLine();
        const d = segments[next++]!;
        html += `<button data-act="select" data-id="${esc(d.id)}" class="break segment">${icon("segment")}${timecode(d.at)}<b>${esc(d.title)}</b></button>`;
      }
    }
    for (const { index, word, section } of lines) {
      breaks(section);
      if (turn !== word.turn) {
        endLine();
        turn = word.turn;
        html += `<article class="turn"><button class="${turn.host}" data-act="source" data-id="${word.range.start}">${hostName[turn.host]} <small>${timecode(word.range.start)}</small></button><p>`;
      }
      const cut = cuts.some((span) => intersect(span, word.range) !== null);
      html += `${marks.get(index) ?? ""}<span data-word="${index}" class="word${cut ? " cut" : ""}">${esc(word.text)}</span> `;
    }
    endLine();
    breaks(segments.length);
    pane.innerHTML = html || "No transcript available";
    nodes = [];
    for (const node of pane.querySelectorAll<HTMLElement>(".word"))
      nodes[Number(node.dataset.word)] = node;
    active = -2;
  }
  function highlight(span: Range | null) {
    selection = span;
    nodes.forEach((node, i) =>
      node.classList.toggle("selected", !!span && intersect(span, words[i]!.range) !== null),
    );
  }
  function center() {
    const node = nodes[active];
    if (!follow || !node || !pane.clientHeight) return;
    const box = node.getBoundingClientRect(),
      area = pane.getBoundingClientRect();
    if (box.top < area.top + 12 || box.bottom > area.bottom - 30)
      pane.scrollTop += box.top - area.top - pane.clientHeight / 3;
  }
  function setFollow(value: boolean) {
    follow = value;
    el('[data-act="follow"]').classList.toggle("on", value);
    if (value) center();
  }
  // Keep the surrounding line in view even when a seek lands between words.
  function context(source: number) {
    let lo = 0,
      hi = words.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (words[mid]!.range.start <= source) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }
  function update(source: number | null) {
    const index = source === null ? -1 : context(source);
    const word = words[index];
    const lit = !!word && source !== null && contains(word.range, source);
    if (active === index && speaking === lit) return;
    nodes[active]?.classList.remove("current");
    active = index;
    speaking = lit;
    if (!word) {
      captions.innerHTML = icon("script") + "<small>Open script</small>";
      return;
    }
    nodes[active]!.classList.toggle("current", speaking);
    if (follow && drag === null) center();
    const { turn, position } = word;
    const start = Math.max(0, Math.min(position - 7, turn.words.length - 17));
    const text = turn.words.slice(start, start + 17).flatMap((w, i) => {
      if (speaking && start + i === position) return `<mark>${esc(w.text)}</mark>`;
      return cuts.some((c) => intersect(w.range, c) !== null) ? [] : esc(w.text);
    });
    captions.innerHTML = `${icon("script")}<b class="${turn.host}">${hostName[turn.host]}</b><span>${text.join(" ")}</span>`;
  }
  pane.addEventListener("wheel", () => setFollow(false), { passive: true });
  pane.onpointerdown = (event) => {
    const target = event.target;
    if (event.button !== 0 || !(target instanceof HTMLElement) || target.dataset.word === undefined)
      return;
    event.preventDefault();
    actions.pause();
    drag = Number(target.dataset.word);
    draggedTo = null;
    pane.setPointerCapture(event.pointerId);
  };
  function dragSelection(event: PointerEvent) {
    if (drag === null) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!(target instanceof HTMLElement) || target.dataset.word === undefined) return;
    const index = Number(target.dataset.word);
    if (draggedTo === index || (draggedTo === null && index === drag)) return;
    draggedTo = index;
    const first = words[drag]!.range,
      last = words[index]!.range;
    actions.select({
      start: Math.min(first.start, last.start),
      end: Math.max(first.end, last.end),
    });
  }
  pane.onpointermove = dragSelection;
  pane.onpointerup = (event) => {
    if (drag === null) return;
    dragSelection(event);
    actions.jump(draggedTo !== null && selection ? selection.start : words[drag]!.range.start);
    drag = null;
  };
  pane.onlostpointercapture = () => {
    drag = null;
  };
  return { render, update, highlight, center, toggleFollow: () => setFollow(!follow) };
}
