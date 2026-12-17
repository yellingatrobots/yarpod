// Goal: identify all five topics in proposal 1 from the edited conversation, not the titles.
// Method: ingest links in scratch so even a cache miss leaves the real episode alone.
import { existsSync } from "node:fs";
import { mkdtempDisposable, readdir, readFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { setupFor } from "../../src/assist/index.ts";
import { routes } from "../../src/assist/routes.ts";
import { isObject } from "../../src/assist/schema.ts";
import { parseDecisions } from "../../src/core/index.ts";
import { loadEpisode } from "../../src/ingest/index.ts";
import { episode29Dir } from "./episode.ts";

const topics = [
  /Jensen|Nvidia|J-Dog/i,
  /stock|portfolio|invest|market/i,
  /Yegge|Steve|agent/i,
  /slop|manifesto/i,
  /review|understand|code/i,
];

it(
  "episode 29: one setup per proposed segment",
  { timeout: topics.length * routes.setup.deadlineMs + 30000 },
  async ({ skip }) => {
    if (process.env.YARPOD_LIVE_ASSIST !== "1")
      skip("Set YARPOD_LIVE_ASSIST=1 to authorize five model calls");
    const proposal = join(episode29Dir, "yarpod", "proposals", "1.json");
    const library = process.env.YELLING_AT_ROBOTS_LIBRARY;
    if (
      !library ||
      !existsSync(library) ||
      !existsSync(proposal) ||
      !existsSync(join(episode29Dir, "kept"))
    ) {
      console.warn(
        `Skipping live setup: need YELLING_AT_ROBOTS_LIBRARY, episode 29 and ${proposal}`,
      );
      skip("Episode 29, proposal 1 or the media library is missing");
    }
    await using dir = await mkdtempDisposable(join(tmpdir(), "ep29-setup-"));
    for (const name of await readdir(episode29Dir)) {
      if (name !== "yarpod") await symlink(join(episode29Dir, name), join(dir.path, name));
    }
    const episode = await loadEpisode(dir.path);
    const saved: unknown = JSON.parse(await readFile(proposal, "utf8"));
    if (!isObject(saved)) throw new Error(`Not a proposal: ${proposal}`);
    const decisions = parseDecisions(saved.decisions, episode);
    const segments = decisions
      .filter((decision) => decision.kind === "segment")
      .sort((a, b) => a.at - b.at);
    expect(segments).toHaveLength(topics.length);
    for (const [index, segment] of segments.entries()) {
      const { topic, bullets, log } = await setupFor(episode, decisions, segment.id);
      if (!isObject(log) || typeof log.model !== "string" || typeof log.elapsedMs !== "number") {
        throw new Error("Missing setup run details");
      }
      console.log(
        `${segment.id} (${log.model}, ${log.elapsedMs} ms): ${topic}\n- ${bullets.join("\n- ")}`,
      );
      expect([topic, ...bullets].join(" ")).toMatch(topics[index]!);
      expect(bullets.length).toBeGreaterThanOrEqual(3);
      expect(bullets.length).toBeLessThanOrEqual(5);
    }
  },
);
