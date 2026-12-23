import type { Connection } from "./api.ts";
import { el } from "./view.ts";

export function connectionStatus(episode: number) {
  const banner = el("#connection");
  const status = el("#status");
  const server = `the yarpod server for episode ${episode} at ${location.origin}`;
  const warning = `No live updates from ${server}.\nEdits may not be saved. If the server isn’t running, start yarpod again for this episode.`;
  const messages = {
    retrying: `${warning}\nRetrying automatically…`,
    stopped: `${warning}\nAutomatic retries have stopped. Try again or reload this page.`,
    back: `Live updates from ${server} are back.`,
  };
  let hide: number;
  return (state: Connection) => {
    clearTimeout(hide);
    banner.hidden = false;
    banner.classList.toggle("back", state === "back");
    el("#retry").hidden = state !== "stopped";
    status.textContent = messages[state];
    if (state === "back") hide = window.setTimeout(() => (banner.hidden = true), 4000);
  };
}

export type Dispatch = (action: string, id?: string, key?: string) => void;

export function withRetry(retry: () => void, edit: Dispatch): Dispatch {
  return (action, id, key) => {
    if (action === "retry") retry();
    else edit(action, id, key);
  };
}
