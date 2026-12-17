/**
 * Preparing the audio at start: podio is run on every part of the episode
 * folder whose takes are not prepared, and what it says goes to the terminal
 * with the time since it began. The work itself is ingest's (`runPodioPrep`).
 */
import type { Episode, HostId } from "../core/types.ts";
import { runPodioPrep } from "../ingest/index.ts";

type PreparedTakes = Awaited<ReturnType<typeof runPodioPrep>>;

/**
 * For one part. An hour of recording takes up to an hour to transcribe, and
 * a part has run to two hours; past this podio is taken to be stuck.
 */
const PREP_DEADLINE_MS = 6 * 60 * 60 * 1000;

const HOST_LABELS: Readonly<Record<HostId, string>> = { josh: "Josh", ian: "Ian" };

/** `m:ss`, or `h:mm:ss` from an hour on. */
export function elapsedOf(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const two = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}

export interface PrepareDeps {
  readonly log: (message: string) => void;
  /** Milliseconds on a clock that only goes forward. */
  readonly now: () => number;
  readonly run?: typeof runPodioPrep;
}

/** Prepare what is not prepared; returns the takes that are read from yarpod's prep folders. */
export async function prepare(episodeDir: string, deps: PrepareDeps): Promise<PreparedTakes> {
  const run = deps.run ?? runPodioPrep;
  const started = deps.now();
  let partStarted = started;
  let partId = "";
  let parts = 0;
  const prepared = await run(episodeDir, {
    deadlineMs: PREP_DEADLINE_MS,
    onPart: (part, hosts, prepDir) => {
      parts += 1;
      partId = part;
      partStarted = deps.now();
      const names = hosts.map((host) => HOST_LABELS[host]).join(" and ");
      deps.log(
        `yarpod: preparing ${part} (${names}) with podio in ${prepDir}. ` +
          "An hour of recording takes from 25 minutes to an hour.",
      );
    },
    onProgress: (line) => {
      if (line.trim() === "") return;
      deps.log(`podio ${partId} [${elapsedOf(deps.now() - partStarted)}] ${line}`);
    },
  });
  if (parts > 0) {
    deps.log(`yarpod: prepared ${parts} part(s) in ${elapsedOf(deps.now() - started)}`);
  }
  return prepared;
}

/**
 * Stop when the loaded episode does not use a take that was prepared in
 * yarpod's prep folder: otherwise it would open without words, an hour of
 * podio's work unused, and nothing would say why.
 */
export function checkPreparedLoaded(episode: Episode, prepared: PreparedTakes): void {
  for (const take of prepared) {
    const part = episode.parts.find((candidate) => candidate.id === take.part);
    const loaded = part?.takes[take.host].media.path;
    if (loaded !== take.prepped) {
      throw new Error(
        `${take.part}: ${HOST_LABELS[take.host]}'s take is prepared at ${take.prepped}, ` +
          `but the episode was loaded with ${loaded ?? "no such part"}: ` +
          "loadEpisode does not read yarpod's prep folders",
      );
    }
  }
}

/** One line for each take without words, for the terminal. */
export function wordlessTakes(episode: Episode): string[] {
  const lines: string[] = [];
  for (const part of episode.parts) {
    for (const take of Object.values(part.takes)) {
      if (take.words.length > 0) continue;
      lines.push(
        `yarpod: ${part.id}: ${HOST_LABELS[take.host]}'s take has no words ` +
          `(${take.media.path}); no edit can be proposed without them`,
      );
    }
  }
  return lines;
}
