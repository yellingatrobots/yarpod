/**
 * The interface's files: `/` is `index.html` of the ui folder, `/ui/*` the ui
 * folder, `/core/*` the core folder. A `.ts` file is served as JavaScript
 * with its types stripped, so the browser runs the source as written.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { extname, join, sep } from "node:path";
import { RequestError } from "./ops.ts";

export interface StaticFile {
  readonly contentType: string;
  readonly body: Buffer | string;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ts": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

/** The path below a root that a request names, or a RequestError when it names none. */
function segmentsOf(rest: string): string[] {
  const segments: string[] = [];
  for (const raw of rest.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      throw new RequestError(400, "the path is not valid percent-encoding");
    }
    if (segment === "") throw new RequestError(404, "no such file");
    const leaves =
      segment === "." ||
      segment === ".." ||
      segment.includes("/") ||
      segment.includes("\\") ||
      segment.includes("\0");
    if (leaves) throw new RequestError(403, "the path leaves the served folder");
    segments.push(segment);
  }
  return segments;
}

/**
 * Serves files of the two folders. `file(path)` takes the request's path as
 * sent, before any normalising, and answers null when the path is not one of
 * the static routes.
 */
export function createStatic(roots: { ui: string; core: string }) {
  /** Stripped sources, kept until the file's time or size changes. One entry per file served. */
  const stripped = new Map<string, { mtimeMs: number; size: number; code: string }>();

  async function javascriptOf(path: string, urlPath: string): Promise<string> {
    const info = await stat(path);
    const kept = stripped.get(path);
    if (kept !== undefined && kept.mtimeMs === info.mtimeMs && kept.size === info.size) {
      return kept.code;
    }
    const source = await readFile(path, "utf8");
    let code: string;
    try {
      code = stripTypeScriptTypes(source, { mode: "strip", sourceUrl: urlPath });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${urlPath} cannot be served as JavaScript: ${message}`, { cause: error });
    }
    stripped.set(path, { mtimeMs: info.mtimeMs, size: info.size, code });
    return code;
  }

  async function fileUnder(root: string, segments: readonly string[], urlPath: string) {
    let rootReal: string;
    let real: string;
    try {
      rootReal = await realpath(root);
      real = await realpath(join(rootReal, ...segments));
    } catch (error) {
      if (isMissing(error)) throw new RequestError(404, "no such file");
      throw error;
    }
    // A link inside the folder may point out of it.
    if (!real.startsWith(rootReal + sep)) {
      throw new RequestError(403, "the path leaves the served folder");
    }
    const info = await stat(real);
    if (!info.isFile()) throw new RequestError(404, "no such file");
    const extension = extname(real).toLowerCase();
    const contentType = CONTENT_TYPES[extension] ?? "application/octet-stream";
    const body = extension === ".ts" ? await javascriptOf(real, urlPath) : await readFile(real);
    return { contentType, body };
  }

  return {
    async file(path: string): Promise<StaticFile | null> {
      if (path === "/") return fileUnder(roots.ui, ["index.html"], "/ui/index.html");
      for (const [prefix, root] of [
        ["/ui/", roots.ui],
        ["/core/", roots.core],
      ] as const) {
        if (path.startsWith(prefix)) {
          return fileUnder(root, segmentsOf(path.slice(prefix.length)), path);
        }
      }
      return null;
    },
    /** How many sources are held stripped. For tests. */
    get strippedCount(): number {
      return stripped.size;
    },
  };
}
