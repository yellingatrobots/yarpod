/** Opening the editor in the owner's browser. */
import { spawn } from "node:child_process";

/** `xdg-open` answers at once, but for a browser that was not running: then it stays with it. */
const DEADLINE_MS = 10_000;

/**
 * The environment without the temporary folder of a nix shell, which is deleted when the
 * shell ends. A browser that this starts goes on after that.
 */
export function lastingEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([, value]) => !/\/nix-shell\.[^/]+\/?$/.test(value ?? "")),
  );
}

/**
 * Open `url`. A browser that was not running yet is started by this, so it gets a session of
 * its own: in the terminal's, Ctrl+C on yarpod would end it with all of its tabs.
 */
export function openBrowser(
  url: string,
  failed: (why: string) => void,
  { command = "xdg-open", deadlineMs = DEADLINE_MS } = {},
): void {
  const opener = spawn(command, [url], {
    detached: true,
    stdio: "ignore",
    env: lastingEnv(process.env),
  });
  // Still there after the deadline is a browser that runs: it is left alone.
  const deadline = setTimeout(() => {
    opener.removeAllListeners("exit");
    opener.unref();
  }, deadlineMs);
  opener.on("error", (error) => {
    clearTimeout(deadline);
    failed(error.message);
  });
  opener.on("exit", (code, signal) => {
    clearTimeout(deadline);
    if (code !== 0) failed(`${command} ended with ${code ?? signal}`);
  });
}
