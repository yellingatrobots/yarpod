import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

export default mergeConfig(
  reference,
  defineConfig({
    plugins: [
      {
        name: "blood-renderer",
        enforce: "pre",
        resolveId(id, importer) {
          if (
            importer?.includes("/test/render/") &&
            /\/src\/render\/(index|plan|layout|sign)\.ts$/.test(id)
          ) {
            return fileURLToPath(new URL("./render-api.ts", import.meta.url));
          }
        },
      },
    ],
  }),
);
