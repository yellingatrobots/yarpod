/** `node src/ingest/main.ts <episode folder>`: ingest it and print what was found. */
import { frameToSeconds, lengthOf, timecode } from "../core/time.ts";
import { HOSTS, type Episode } from "../core/types.ts";
import { loadEpisode } from "./episode.ts";
import { turnsOf } from "./turns.ts";

export function summaryOf(episode: Episode): string {
  const lines = [`Episode ${episode.number}: ${episode.dir}`];
  lines.push(`  ${episode.parts.length} part(s), ${timecode(episode.frames)} in all`);
  for (const part of episode.parts) {
    lines.push(`  ${part.id}: starts ${timecode(part.offset)}, runs ${timecode(part.frames)}`);
    for (const host of HOSTS) {
      const take = part.takes[host];
      lines.push(
        `    ${host.padEnd(4)} ${take.media.path}  ${timecode(take.media.frames)}  ` +
          `${take.words.length} words, ${take.bleeps.length} bleeps`,
      );
    }
    const claps = part.claps.map(
      (clap) => `${timecode(clap)} (${frameToSeconds(clap).toFixed(3)} s)`,
    );
    lines.push(`    claps: ${claps.length === 0 ? "none" : claps.join(", ")}`);
    for (const share of part.shares) {
      const active = share.active.map(
        (range) => `${timecode(range.start)} to ${timecode(range.end)}`,
      );
      const total = share.active.reduce((sum, range) => sum + lengthOf(range), 0);
      lines.push(
        `    share ${share.id}: ${timecode(share.media.frames)} long, ` +
          `shows something for ${timecode(total)}: ${active.length === 0 ? "never" : active.join(", ")}`,
      );
    }
  }
  const turns = turnsOf(episode);
  for (const host of HOSTS) {
    const words = episode.parts.reduce((sum, part) => sum + part.takes[host].words.length, 0);
    const count = turns.filter((turn) => turn.host === host).length;
    lines.push(`  ${host.padEnd(4)} ${words} words in ${count} turns`);
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (dir === undefined || process.argv.length !== 3) {
    process.stderr.write("usage: node src/ingest/main.ts <episode folder>\n");
    process.exitCode = 2;
    return;
  }
  const started = performance.now();
  const episode = await loadEpisode(dir);
  process.stdout.write(`${summaryOf(episode)}\n`);
  process.stdout.write(`  loaded in ${((performance.now() - started) / 1000).toFixed(1)} s\n`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
