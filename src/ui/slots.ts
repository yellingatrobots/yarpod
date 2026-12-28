import { BUMPER_SECONDS_DEFAULT, CLOSING_SECONDS_DEFAULT, videoSecondsOf } from "../core/rules.ts";
import type { Decision, Slot } from "../core/types.ts";
import { VARIETY_OFF, type Variety } from "../core/variety.ts";
import { setupContext, type Setup } from "../core/setups.ts";
import { get, post, type Model, type StillsSet } from "./api.ts";
import { afterCost, credited, dollars, type Jobs } from "./jobs.ts";
import {
  compareVideos,
  failure,
  fileUrl,
  lengths,
  modelLabel,
  picker,
  price,
  type Seconds,
} from "./models.ts";
import { staleNotice } from "./reader.ts";
import {
  agentTile,
  COUNT_HELP,
  drawPlan,
  galleryDrawer,
  tileDrawer,
  generateLabel,
  pickedFile,
  pictureTile,
  planOf,
  validCount,
  type StillSets,
} from "./stills.ts";
import type { State } from "./timeline.ts";
import { bakeoffStatus, videoStatus, type VideoLists, takesOf, videoTiles } from "./videos.ts";
import { el, enhanceLabel, errorText, esc, icon, nameOf } from "./view.ts";

type Slotted = Extract<Decision, { slot: Slot }>;
type Prompt = "stillPrompt" | "motionPrompt";
type Generation = "stills" | "video" | "bakeoff";
/**
 * What is on its way for a slot. What was made, picked or refused is not
 * here: it is in the decision and in the lists that the server projects.
 */
interface Work {
  pending: Set<Prompt | Generation | "choice">;
  messages: Partial<Record<Generation, string>>;
}
interface Actions {
  state: () => State;
  selected: () => Decision;
  put: (d: Decision) => Promise<Decision | undefined>;
  apply: (next: State) => void;
  notify: (text: string) => void;
  stills: StillSets;
  videos: VideoLists;
}

/** One tile for each alternate: its picture, why there is none, or its agent still at work. */
export function stillTiles(set: StillsSet) {
  return set.candidates.map((result, index) => {
    if (result === null) return agentTile(set, index);
    if (!("file" in result)) return `<span>${failure(result)}</span>`;
    return pictureTile(set, index, result, { label: `Pick ${index + 1}` });
  });
}

const isPicture = (result: StillsSet["candidates"][number]) => result !== null && "file" in result;

/**
 * The pictures of a set alone. What was refused, failed or is still made keeps its place, out
 * of sight: so the pictures that are there stay as they are when another one ends.
 */
function pictureTiles(set: StillsSet, fixed: boolean) {
  return set.candidates.map((result, index) =>
    result && "file" in result
      ? pictureTile(set, index, result, { label: `Pick ${index + 1}`, fixed })
      : '<span style="display:none"></span>',
  );
}

/** The set that a picture is of. */
function setWith(sets: readonly StillsSet[], still: string) {
  return sets.find((set) =>
    set.candidates.some((result) => result && "file" in result && result.file === still),
  );
}

/** The pick is marked in place, so no picture is loaded again. */
function markPicked(gallery: HTMLElement, sets: readonly StillsSet[], still: string | undefined) {
  for (const item of gallery.querySelectorAll<HTMLButtonElement>("button[data-candidate]")) {
    const index = Number(item.dataset.candidate);
    const selected = !!still && pickedFile(sets, item.dataset.job, index) === still;
    item.setAttribute("aria-pressed", String(selected));
    item.querySelector("b")!.textContent = selected ? "Selected" : `Pick ${index + 1}`;
  }
}

export function slots(jobs: Jobs, actions: Actions) {
  const drafts = new Map<string, Work>();
  /** What was said in each segment, by the key of the words it was made from. */
  const setups = new Map<string, Setup | "loading" | { error: string }>();
  const drawGallery = galleryDrawer();
  /** Whether the stills of the other places are shown: they stay so from one slot to the next. */
  let showsElsewhere = false;
  /** How far down they are scrolled: a pick is saved, and the inspector is made anew. */
  let elsewhereTop = 0;
  const drawVideos = tileDrawer();
  let models: Model[] = [];
  let catalogueError = "";
  let drawPicker = () => {};
  function workFor(d: Slotted) {
    let work = drafts.get(d.id);
    if (!work) {
      work = { pending: new Set(), messages: {} };
      drafts.set(d.id, work);
    }
    return work;
  }
  const secondsOf = (d: Slotted): Seconds =>
    d.slot.seconds ?? (d.kind === "closing" ? CLOSING_SECONDS_DEFAULT : BUMPER_SECONDS_DEFAULT);
  /** The model he picked, or the first that makes the length. */
  function modelOf(d: Slotted) {
    const picked = models.find((model) => model.id === d.slot.model);
    return picked ?? models.find((model) => price(model, secondsOf(d)) !== null);
  }
  /** The still he picked, of whatever place in the episode, while its picture is there. */
  function stillOf({ slot: { still } }: Slotted) {
    return still !== null && setWith(actions.stills.all, still) ? still : undefined;
  }
  /** What a set was made for, by the name it has now. */
  function placeOf({ for: target }: StillsSet) {
    if ("art" in target) return target.art === "cover" ? "Cover" : "Thumbnail";
    const slot = actions.state().decisions.find(({ id }) => id === target.slot);
    return slot ? nameOf(slot) : "A segment that was removed";
  }
  /** The pictures that were made for the other places: any of them can start a video here too. */
  function drawElsewhere(d: Slotted, still: string | undefined) {
    const details = el<HTMLDetailsElement>(".slot .elsewhere");
    const others = actions.stills.all.filter(
      (set) => !("slot" in set.for && set.for.slot === d.id) && set.candidates.some(isPicture),
    );
    const count = others.reduce((sum, set) => sum + set.candidates.filter(isPicture).length, 0);
    details.hidden = count === 0;
    el(".slot .elsewhere summary").textContent = `Stills from elsewhere in this episode · ${count}`;
    details.open = showsElsewhere;
    details.ontoggle = () => {
      if (details.open === showsElsewhere) return;
      showsElsewhere = details.open;
      draw();
    };
    // Not before he asks: there can be a hundred pictures to load.
    if (!showsElsewhere) return;
    const gallery = el(".slot .elsewhere .candidates");
    const isGone = ({ for: target }: StillsSet) =>
      "slot" in target && !actions.state().decisions.some(({ id }) => id === target.slot);
    // What comes of altering a still goes to its own place, which has to be there.
    drawGallery(gallery, d.id, others, (set) => pictureTiles(set, isGone(set)), placeOf);
    if (gallery.onscroll === null) {
      gallery.scrollTop = elsewhereTop;
      gallery.onscroll = () => (elsewhereTop = gallery.scrollTop);
    }
    markPicked(gallery, others, still);
  }
  /** Which still a video starts from: it can be of another place, and its tile out of sight. */
  function seedLine(d: Slotted, still: string | undefined) {
    const set = still === undefined ? undefined : setWith(actions.stills.all, still);
    if (still === undefined || !set) return "";
    const isOwn = "slot" in set.for && set.for.slot === d.id;
    const from = isOwn ? "" : ` It was made for: ${esc(placeOf(set))}.`;
    const isSquare = "art" in set.for && set.for.art === "cover";
    const shape = isSquare
      ? " It is square and a video is not: the model fits it in its own way."
      : "";
    return `<img src="${fileUrl(still)}" alt="The still that the video starts from"><span><b>The video starts from this still.</b>${from}${shape}</span>`;
  }
  /** A pick is an edit of the slot. Nothing is generated from it before it is saved. */
  /** The picks that are being saved, one after another: each starts from what the last one left. */
  let choosing: Promise<void> = Promise.resolve();
  let choices = 0;
  function choose(d: Slotted, choice: Partial<Pick<Slot, "still" | "model" | "seconds">>) {
    const { pending } = workFor(d);
    const last = (choices += 1);
    pending.add("choice");
    draw();
    const saved = choosing.then(async () => {
      try {
        const current = latest(d.id);
        await actions.put({ ...current, slot: { ...current.slot, ...choice } });
      } finally {
        // Nothing is generated from a pick while a later one waits to be saved.
        if (last === choices) for (const work of drafts.values()) work.pending.delete("choice");
        draw();
      }
    });
    choosing = saved.catch(() => undefined);
    return saved;
  }
  function latest(id: string) {
    const found = actions.state().decisions.find((d) => d.id === id);
    if (!found || !("slot" in found)) throw Error("The slot no longer exists.");
    return found;
  }
  function setupView(d: Slotted) {
    const context = setupContext(actions.state().decisions, d);
    if (!context) return "<small>No segment to summarize.</small>";
    const setup = setups.get(context.key);
    if (setup === "loading") return "Reading segment…";
    const label = d.kind === "closing" ? "Last segment setup" : "Segment setup";
    if (!setup || "error" in setup)
      return `<button class="soft" data-slot="setup">${icon("script")}Get ${label.toLowerCase()}</button>${setup ? `<p>${esc(setup.error)}</p>` : ""}`;
    return `<details open><summary>${label}</summary><b>${esc(setup.topic)}</b><ul>${setup.bullets.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></details>`;
  }
  /** The stills of the selected slot: how many to ask for, and every set that was made for it. */
  function drawStills(d: Slotted, work: Work) {
    const button = el<HTMLButtonElement>('[data-slot="stills"]');
    const sets = actions.stills.of({ slot: d.id });
    const asking = work.pending.has("stills");
    button.disabled = asking || work.pending.has("stillPrompt");
    button.textContent = generateLabel(actions.stills.count, asking);
    const plan = planOf(sets, actions.stills.count, actions.stills.variety);
    drawPlan((selector) => el(`.slot ${selector}`), plan, button.disabled);
    const count = el<HTMLInputElement>('.slot [name="stillCount"]');
    if (document.activeElement !== count) count.value = String(actions.stills.count);
    count.onchange = (event) => {
      // The inspector's own handler takes every other field for a field of the decision.
      event.stopPropagation();
      actions.stills.take(count);
    };
    el("#stills-status").innerHTML = staleNotice(actions.stills);
    const gallery = el("#candidates");
    drawGallery(gallery, d.id, sets, stillTiles);
    const still = stillOf(d);
    markPicked(gallery, sets, still);
    drawElsewhere(d, still);
    const seed = el(".slot .seed");
    const line = seedLine(d, still);
    if (seed.dataset.line !== line) {
      seed.innerHTML = line;
      seed.dataset.line = line;
    }
  }
  function draw() {
    const d = actions.selected();
    if (!("slot" in d)) return;
    const work = workFor(d);
    drawStills(d, work);
    const button = (action: string) => el<HTMLButtonElement>(`[data-slot="${action}"]`);
    const setup = el("#setup");
    const collapsed = setup.querySelector("details")?.open === false;
    setup.innerHTML = setupView(d);
    if (collapsed) setup.querySelector("details")?.removeAttribute("open");
    const still = stillOf(d);
    for (const name of ["stillPrompt", "motionPrompt"] as const) {
      const busy = work.pending.has(name);
      el<HTMLTextAreaElement>(`#${name}`).readOnly = busy;
      button(name).innerHTML = enhanceLabel(busy);
      button(name).ariaBusy = String(busy);
      button(name).disabled = busy;
      el<HTMLButtonElement>(`[data-undo="${name}"]`).disabled = busy;
    }
    const seconds = secondsOf(d);
    const model = modelOf(d);
    const made = actions.videos.of(d.id);
    const making = made.videos.some(({ state }) => state === "running");
    el("#seconds").innerHTML = lengths(seconds);
    const credits = model && price(model, seconds);
    button("models").innerHTML = model
      ? `${modelLabel(model)}${icon("down")}`
      : esc(catalogueError || "Loading models…");
    const waiting = ["motionPrompt", "video", "bakeoff", "choice"] as const;
    const available = !!still && !!model && waiting.every((each) => !work.pending.has(each));
    button("bakeoff").disabled = !available;
    // More can be asked for while one is made: each is one more to pick from.
    button("video").disabled = !available || credits == null || !jobs.ledger;
    const cost =
      credits != null && jobs.ledger
        ? ` · ${credited(credits)} · ${dollars(credits, jobs.ledger)}`
        : "";
    const after = afterCost(credits, jobs.left);
    drawPicker();
    const line = el(".slot .cost");
    line.textContent = after?.words ?? "";
    line.className = after?.isShort ? "cost short" : "cost";
    button("video").textContent = work.pending.has("video")
      ? "Asking…"
      : `${making ? "Generate another" : "Generate video"}${cost}`;
    button("video").title =
      "An estimate from the model’s price list. Some models bill the time they took, or choose their own length.";
    button("bakeoff").textContent = work.pending.has("bakeoff") ? "Asking…" : "Bake-off…";
    const now = Date.now();
    const modelName = (id: string) => models.find((each) => each.id === id)?.name ?? id;
    const tiles = videoTiles(takesOf(made, now), d.slot.video?.path ?? null, modelName);
    drawVideos(el("#videos"), d.id, tiles);
    el("#outcome").innerHTML =
      staleNotice(actions.videos) +
      videoStatus(made) +
      bakeoffStatus(made, now) +
      (credits === null ? `<small>Choose a model that supports ${seconds}s.</small>` : "") +
      (!still
        ? "<p>To make a video, pick a still: click Pick under its picture, here or under Stills from elsewhere.</p>"
        : "") +
      Object.values(work.messages)
        .map((text) => `<p role="alert">${esc(text)}</p>`)
        .join("");
  }
  async function loadModels() {
    try {
      models = await get<Model[]>("/api/models");
      if (!models.length) throw Error("No video models available");
    } catch (error) {
      catalogueError = `${errorText(error)} · Retry`;
    }
    draw();
  }
  void loadModels();
  async function loadSetups() {
    try {
      const made = await get<Record<string, Setup>>("/api/setups");
      for (const [key, setup] of Object.entries(made)) setups.set(key, setup);
      draw();
    } catch (error) {
      actions.notify(`Segment setups: ${errorText(error)}`);
    }
  }
  void loadSetups();
  async function setup(d: Slotted) {
    const context = setupContext(actions.state().decisions, d);
    if (!context || setups.get(context.key) === "loading") return;
    setups.set(context.key, "loading");
    draw();
    try {
      setups.set(
        context.key,
        await get<Setup>(`/api/setup/${encodeURIComponent(context.segment)}`),
      );
    } catch (error) {
      setups.set(context.key, { error: errorText(error) });
    }
    draw();
  }
  async function enhance(d: Slotted, work: Work, name: Prompt) {
    const text = d.slot[name];
    if (!text.trim()) return actions.notify("Write a prompt first.");
    if (work.pending.has(name)) return;
    const still = name === "motionPrompt" ? stillOf(d) : undefined;
    work.pending.add(name);
    draw();
    try {
      // The server puts the answer in the box: a page that is loaded again loses nothing.
      const { state } = await post<{ text: string; state?: State }>("/api/enhance", {
        text,
        // With a still he picked the model starts from it; without one, from the words alone.
        target: name === "motionPrompt" ? "video" : "still",
        still,
        ...(name === "motionPrompt" ? { seconds: secondsOf(d) } : {}),
        decision: d.id,
        prompt: name,
      });
      if (state) actions.apply(state);
    } finally {
      work.pending.delete(name);
      draw();
    }
  }
  async function generate(
    d: Slotted,
    work: Work,
    kind: Generation,
    asked: { choices?: Model[]; count?: number; seconds?: Seconds; variety?: Variety } = {},
  ) {
    const { choices, seconds = secondsOf(d), variety = actions.stills.variety } = asked;
    const still = stillOf(d);
    const model = modelOf(d);
    if (work.pending.has(kind)) return;
    const prompt = kind === "stills" ? d.slot.stillPrompt : d.slot.motionPrompt;
    if (!prompt.trim()) return actions.notify("Write a prompt first.");
    if (kind !== "stills" && (!still || !model || !jobs.ledger))
      return actions.notify("A still, model and current price are required.");
    if (kind === "video" && model && price(model, seconds) === null)
      return actions.notify("Choose a model that supports this length.");
    // The number in the box at the click, whatever the box was changed to since. It is
    // sent as it was, and the number the owner chose last stays what he chose last.
    const { count } = asked;
    if (kind === "stills" && !validCount(count)) return actions.notify(COUNT_HELP);
    const url =
      kind === "bakeoff" ? "/api/bakeoff" : `/api/slots/${encodeURIComponent(d.id)}/${kind}`;
    const body =
      kind === "stills"
        ? { prompt, count, variety }
        : {
            prompt,
            still,
            seconds,
            ...(choices ? { slot: d.id, models: choices.map((m) => m.id) } : { model: model?.id }),
          };
    delete work.messages[kind];
    work.pending.add(kind);
    draw();
    try {
      const list = kind === "stills" ? actions.stills : actions.videos;
      // What was asked for is in the log from here, and how it ends will be.
      await jobs.start(kind, url, body, { slot: d.id, finish: () => void list.refresh() });
      work.pending.delete(kind);
      draw();
      void list.refresh();
    } catch (error) {
      work.pending.delete(kind);
      work.messages[kind] = errorText(error);
      draw();
    }
  }
  async function action(button: HTMLButtonElement, d: Slotted, count: number | undefined) {
    if (actions.selected().id !== d.id) return;
    const work = workFor(d);
    const { slot, candidate, seconds } = button.dataset;
    if (seconds) return choose(d, { seconds: videoSecondsOf(Number(seconds)) ?? secondsOf(d) });
    if (candidate) {
      const file = pickedFile(actions.stills.all, button.dataset.job, Number(candidate));
      if (file === null) return actions.notify("That picture is no longer there.");
      return choose(d, { still: file });
    }
    if (slot === "setup") return setup(d);
    if (slot === "stillPrompt" || slot === "motionPrompt") return enhance(d, work, slot);
    if (slot === "plain") return generate(d, work, "stills", { count: 1, variety: VARIETY_OFF });
    if (slot === "stills" || slot === "video") return generate(d, work, slot, { count });
    if (slot === "pick") {
      const { job, model } = button.dataset;
      const url = `/api/slots/${encodeURIComponent(d.id)}/pick`;
      return actions.apply(await post<State>(url, { job, ...(model ? { model } : {}) }));
    }
    if (slot === "compare") {
      const { job } = button.dataset;
      const bakeoff = actions.videos.of(d.id).bakeoffs.find((each) => each.job === job);
      if (!bakeoff) return actions.notify("That bake-off is no longer there.");
      return compareVideos(
        bakeoff.results,
        models,
        async (video) => {
          const current = latest(d.id);
          return !!(await actions.put({ ...current, slot: { ...current.slot, video } }));
        },
        actions.notify,
      );
    }
    if (slot === "models" || slot === "bakeoff") {
      if (slot === "bakeoff" && !d.slot.motionPrompt.trim())
        return actions.notify("Write a motion prompt first.");
      const model = modelOf(d);
      if (!model) return loadModels();
      if (!jobs.ledger) {
        await jobs.balance();
        if (!jobs.ledger) return;
      }
      void jobs.account();
      drawPicker = picker({
        models,
        ledger: jobs.ledger,
        left: () => jobs.left,
        seconds: secondsOf(d),
        model,
        select: (model, seconds) =>
          void choose(d, { model: model.id, seconds }).catch((error) =>
            actions.notify(errorText(error)),
          ),
        bake:
          slot === "bakeoff"
            ? (choices, seconds) => {
                const current = actions.selected();
                if (
                  current.id !== d.id ||
                  !("slot" in current) ||
                  current.slot.motionPrompt !== d.slot.motionPrompt ||
                  current.slot.still !== d.slot.still
                )
                  return actions.notify(
                    "Slot inputs changed. Check them before starting the bake-off.",
                  );
                void generate(current, work, "bakeoff", { choices, seconds });
              }
            : undefined,
      });
    }
    draw();
  }
  return {
    draw,
    action: (button: HTMLButtonElement, d: Slotted, count: number | undefined) => {
      action(button, d, count).catch((error) => actions.notify(errorText(error)));
    },
  };
}
