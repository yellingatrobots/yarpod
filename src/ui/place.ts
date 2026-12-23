// Where the owner is in the editor, and his preferences in this episode. Both
// are in the event log: the page says each step to the server, and starts
// from what the server says, so a page that is loaded again is where it was.
import type { Marks, Place, Preferences } from "../core/editor.ts";
import { post } from "./api.ts";
import { errorText } from "./view.ts";

/** Steps of one kind that come faster than this are one: the last. */
export const STEP_MS = 300;

export type Places = ReturnType<typeof places>;

/** Sent to the end also when the page is left. */
const sendSteps = (url: string, body: object) => post<Place>(url, body, { keepalive: true });

export function places(
  initial: Place,
  notify: (message: string) => void,
  send: (url: string, body: object) => Promise<unknown> = sendSteps,
) {
  let place = initial;
  /** The steps not sent yet, the last of each kind. */
  const waiting = new Map<string, object>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> = Promise.resolve();

  /** The selections he has made: a change that was asked for before the last of them moves him nowhere. */
  let selections = 0;

  /**
   * Everything in one request, in the order he made it. After the one that is
   * still out, but for a page that is being left: nothing runs in it any more.
   */
  function flush(leaving = false) {
    clearTimeout(timer);
    timer = undefined;
    if (waiting.size === 0) return sending;
    const steps = [...waiting.values()];
    waiting.clear();
    const said = async () => {
      try {
        await send("/api/place", { steps });
      } catch (error) {
        notify(`Where you are could not be kept: ${errorText(error)}`);
      }
    };
    sending = leaving ? said() : sending.then(said);
    return sending;
  }
  function step(kind: string, body: object) {
    // To the end: the log has the steps in the order of the last of each kind.
    waiting.delete(kind);
    waiting.set(kind, body);
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), STEP_MS);
  }
  window.addEventListener("pagehide", () => void flush(true));

  return {
    get preferences() {
      return place.preferences;
    },
    select(decision: string) {
      if (place.decision === decision) return;
      selections += 1;
      place = { ...place, decision };
      step("decision", { decision });
    },
    /**
     * He is asking for a change. When it is made he is at its decision, which
     * the server knows from the change; or, when he went elsewhere meanwhile,
     * still there, which the server is told again.
     */
    changing() {
      const before = selections;
      return (decision: string) => {
        if (before !== selections) return step("decision", { decision: place.decision });
        place = { ...place, decision };
        waiting.delete("decision");
      };
    },
    mark(marks: Marks | null) {
      const same = place.marks?.start === marks?.start && place.marks?.end === marks?.end;
      if (same && (place.marks === null) === (marks === null)) return;
      place = { ...place, marks };
      step("marks", { marks });
    },
    look(at: Partial<Pick<Place, "view" | "script" | "panel">>) {
      const { view, script, panel } = { ...place, ...at };
      if (view === place.view && script === place.script && panel === place.panel) return;
      place = { ...place, view, script, panel };
      step("view", { view, script, panel });
    },
    prefer<Name extends keyof Preferences>(preference: Name, value: Preferences[Name]) {
      place = { ...place, preferences: { ...place.preferences, [preference]: value } };
      step(`preference ${preference}`, { preference, value });
    },
    flush,
  };
}
