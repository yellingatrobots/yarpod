/** Opening the editor in the owner's browser. */
import { spawn } from "node:child_process";
import { KEY_NAME } from "../generate/comfy.ts";

/** `xdg-open` answers at once, but for a browser that was not running: then it stays with it. */
const DEADLINE_MS = 10_000;

/**
 * The environment without the temporary folder of a nix shell, which is deleted when the
 * shell ends, and without the Comfy key, which is no business of a browser. One that this
 * starts goes on after yarpod.
 */
export function lastingEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name, value]) => name !== KEY_NAME && !/\/nix-shell\.[^/]+\/?$/.test(value ?? ""),
    ),
  );
}

/**
 * Open `url`. A browser that was not running yet is started by this, so it gets a session of
 * its own: in the terminal's, Ctrl+C on yarpod would end it with all of its tabs.
 */
export function openBrowser(
  url: string,
  failed: (why: string) => void,
  { command = process.platform === "darwin" ? "open" : "xdg-open", deadlineMs = DEADLINE_MS } = {},
): void {
  const opener = spawn(command, [url], {
    detached: true,
    stdio: "ignore",
    env: lastingEnv(process.env),
  });
  // Still there after the deadline is a browser that runs: how it ends one day is not said.
  const deadline = setTimeout(() => opener.removeAllListeners("exit"), deadlineMs);
  // Neither keeps a yarpod that is done from ending.
  opener.unref();
  deadline.unref();
  opener.on("error", (error) => {
    clearTimeout(deadline);
    failed(error.message);
  });
  opener.on("exit", (code, signal) => {
    clearTimeout(deadline);
    if (code !== 0) failed(`${command} ended with ${code ?? signal}`);
  });
}
