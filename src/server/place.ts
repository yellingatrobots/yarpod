/** Where the owner went in the editor, from a request to an event. */
import { isDeepStrictEqual } from "node:util";
import {
  marksOf,
  preferenceOf,
  viewOf,
  type Marks,
  type Place,
  type Preferences,
} from "../core/editor.ts";
import { RequestError } from "./ops.ts";
import { fieldsOf } from "./requests.ts";

export type PlaceEvent =
  | { readonly type: "decision-selected"; readonly decision: string }
  | { readonly type: "marks-set"; readonly marks: Marks | null }
  | ({ readonly type: "view-opened" } & Pick<Place, "view" | "script" | "panel">)
  | { readonly type: "preference-set"; readonly name: string; readonly value: unknown };

/**
 * The body of `POST /api/place`, which says one thing: `{ decision }`,
 * `{ marks }`, `{ view, script, panel }` or `{ preference, value }`.
 */
export function parsePlace(value: unknown): PlaceEvent {
  const fields = fieldsOf(value);
  const said = ["decision", "marks", "view", "preference"].filter((name) => name in fields);
  if (said.length !== 1) {
    throw new RequestError(400, "a place says one of decision, marks, view and preference");
  }
  if ("decision" in fields) {
    const { decision } = fields;
    if (typeof decision !== "string") throw new RequestError(400, "decision is not an id");
    return { type: "decision-selected", decision };
  }
  if ("marks" in fields) {
    const marks = marksOf(fields.marks);
    if (marks === undefined) throw new RequestError(400, "marks are not a start and a later end");
    return { type: "marks-set", marks };
  }
  if ("view" in fields) {
    const view = viewOf(fields);
    if (view === undefined) {
      throw new RequestError(400, "a view is watch or review, with its script and its panel");
    }
    return { type: "view-opened", ...view };
  }
  const { preference: name } = fields;
  if (typeof name !== "string" || preferenceOf(name, fields.value) === undefined) {
    throw new RequestError(400, "there is no such preference, or it cannot have that value");
  }
  return { type: "preference-set", name, value: fields.value };
}

/** How many steps one request may hold: one for each kind there is. */
const STEPS_MAX = 20;

/** The body of `POST /api/place`: one step, or `{ steps }` in the order they were made. */
export function parsePlaces(value: unknown): PlaceEvent[] {
  const { steps } = fieldsOf(value);
  if (steps === undefined) return [parsePlace(value)];
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > STEPS_MAX) {
    throw new RequestError(400, `steps are not a list of 1 to ${STEPS_MAX}`);
  }
  return steps.map(parsePlace);
}

/** Whether what an event says is so already. */
export function isPlaced(place: Place, event: PlaceEvent): boolean {
  switch (event.type) {
    case "decision-selected":
      return place.decision === event.decision;
    case "marks-set":
      return isDeepStrictEqual(place.marks, event.marks);
    case "view-opened": {
      const { view, script, panel } = place;
      return view === event.view && script === event.script && panel === event.panel;
    }
    case "preference-set":
      return isDeepStrictEqual(
        place.preferences[event.name as keyof Preferences],
        preferenceOf(event.name, event.value)?.[event.name as keyof Preferences],
      );
  }
}
