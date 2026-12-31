import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

export default mergeConfig(
  reference,
  defineConfig({
    // Only the explicit PATH stubs installed by test/assist/program.ts can run.
    test: { env: { PATH: "/dev/null" } },
    plugins: [
      {
        name: "blood-assist",
        enforce: "pre",
        resolveId(id, importer) {
          if (importer?.includes("/test/assist/") && /\/src\/assist\/[^/]+\.ts$/.test(id))
            return fileURLToPath(new URL("./assist-api.ts", import.meta.url));
        },
      },
    ],
  }),
);
