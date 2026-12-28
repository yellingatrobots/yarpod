import { defaultCutAudio, defaultOpening, emptySlot } from "../core/defaults.ts";
import { PANELS } from "../core/editor.ts";
import {
  contains,
  FRAME_RATE,
  frameToSeconds,
  lengthOf,
  timecode,
  type Range,
} from "../core/time.ts";
import { joinedCut, outOfCuts, segmentsAround } from "../core/around.ts";
import {
  clipAt,
  clipsIn,
  partForClip,
  picturesAlong,
  recordedShare,
  shareClip,
} from "../core/clips.ts";
import { applyOps } from "../core/events.ts";
import { pictureMakesWay } from "../core/pictures.ts";
import type { CutDecision, Decision, HostId, PictureDecision } from "../core/types.ts";
import { varietyOf, VARIETY_RANDOM } from "../core/variety.ts";
import { getPeaks, getPlace, getState, getTurns, listen, save, stepHistory } from "./api.ts";
import { art } from "./art.ts";
import { tones, type Tone } from "./bleeps.ts";
import { connectionStatus, withRetry, type Dispatch } from "./connection.ts";
import { castLines } from "./cast.ts";
import { trimOf } from "./cut-audio.ts";
import { framing } from "./framing.ts";
import { bindInspector } from "./inspector.ts";
import { jobs } from "./jobs.ts";
import {
  focusOf,
  focusedAction,
  historyKey,
  holding,
  leavesPage,
  trimFocus,
  trimTarget,
} from "./keys.ts";
import { learn } from "./learn.ts";
import { shownotes } from "./notes.ts";
import { heardIn, muteOps } from "./mutes.ts";
import { listening } from "./listening.ts";
import { places } from "./place.ts";
import { startingPoint } from "./proposals.ts";
import { slots } from "./slots.ts";
import { player } from "./player.ts";
import { review } from "./review.ts";
import { script } from "./script.ts";
import { moveSting, stingTiming } from "./sting.ts";
import { coverFor, outAtOrAfter, shotAt, sourceAt, type Op, type State } from "./timeline.ts";
import { COUNT_HELP, largeView, stillSets, validCount } from "./stills.ts";
import { trimming } from "./trim.ts";
import { forgetTyped } from "./typed.ts";
import { varietyControls, varietyLike } from "./variety.ts";
import { videoLists } from "./videos.ts";
import {
  audition,
  clock,
  dismissOverlay,
  el,
  errorText,
  hostName,
  icon,
  marker,
  nameOf,
  onPanel,
  ordered,
  panel,
  revealTrim,
} from "./view.ts";
import { voiceOver } from "./voice.ts";
import { ruler, shotLabel, showUpcoming, upcoming, watch } from "./watch.ts";

const message = el("#message");
let timer: number;
function notify(text: string) {
  clearTimeout(timer);
  message.textContent = text;
  timer = window.setTimeout(() => (message.textContent = ""), 5500);
}

function shortcuts(act: Dispatch) {
  document.addEventListener("click", (event) => {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-act]") : null;
    if (target?.dataset.act) act(target.dataset.act, target.dataset.id);
  });
  const held = holding();
  document.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    if (leavesPage(key, event)) event.preventDefault();
    const target = event.target instanceof HTMLElement ? event.target : document.body;
    const focus = focusOf(
      target.localName,
      target instanceof HTMLInputElement ? target.type : "",
      target.matches("[contenteditable]"),
    );
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    if (dialog) {
      if (key === "?" && focus !== "text") dialog.close();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const step = historyKey(key, event, focus);
      if (step === null) return;
      event.preventDefault();
      // One step for each press: a key held down would run through a day's work.
      if (!event.repeat) act(step);
      return;
    }
    if (key === "escape") {
      if (dismissOverlay()) return;
      if (focus === "page") return act("escape");
      if (target instanceof HTMLInputElement && target.matches(".tc")) forgetTyped(target);
      return target.blur();
    }
    if (key === "enter" && focus !== "page" && target.localName !== "textarea")
      return target.blur();
    if (key === " " && target.matches("summary, #retry")) return;
    const action = focusedAction(key, event, focus);
    if (action === null) return;
    event.preventDefault();
    if (held.down(key, action, event.repeat)) act(action, undefined, key);
  });
  document.addEventListener("keyup", (event) => held.up(event.key.toLowerCase()));
}

async function start() {
  const [initial, turns, peaks, place] = await Promise.all([
    getState(),
    getTurns(),
    getPeaks(),
    getPlace(),
  ]);
  let state = initial;
  // Where he was: the page starts from the log, not from a memory of its own.
  const at = places(place, notify);
  // An older server that still runs says none, or says it in one word.
  const varietyNow = () => varietyOf(at.preferences.stillsVariety) ?? VARIETY_RANDOM;
  let board = place.view === "review";
  let scriptOpen = place.script;
  let current =
    state.decisions.find(
      (d) => d.id === place.decision && d.kind !== "art" && d.kind !== "notes",
    ) ?? ordered(state)[0]!;
  /** Where he was before he looked at a mute: he is there again when it is gone. */
  let beforeMute = current.id;
  let markIn: number | null = place.marks?.start ?? null,
    markOut: number | null = place.marks?.end ?? null;
  let saving = false,
    announced = state.revision;
  const video = el<HTMLVideoElement>("#monitor video");
  const preview = player(video, state, (why) => (el("#problem").textContent = why));
  const track = ruler(state, peaks, seek, (id) => select(id, false), notify, at, {
    mute: (host, out) => mute(host, heardIn(preview.state, host, out)),
    unmute,
  });
  const hearing = listening(preview, {
    show: () => state,
    selected: () => current,
    changed: timeline,
    notify,
    places: at,
  });
  function seek(out: number) {
    hearing.seek(out);
  }
  const jump = (source: number) => seek(outAtOrAfter(preview.state, source));
  const transcript = script(turns, {
    pause: preview.pause,
    jump,
    select: (span) => {
      markIn = span.start;
      markOut = span.end;
      marksChanged();
    },
  });
  for (const node of document.querySelectorAll<HTMLElement>("[data-icon]"))
    node.insertAdjacentHTML("afterbegin", icon(node.dataset.icon!));
  el("#episode").textContent = `/　Episode ${state.episode.number}`;
  message.textContent = "";

  function atPlayhead() {
    const source = sourceAt(preview.state, preview.frame());
    if (source === null) notify("This frame is not part of the recording. Move to a host shot.");
    return source;
  }
  function marked(): Range | null {
    return markIn !== null && markOut !== null && markIn < markOut
      ? { start: markIn, end: markOut }
      : null;
  }
  function marksChanged() {
    at.mark(markIn === null ? null : { start: markIn, end: marked()?.end ?? null });
    drawSelection();
  }
  function drawSelection() {
    const selection = el("#selection");
    const span = marked();
    transcript.highlight(span);
    selection.hidden = markIn === null;
    track.selection(markIn === null ? null : (span ?? { start: markIn, end: markIn }));
    if (markIn === null) return;
    const info = span
      ? `– ${timecode(span.end)} · ${frameToSeconds(lengthOf(span)).toFixed(2)}s`
      : "· Mark out with O";
    selection.innerHTML = `<span>Source ${timecode(markIn)} ${info}</span>${span ? `<button data-act="cut" class="primary">Cut</button><button data-act="picture">Picture</button><button data-act="mute-josh" title="Mute Josh here (Q)">Mute Josh</button><button data-act="mute-ian" title="Mute Ian here (W)">Mute Ian</button>` : ""}<button data-act="clear" title="Clear marks" aria-label="Clear marks">${icon("close")}</button>`;
  }
  function mark(action: string) {
    const source = atPlayhead();
    if (source === null) return;
    if (action === "in") {
      markIn = source;
      markOut = null;
    } else if (markIn === null || source <= markIn)
      return notify("Mark in first, then move forward to mark out.");
    else markOut = source;
    marksChanged();
  }

  let lastFrame = -1,
    lastControls = "",
    lastNext = "";
  function display() {
    const out = preview.frame();
    if (out !== lastFrame) {
      lastFrame = out;
      el("#clock").textContent = timecode(out);
      track.move(out);
      el("#bug").textContent = shotLabel(preview.state, out);
      const shot = shotAt(preview.state.timeline, out);
      const isShare = shot?.source.kind === "hosts" && shot.source.layout.kind === "share";
      const isPlaced = isShare && shot.decision === current.id;
      const isShared =
        isPlaced && current.kind === "picture" && clipsIn(state.decisions, current) > 1;
      el("#adjust").hidden =
        !isShare || preview.state.without !== undefined || (isPlaced && !isShared);
      el("#adjust span").textContent = isShared ? "Adjust this clip only" : "Adjust share";
      transcript.update(sourceAt(preview.state, out));
      const { next, seconds } = upcoming(preview.state, out);
      const key = `${next?.id}:${seconds}`;
      if (lastNext !== key) {
        showUpcoming(next, seconds);
        lastNext = key;
      }
    }
    frames.track();
    const { rate, looping } = preview;
    const controls = `${rate}:${looping}:${video.muted}`;
    if (lastControls === controls) return;
    lastControls = controls;
    el("#rate").textContent = rate && rate !== 1 ? `${rate}×` : "";
    el("#play").innerHTML = icon(rate ? "pause" : "play");
    el('[data-act="mute"]').innerHTML = icon(video.muted ? "mute" : "audio");
    for (const node of document.querySelectorAll('[data-act="loop"]')) {
      node.classList.toggle("on", looping);
      node.innerHTML = icon("loop") + (looping ? "Stop loop" : "Loop edit");
    }
  }
  async function put(d: Decision) {
    const next = await commit([{ op: "put", decision: d }]);
    return next?.decisions.find((item) => item.id === d.id);
  }
  /**
   * What putting a cut comes to: the cuts it overlaps become part of it, and
   * the segments it covers and those at its Start come along.
   */
  function cutOps(asked: CutDecision) {
    const { cut, gone } = joinedCut(state.decisions, asked);
    const rest = state.decisions.filter(({ id }) => !gone.includes(id));
    const before = rest.find((d): d is CutDecision => d.kind === "cut" && d.id === cut.id);
    const moved = segmentsAround(rest, cut, before?.range ?? null);
    const ops: Op[] = [
      ...gone.map((id): Op => ({ op: "remove", id })),
      ...moved.map((decision): Op => ({ op: "put", decision })),
      { op: "put", decision: cut },
    ];
    if (gone.length > 0) notify("Overlapping cuts were combined into one.");
    return { ops, moved };
  }
  async function putCut(cut: CutDecision) {
    const next = await commit(cutOps(cut).ops);
    return next?.decisions.find((item) => item.id === cut.id);
  }
  const work = jobs(
    notify,
    () => proposals.list(),
    () => slot.draw(),
    (id) => {
      const d = state.decisions.find((item) => item.id === id);
      return d && nameOf(d);
    },
  );
  const proposals = startingPoint(work, () => state, apply, notify);
  const focus = trimFocus();
  const voice = voiceOver(work, {
    focus,
    selected: () => current,
    state: () => state,
    frame: () => (preview.state.without ? null : preview.frame()),
    seek(out) {
      // A take has a position only on the finished show's clock.
      if (preview.state.without) hearing.leave();
      seek(out);
    },
    apply,
    notify,
    pause() {
      hearing.leave();
      preview.setLoop(null);
      preview.pause();
    },
    async save(d) {
      if (saving) return "busy";
      return put(d);
    },
  });
  const lesson = learn(work, notify, () => voice.busy);
  const stills = stillSets(notify, {
    get count() {
      return at.preferences.stillsCount;
    },
    prefer: (count) => at.prefer("stillsCount", count),
    get variety() {
      return varietyNow();
    },
  });
  const videos = videoLists(notify);
  const cast = castLines(notify);
  const variety = varietyControls({
    get variety() {
      return varietyNow();
    },
    prefer(chosen) {
      at.prefer("stillsVariety", chosen);
      stills.tell();
    },
  });
  // A video of a series plays, without its sound, for as long as the mouse is on it.
  for (const [type, on] of [
    ["mouseover", true],
    ["mouseout", false],
  ] as const)
    document.addEventListener(type, (event) => {
      if (!(event.target instanceof HTMLVideoElement) || !event.target.closest("#videos")) return;
      // It can be left before it began to play: that is no fault of it.
      if (on) event.target.play().catch(() => undefined);
      else event.target.pause();
    });
  largeView({
    like: (style) => {
      variety.set(varietyLike(style));
      notify("Variety is set to this still's style: Generate makes more like it.");
    },
    plays: () => preview.pause(),
    count: () => at.preferences.stillsCount,
    async alter({ job, index, prompt, count }) {
      const set = stills.set(job);
      const result = set?.candidates[index];
      if (!set || !result || !("file" in result)) {
        notify("That picture is no longer there.");
        return false;
      }
      if (!validCount(count)) {
        notify(COUNT_HELP);
        return false;
      }
      const target = set.for;
      const url =
        "slot" in target
          ? `/api/slots/${encodeURIComponent(target.slot)}/stills`
          : `/api/art/${target.art}/stills`;
      const slot = "slot" in target ? target.slot : undefined;
      try {
        await work.start(
          "stills",
          url,
          { prompt, count, from: result.file },
          { ...(slot === undefined ? {} : { slot }), finish: () => void stills.refresh() },
        );
      } catch (error) {
        notify(errorText(error));
        return false;
      }
      void stills.refresh();
      notify("Altering the still. What comes of it is at the top of the list.");
      return true;
    },
  });
  const titlePreference = { cover: "coverTitle", thumbnail: "thumbnailTitle" } as const;
  const artwork = art(work, {
    notify,
    decisions: () => state.decisions,
    undo: () => state.undo,
    apply,
    put,
    stills,
    title: (kind) => at.preferences[titlePreference[kind]],
    preferTitle: (kind, titled) => at.prefer(titlePreference[kind], titled),
  });
  const notes = shownotes(work, { notify, state: () => state, put, seek, source: atPlayhead });
  const slot = slots(work, {
    state: () => state,
    selected: () => current,
    put,
    apply,
    notify,
    stills,
    videos,
  });
  videos.changed(() => slot.draw());
  stills.changed(() => {
    slot.draw();
    artwork.draw();
  });
  const trim = trimming({
    focus,
    selected: () => current,
    state: () => state,
    turns,
    source: atPlayhead,
    jump,
    preview,
    hearing,
    saving: () => saving,
    put: putCut,
    async saveSegment(segment) {
      if (saving) return "busy";
      const accepted = await put(segment);
      return accepted?.kind === "segment" ? accepted : undefined;
    },
    notify,
  });
  const stingRow = stingTiming({
    preview,
    selected: () => current,
    state: () => state,
    busy: () => voice.busy,
    seek: hearing.seek,
    async save(segment) {
      if (saving) return "busy";
      const accepted = await put(segment);
      return accepted?.kind === "segment" ? accepted : undefined;
    },
    notify,
  });
  const frames = framing({
    preview,
    selected: () => current,
    state: () => state,
    async save(picture) {
      if (saving) return "busy";
      const accepted = await put(picture);
      return accepted?.kind === "picture" ? accepted : undefined;
    },
    notify,
  });
  function bindEditor() {
    hearing.bind();
    frames.draw();
    trim.draw();
    stingRow.draw();
    bindInspector(el(".editor"), state, current, {
      jump,
      notify,
      source: atPlayhead,
      trim: trim.button,
      typed: trim.typed,
      sting: stingRow,
      put,
      placing() {
        const { id } = current;
        if (!frames.isPending(id)) return null;
        return frames.drain().then(() => state.decisions.find((d) => d.id === id));
      },
      slot: slot.action,
    });
  }
  // Blurring a text field can save before pointerup. Replacing the next button
  // between pointerdown and click would silently discard the click.
  let pressed = false;
  let redrawPending = false;
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Element && !event.target.closest(".panel,header [aria-controls]"))
        panel();
      pressed = true;
    },
    true,
  );
  function released() {
    pressed = false;
    if (redrawPending)
      window.setTimeout(() => {
        if (redrawPending) render();
      }, 0);
  }
  document.addEventListener("pointerup", released);
  document.addEventListener("pointercancel", released);
  window.addEventListener("blur", released);

  function render(center = false) {
    redrawPending = false;
    document.body.classList.toggle("board", board);
    document.body.classList.toggle("script", scriptOpen);
    for (const [action, active] of [
      ["watch", !board],
      ["review", board],
      ["script", scriptOpen],
    ] as const)
      el(`header [data-act="${action}"]`).setAttribute("aria-pressed", String(active));
    const stack = el("#stack");
    const scroll = stack.scrollTop;
    const focus = document.activeElement;
    const input =
      focus instanceof HTMLTextAreaElement || focus instanceof HTMLInputElement ? focus : null;
    if (board) review(state, current);
    else watch(state, current);
    bindEditor();
    voice.draw();
    slot.draw();
    cast.draw();
    variety.draw();
    stack.scrollTop = center && board ? 0 : scroll;
    if (input && !input.readOnly && !input.isConnected && !center) {
      const replacement = stack.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[name="${input.name}"]`,
      );
      if (replacement) {
        replacement.value = input.value;
        replacement.focus({ preventScroll: true });
        if (input.selectionStart !== null)
          replacement.setSelectionRange(input.selectionStart, input.selectionEnd);
      }
    }
    if (center) {
      el(board ? "#strip .active" : "#stack .active").scrollIntoView({
        block: !board && "slot" in current ? "start" : "nearest",
        inline: "nearest",
      });
      revealTrim();
    }
    drawHistory();
    el("#rail .count").textContent = String(ordered(state).length);
    el("#total").textContent = `/ ${clock(preview.state.timeline.frames)}`;
    lastFrame = -1;
    lastNext = lastControls = "";
    display();
    transcript.center();
  }
  let markers: Tone[] = [];
  function updateTrack() {
    const screen = preview.state;
    const transition =
      "slot" in current && (current.slot.video || current.slot.voiceOver)
        ? audition(screen, current, "around", hearing.roll)
        : null;
    track.update(screen, markers, preview.frame(), hearing.pass ?? undefined, transition);
  }
  function timeline() {
    lastFrame = -1;
    lastNext = "";
    hearing.draw();
    const screen = preview.state;
    el("#total").textContent = `/ ${clock(screen.timeline.frames)}`;
    markers = tones(screen);
    el("#bleep-help").textContent = markers.length
      ? "Click ♪ to hear a bleep."
      : "No bleeps in this episode.";
    updateTrack();
    transcript.render(screen.decisions, markers);
    drawSelection();
  }
  /** Take the decisions as they are now. `own` is an edit of this page: it gives no slot another name. */
  function apply(next: State, selectId?: string, own = false) {
    if (next.revision <= state.revision) return;
    state = next;
    // A proposal can: what was made for a slot is listed under its new one.
    if (!own) {
      void stills.refresh();
      void videos.refresh();
      void work.refresh();
    }
    const previous = current;
    current = next.decisions.find((d) => d.id === (selectId ?? current.id)) ?? ordered(state)[0]!;
    hearing.revise(previous.id === current.id);
    timeline();
    artwork.sync();
    notes.sync();
    cast.draw();
    variety.draw();
    proposals.compare();
    if (previous.id !== current.id && (!el("#picker").hidden || !el("#results").hidden)) panel();
    if (
      pressed &&
      current.id === previous.id &&
      current.kind === previous.kind &&
      !!trimOf(current) === !!trimOf(previous)
    ) {
      bindEditor();
      redrawPending = true;
    } else render(selectId !== undefined);
  }
  async function refresh(revision?: number) {
    if (revision !== undefined) {
      announced = Math.max(announced, revision);
      if (saving || revision <= state.revision) return state.revision;
    }
    try {
      apply(await getState());
    } catch (error) {
      notify(errorText(error));
    }
    return state.revision;
  }
  /** Resolves when the change that is being saved has been, or has failed. */
  let saved: Promise<unknown> = Promise.resolve();
  /** Ask for one change to the decisions at a time, and take the answer. */
  async function changing<Answer>(
    ask: (changedTo: (decision: string) => void) => Promise<Answer>,
  ): Promise<Answer | undefined> {
    saving = true;
    try {
      const answer = ask(at.changing());
      saved = answer.catch(() => undefined);
      return await answer;
    } catch (error) {
      notify(errorText(error));
      render();
      await refresh();
    } finally {
      saving = false;
      if (announced > state.revision) await refresh(announced);
    }
  }
  /** An edit takes along the edges of the picture decisions that are in it. */
  function withPictures(asked: Op[]): Op[] {
    const after = applyOps(state.decisions, asked) as Decision[];
    const { changed, gone } = picturesAlong(state.episode, state.decisions, after);
    // First: the change is named after the last.
    return [
      ...gone.map((id): Op => ({ op: "remove", id })),
      ...changed.map((decision): Op => ({ op: "put", decision })),
      ...asked,
    ];
  }
  async function commit(asked: Op[], selectId?: string) {
    if (saving) {
      notify("Still saving. Try this edit again.");
      return;
    }
    const ops = withPictures(asked);
    return changing(async (changedTo) => {
      const next = await save(state.revision, ops);
      const changed = ops.at(-1);
      if (changed?.op === "put") changedTo(changed.decision.id);
      if (selectId !== undefined) {
        markIn = markOut = null;
        marksChanged();
        if (!board) openScript(false);
      }
      apply(next, selectId, true);
      return next;
    });
  }
  let muting: Promise<unknown> = Promise.resolve();
  /** Edits of the mutes wait for what is being saved, and for each other: he does many in a row. */
  function inTurn(edit: () => Promise<void>) {
    muting = muting
      .then(async () => {
        while (saving) {
          await saved;
          await new Promise((done) => setTimeout(done, 20));
        }
        await edit();
      })
      .catch((error: unknown) => notify(errorText(error)));
  }
  /** Mute a host in ranges of the recording. What is selected and what plays stay as they are. */
  function mute(host: HostId, ranges: readonly Range[]) {
    if (ranges.length === 0) return notify(`${hostName[host]} is not heard there.`);
    inTurn(async () => {
      const ops = muteOps(state.decisions, host, ranges, () => crypto.randomUUID());
      if (!(await commit(ops))) return;
      // The change is at the mute, and he is not.
      at.select(current.id);
      const frames = ranges.reduce((sum, range) => sum + lengthOf(range), 0);
      notify(`${hostName[host]} muted for ${frameToSeconds(frames).toFixed(2)}s.`);
    });
  }
  function muteMarked(host: HostId) {
    const range = marked();
    if (!range)
      return notify(
        `Mark a range with I and O, or hold Shift and drag over ${hostName[host]}’s sound.`,
      );
    markIn = markOut = null;
    marksChanged();
    mute(host, [range]);
  }
  function unmute(id: string) {
    inTurn(async () => {
      if (!state.decisions.some((d) => d.id === id)) return;
      const back = current.id === id && state.decisions.some((d) => d.id === beforeMute);
      if (await commit([{ op: "remove", id }], back ? beforeMute : undefined)) notify("Unmuted.");
    });
  }
  async function step(direction: "undo" | "redo") {
    // A click on Undo leaves a box, which saves it: that is the edit he means. A move
    // waits a moment before it is saved; one that is refused has said why, and that is all.
    await saved;
    const waits = trim.pending() || voice.pending() || stingRow.pending() || frames.pending();
    const before = state.revision;
    try {
      await Promise.all([trim.drain(), voice.drain(), stingRow.drain(), frames.drain()]);
    } catch (error) {
      return notify(errorText(error));
    }
    if (waits && state.revision === before) return;
    if (saving) return notify("Still saving. Try again.");
    await changing(async (changedTo) => {
      const { state: next, label, decision, kept } = await stepHistory(direction, state.revision);
      if (decision !== null) changedTo(decision);
      apply(next, decision ?? undefined);
      const stays = kept.length
        ? `. ${kept.join(", ")} stays: something was made for it since`
        : "";
      notify(`${direction === "undo" ? "Undone" : "Done again"}: ${label}${stays}`);
    });
  }
  /** The two buttons say what they would do. */
  function drawHistory() {
    for (const [direction, name, keys] of [
      ["undo", "Undo", "Ctrl+Z"],
      ["redo", "Redo", "Ctrl+Shift+Z"],
    ] as const) {
      const label = state.history?.[direction] ?? null;
      const button = el<HTMLButtonElement>(`header [data-act="${direction}"]`);
      button.disabled = label === null;
      button.title =
        label !== null
          ? `${name}: ${label} (${keys})`
          : state.history
            ? `Nothing to ${direction}`
            : `Restart yarpod to get ${name}`;
    }
  }
  /** Put a picture decision, which takes its frames from those that are there. */
  function putPicture(picture: PictureDecision) {
    const { changed, gone } = pictureMakesWay(state.decisions, picture, () => crypto.randomUUID());
    const ops: Op[] = [
      ...gone.map((id): Op => ({ op: "remove", id })),
      ...[...changed, picture].map((decision): Op => ({ op: "put", decision })),
    ];
    void commit(ops, picture.id);
  }
  const pictureAt = (at: number) =>
    state.decisions.find(
      (d): d is PictureDecision => d.kind === "picture" && contains(d.range, at),
    );
  /**
   * The share that shows at a source frame, as it is laid out there, and whether the covers
   * of cuts are on; null where none does.
   */
  function shareShown(at: number) {
    const placed = pictureAt(at);
    const shown = placed ?? {
      layout: recordedShare(state.episode, at)?.layout,
      covers: true as const,
    };
    const { layout, covers } = shown;
    return layout?.kind === "share" ? { layout, ...(covers ? { covers } : {}) } : null;
  }
  /** Over the marks: the share that is there, to be placed anew, or else one host alone. */
  async function pictureOver(range: Range) {
    // A share that was only just moved is taken as it is now; not when that move was lost.
    if (!(await frames.drain())) return;
    const base = { origin: "user" as const, reason: "", id: crypto.randomUUID() };
    const shown = shareShown(range.start);
    // Shares of two parts can have one name.
    const isOnePart = state.episode.parts.some(
      ({ offset, frames: length }) => offset <= range.start && range.end <= offset + length,
    );
    if (shown && isOnePart && shareShown(range.end - 1)?.layout.share === shown.layout.share)
      return putPicture({ ...base, kind: "picture", range, ...shown });
    const { host } = coverFor(turns, range.start).before;
    putPicture({ ...base, kind: "picture", range, layout: { kind: "single", host } });
  }
  /**
   * The decision that lays out the share in the clip at the playhead: the one there is, or a
   * new one. One that shows in other clips too leaves this one to a decision of its own.
   */
  async function adjustShare() {
    const at = atPlayhead();
    if (at === null || !(await frames.drain())) return;
    if (!clipAt(state.decisions, at)) return notify("The show does not play this frame.");
    const base = { origin: "user" as const, reason: "", id: crypto.randomUUID() };
    const placed = pictureAt(at);
    if (placed) {
      if (placed.layout.kind !== "share" || clipsIn(state.decisions, placed) < 2)
        return select(placed.id, false);
      preview.pause();
      return putPicture({ ...placed, ...base, range: partForClip(state.decisions, placed, at) });
    }
    const clip = shareClip(state.episode, state.decisions, at);
    if (clip === null)
      return notify("Mark a range with I and O, or move the playhead onto a screen share.");
    preview.pause();
    putPicture({ ...base, kind: "picture", ...clip, covers: true });
  }
  const adjusting = () => {
    adjustShare().catch((error: unknown) => notify(errorText(error)));
  };
  const creations = new Set([
    "cut",
    "picture",
    "adjust",
    "segment",
    "coldOpen",
    "opening",
    "closing",
  ]);
  function create(kind: string) {
    if (kind === "adjust") return adjusting();
    const base = { origin: "user" as const, reason: "", id: crypto.randomUUID() };
    const slot = emptySlot();
    let decision: Decision;
    const ops: Op[] = [];
    if (kind === "segment") {
      const source = atPlayhead();
      if (source === null) return;
      const at = outOfCuts(state.decisions, source);
      const audio = defaultCutAudio();
      decision = { ...base, kind, stop: at, at, title: "New segment", slot, audio };
    } else if (kind === "closing") {
      const existing = state.decisions.find((d) => d.kind === "closing");
      if (existing) return select(existing.id, false);
      decision = { ...base, kind, slot };
    } else if (kind === "opening") {
      const existing = state.decisions.find((d) => d.kind === "opening");
      if (existing) return select(existing.id, true);
      decision = defaultOpening(base.id);
    } else {
      const range = marked();
      if (kind === "picture" && range) {
        pictureOver(range).catch((error: unknown) => notify(errorText(error)));
        return;
      }
      if (kind === "picture") return adjusting();
      if (!range) return notify("Mark a range with I and O, or drag across words in the script.");
      const cover = coverFor(turns, range.start);
      if (kind === "cut") {
        decision = { ...base, kind, range, cover, certainty: "certain", audio: defaultCutAudio() };
        const { ops: steps, moved } = cutOps(decision);
        if (moved.length > 0) {
          const names = moved.map(({ title }) => `“${title}”`).join(", ");
          notify(`${names} now starts exactly at the cut.`);
        }
        void commit(steps, decision.id);
        return;
      } else if (kind === "coldOpen") {
        const show = state.decisions.find((d) => d.kind === "show")!;
        const old = state.decisions.find((d) => d.kind === "coldOpen");
        decision = { ...base, kind, id: old?.id ?? base.id, range };
        ops.push({ op: "put", decision: { ...show, range: { ...show.range, start: range.end } } });
      } else throw Error(`Unknown decision: ${kind}`);
    }
    ops.push({ op: "put", decision });
    void commit(ops, decision.id);
  }
  function openScript(open: boolean) {
    scriptOpen = open;
    at.look({ script: open });
  }
  function select(id: string, seek: boolean) {
    const decision = state.decisions.find((d) => d.id === id);
    if (!decision) throw Error(`Missing decision ${id}`);
    const looping = preview.looping;
    hearing.leave();
    current = decision;
    if (decision.kind !== "mute") beforeMute = id;
    at.select(id);
    if (!board) openScript(false);
    const out = marker(state, current);
    const span = audition(state, current, "around", hearing.roll);
    if (!seek) preview.setLoop(null);
    else if (out === undefined || !span) {
      preview.setLoop(null);
      notify("This decision has no frames in the finished show.");
    } else if (looping && trimOf(current)) void hearing.play("around", true);
    else if (
      looping &&
      "slot" in current &&
      current.slot.voiceOver &&
      (current.kind === "closing" || current.slot.video)
    )
      hearing.transition(true);
    else if (looping) preview.audition(span, true);
    else preview.seek(current.kind === "cut" ? span.start : out);
    if (seek) updateTrack();
    render(true);
  }
  function switchView(toBoard: boolean) {
    if (board === toBoard) return;
    board = toBoard;
    at.look({ view: board ? "review" : "watch" });
    openScript(board);
    render(true);
    updateTrack();
  }
  function act(action: string, id = "") {
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    if (dialog) dialog.close();
    if (
      action === "dismiss" ||
      (action === "escape" && document.querySelector(".panel:not([hidden])"))
    )
      return panel();
    if (
      (action === "select" ||
        action === "next" ||
        action === "previous" ||
        action === "upcoming") &&
      (!el("#picker").hidden || !el("#results").hidden)
    )
      panel();
    if (creations.has(action)) return create(action);
    switch (action) {
      case "watch":
      case "review":
      case "switch":
        return switchView(action === "switch" ? !board : action === "review");
      case "script":
        openScript(!scriptOpen);
        render();
        return;
      case "undo":
      case "redo":
        void step(action);
        return;
      case "follow":
        return transcript.toggleFollow();
      case "close":
        return;
      case "escape":
        if (scriptOpen) {
          openScript(false);
          render();
          return;
        }
        return act("clear");
      case "add":
      case "help":
        return el<HTMLDialogElement>(`#${action}`).showModal();
      case "inspect":
        panel();
        if (!state.decisions.some((d) => d.id === id)) return notify("The slot no longer exists.");
        return select(id, false);
      case "bleep": {
        // Leaving a restored cut redraws the markers for the finished show.
        hearing.leave();
        const out = markers[Number(id)]?.out;
        if (!out) return notify("This bleep is not in the finished show.");
        return hearing.hear({
          start: Math.max(0, out.start - FRAME_RATE),
          end: Math.min(preview.state.timeline.frames, out.end + FRAME_RATE),
        });
      }
      case "play":
        return preview.toggle();
      case "pause":
        return preview.pause();
      case "reverse":
        return hearing.reverse(Math.max(-4, Math.min(-1, preview.rate * 2)));
      case "shuttle":
        return preview.play(Math.min(4, Math.max(1, preview.rate * 2)));
      case "back":
      case "forward":
        return hearing.step(action === "back" ? -1 : 1);
      case "mute":
        video.muted = !video.muted;
        return;
      case "full":
        video.requestFullscreen().catch((error) => notify(errorText(error)));
        return;
      case "source":
        return jump(Number(id));
      case "seek":
        hearing.leave();
        return preview.seek(Number(id));
      case "in":
      case "out":
        return mark(action);
      case "clear":
        markIn = markOut = null;
        return marksChanged();
      case "mute-josh":
        return muteMarked("josh");
      case "mute-ian":
        return muteMarked("ian");
      case "remove":
        if (current.kind === "mute") return unmute(current.id);
        void commit([{ op: "remove", id: current.id }]);
        return;
      case "select":
        return select(id, true);
      case "upcoming": {
        const { next } = upcoming(preview.state, preview.frame());
        if (next) select(next.id, false);
        return;
      }
      case "previous":
      case "next": {
        const list = ordered(state, current);
        const index =
          (list.indexOf(current) + (action === "previous" ? -1 : 1) + list.length) % list.length;
        return select(list[index]!.id, true);
      }
      default:
        throw Error(`Unknown action: ${action}`);
    }
  }
  const sting = {
    preview,
    selected: () => current,
    state: () => state,
    busy: () => voice.busy,
    save: put,
    notify,
  };
  function playEdit(loop: boolean) {
    if (trimOf(current)) {
      if (loop && preview.looping) return preview.stopRepeating();
      return void hearing.play(loop ? (hearing.mode ?? "around") : "around", loop);
    }
    if ("slot" in current && current.slot.voiceOver) {
      if (loop && preview.looping) return preview.stopRepeating();
      return hearing.transition(loop);
    }
    if (loop && preview.looping) return preview.setLoop(null);
    const span = audition(state, current);
    if (span) preview.audition(span, loop);
    else notify("This decision has no frames in the finished show.");
  }
  const playback = new Set([
    "play",
    "back",
    "forward",
    "shuttle",
    "reverse",
    "preview",
    "loop",
    "bleep",
    "uncut",
    "only",
    "around",
  ]);
  function edit(action: string, id?: string, key?: string) {
    if (voice.busy && playback.has(action)) return notify("Finish the recording before playing.");
    const target = trimTarget(action, current, voice.busy, focus);
    if (target === "busy") return notify("Finish the recording before trimming.");
    if (target === "voice") return voice.key(action, key);
    if (target === "cut") return trim.key(action, key);
    if (action === "sting") {
      if (voice.busy) return notify("Finish the recording before moving the sting.");
      // A move from the sting's row that waits to be saved comes first.
      return void stingRow
        .drain()
        .then(() => moveSting(sting))
        .catch((error: unknown) => notify(errorText(error)));
    }
    if (["zoom-in", "zoom-out", "fit"].includes(action)) return track.zoom(action);
    if (action === "uncut" || action === "only" || action === "around")
      return void hearing.play(action);
    if (
      action === "leave" ||
      (action === "escape" && !document.querySelector(".panel:not([hidden])"))
    ) {
      if (hearing.leave()) return;
      if (action === "leave") return;
    }
    if (action === "loop" || action === "preview") return playEdit(action === "loop");
    act(action, id);
  }
  if (board || place.decision !== null) {
    const start = audition(state, current, "around", hearing.roll)?.start;
    preview.seek((board || current.kind === "cut" ? start : marker(state, current)) ?? 0);
  }
  timeline();
  render(true);
  // The panel he had open, by its own button: that also reads what it shows.
  const panelButton = {
    proposals: "#starting",
    artwork: "#art",
    shownotes: "#notes",
    lesson: "#learn",
    tray: "#jobs",
  };
  onPanel((id) => at.look({ panel: PANELS.find((name) => name === id) ?? null }));
  // The lesson's opens when the server has said that it still waits.
  let lessonOpen = place.panel === "lesson";
  if (place.panel !== null && !lessonOpen) el(panelButton[place.panel]).click();
  const retry = listen(
    refresh,
    connectionStatus(state.episode.number),
    (job) => {
      work.receive(job);
      voice.observe(job);
      notes.observe(job);
      // Every word of a stills job means its set moved.
      if (job.kind === "stills") void stills.refresh();
      if (job.kind === "video" || job.kind === "bakeoff") void videos.refresh();
    },
    () => {
      void stills.refresh();
      void videos.refresh();
      // A video can have ended while the server was not heard.
      void work.balance();
      void work.account();
      void work.refresh().then((list) => {
        if (!list) return;
        voice.adopt(list);
        const written = list.findLast(({ kind }) => kind === "notes");
        if (written) notes.observe(work.latest(written.job) ?? written);
        void lesson.adopt(list, lessonOpen);
        lessonOpen = false;
      });
    },
  );
  shortcuts(withRetry(retry, edit));
  function tick(stamp: number) {
    preview.tick(stamp);
    voice.tick(stamp);
    display();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
start().catch((error) => {
  message.textContent = errorText(error);
  console.error(error);
});
