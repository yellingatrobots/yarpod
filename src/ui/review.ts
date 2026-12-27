import type { Decision } from "../core/types.ts";
import { inspector } from "./inspector.ts";
import { openingOf, type State } from "./timeline.ts";
import { clock, description, el, esc, icon, marker, nameOf, ordered } from "./view.ts";
import { openingPlace, shotLabel } from "./watch.ts";

function still(state: State, out: number) {
  return `<img loading="lazy" src="/api/frame?out=${out}&amp;width=320&amp;rev=${state.revision}" alt="${esc(shotLabel(state, out))}">`;
}
function sides(state: State, d: Decision) {
  const join = marker(state, d);
  if (d.kind !== "cut" || join === undefined) return "";
  const edges = [join - 1, join].map((out, i) => {
    if (out < 0 || out >= state.timeline.frames) return "";
    return `<button data-act="seek" data-id="${out}">${still(state, out)}<small>${i ? "After" : "Before"} · ${esc(shotLabel(state, out))}</small></button>`;
  });
  return `<div class="sides">${edges.join("")}</div>`;
}
function openingCard(state: State) {
  const { start } = openingOf(state)!.out;
  return `<button class="card opening" data-act="opening"><span class="film">${still(state, start)}</span>
      <b>${icon("opening")}<span>Opening</span></b><small>Show credits · change them</small></button>`;
}
export function review(state: State, current: Decision) {
  const decisions = ordered(state, current);
  el("#shelf .count").textContent = `${decisions.indexOf(current) + 1} / ${decisions.length}`;
  const opening = openingPlace(state, decisions);
  el("#strip").innerHTML = decisions
    .flatMap((d, i) => {
      const out = marker(state, d);
      const image =
        out === undefined ? "Not in show" : still(state, Math.min(out, state.timeline.frames - 1));
      const card = `<button class="card ${d.kind} ${d === current ? "active" : ""}" data-act="select" data-id="${esc(d.id)}">
      <span class="film">${image}<span class="number">${String(i + 1).padStart(2, "0")}</span>
      ${out === undefined ? "" : `<span class="stamp">${clock(out)}</span>`}</span>
      <b>${icon(d.kind)}<span>${esc(nameOf(d))}</span></b><small>${description(d)}</small></button>`;
      return i === opening ? [openingCard(state), card] : [card];
    })
    .concat(
      decisions.some((d) => d.kind === "closing")
        ? []
        : [
            `<button class="card closing" data-act="closing"><span class="film">${still(state, state.timeline.frames - 1)}</span>
      <b>${icon("closing")}<span>Closing</span></b><small>Make a video for the ending</small></button>`,
          ],
    )
    .join("");
  el("#stack").innerHTML =
    `<article class="${current.kind}"><div class="heading"><span class="symbol">${icon(current.kind)}</span>
    <h2>${esc(nameOf(current))}</h2><span class="grow"></span>
    <button data-act="previous" aria-label="Previous decision">${icon("left")}</button><button data-act="next" aria-label="Next decision">${icon("right")}</button></div>
    ${inspector(state, current, sides(state, current))}</article>`;
}
