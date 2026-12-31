import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

export default mergeConfig(
  reference,
  defineConfig({
    plugins: [
      {
        name: "blood-ingest",
        enforce: "pre",
        resolveId(id, importer) {
          if (
            importer?.endsWith("/test/ingest/peaks-heard.test.ts") &&
            id === "../../src/render/index.ts"
          )
            return fileURLToPath(new URL("./render-api.ts", import.meta.url));
          if (importer?.includes("/test/ingest/") && /\/src\/ingest\/[^/]+\.ts$/.test(id))
            return fileURLToPath(new URL("./ingest-api.ts", import.meta.url));
        },
      },
    ],
  }),
);
