import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

export default mergeConfig(
  reference,
  defineConfig({
    test: { setupFiles: [fileURLToPath(new URL("./fake-generate.ts", import.meta.url))] },
    plugins: [
      {
        name: "blood-generate",
        enforce: "pre",
        resolveId(id, importer) {
          if (importer?.includes("/test/generate/") && /\/src\/generate\/[^/]+\.ts$/.test(id))
            return fileURLToPath(new URL("./generate-api.ts", import.meta.url));
        },
      },
    ],
  }),
);
