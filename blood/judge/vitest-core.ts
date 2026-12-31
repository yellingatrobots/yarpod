import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

// Only replace direct imports by tests. Scenario builders and the independent
// reference clock continue to use their TypeScript helpers.
export default mergeConfig(
  reference,
  defineConfig({
    plugins: [
      {
        name: "blood-core",
        enforce: "pre",
        resolveId(id, importer) {
          if (
            importer?.includes("/test/core/") &&
            importer.endsWith(".test.ts") &&
            id.includes("/src/core/")
          ) {
            return fileURLToPath(new URL("./core-api.ts", import.meta.url));
          }
        },
      },
    ],
  }),
);
