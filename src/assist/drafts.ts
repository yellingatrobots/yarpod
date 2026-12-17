import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isObject } from "./schema.ts";

function sha256(contents: string | Buffer): string {
  return createHash("sha256").update(contents).digest("hex");
}

/** Each review has its own file, including when two runs start from the same base. */
export async function saveDraft(
  dir: string,
  review: { base: string; draft: string },
): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(await mkdtemp(join(dir, "cli-")), "proposer.md");
  const hashes = { base: sha256(review.base), draft: sha256(review.draft) };
  const options = { mode: 0o600, flag: "wx" };
  await writeFile(path, review.draft, options);
  await writeFile(`${path}.json`, JSON.stringify(hashes) + "\n", options);
  return path;
}

export async function acceptDraft({
  path,
  target,
}: {
  path: string;
  target: string;
}): Promise<void> {
  const hashes: unknown = JSON.parse(await readFile(`${path}.json`, "utf8"));
  if (!isObject(hashes) || typeof hashes.base !== "string" || typeof hashes.draft !== "string") {
    throw new Error(`Missing review hashes for draft ${path}`);
  }
  const draft = await readFile(path);
  if (sha256(draft) !== hashes.draft)
    throw new Error("Draft has changed since review; run Learn again");

  // One CLI acceptance at a time. Stage the reviewed bytes before the final base check.
  const staged = `${target}.accept`;
  await using file = await open(staged, "wx", 0o600);
  try {
    await file.writeFile(draft);
    await file.sync();
    if (sha256(await readFile(target)) !== hashes.base) {
      throw new Error(
        "Proposer instructions have changed since the draft was made; run Learn again",
      );
    }
    await rename(staged, target);
  } catch (error) {
    await unlink(staged);
    throw error;
  }
}
