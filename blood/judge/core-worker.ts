// The imported tests call synchronous functions. Keep one native binary per
// suite, with this worker handling its pipes while the caller waits.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { workerData, type MessagePort } from "node:worker_threads";

const { port, ready, binary }: { port: MessagePort; ready: Int32Array; binary: string } =
  workerData;
const child = spawn(binary, ["--core-jsonl"], { timeout: 180000, killSignal: "SIGKILL" });
function reply(line: string) {
  port.postMessage(line);
  Atomics.store(ready, 0, 1);
  Atomics.notify(ready, 0);
}
let closing = false,
  stderr = "";
child.stderr.setEncoding("utf8").on("data", (data) => {
  stderr += data;
});
function failed(message: string) {
  if (!closing) reply(JSON.stringify({ error: "Error", message }));
  closing = true;
  port.close();
}
child.once("error", (e) => failed(e.message));
child.stdin.once("error", (e) => failed(e.message));
child.once("close", (code, signal) => failed(`${signal ?? code}: ${stderr}`));
createInterface({ input: child.stdout }).on("line", reply);
port.on("message", (request: string | null) => {
  if (request === null) {
    closing = true;
    child.stdin.end();
    port.close();
  } else child.stdin.write(request + "\n");
});
