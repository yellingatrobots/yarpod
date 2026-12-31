import { fileURLToPath } from "node:url";
import { ok } from "node:assert/strict";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";
import { bloodHelper } from "./server-adapter.ts";

export default mergeConfig(
  reference,
  defineConfig({
    plugins: [
      {
        name: "blood-server",
        enforce: "pre",
        resolveId(source, importer) {
          if (!importer?.match(/\/test\/server\/[^/]+\.test\.ts$/)) return;
          // The tests of stripping .ts sources (including main's core-folder
          // case) remain assertions on the retired Node loader. server.ts and
          // server-cli.ts check the new static boundary, including refusal of
          // those same URLs. Direct main imports still use the native fixture.
          if (source === "./helpers.ts" && /\/(static|main)\.test\.ts$/.test(importer))
            return (
              fileURLToPath(new URL("../../test/server/helpers.ts", import.meta.url)) + "?node"
            );
          if (
            source === "../../src/assist/index.ts" &&
            importer.endsWith("/proposer-instructions.test.ts")
          )
            return fileURLToPath(new URL("./assist-api.ts", import.meta.url));
          if (source === "../../src/ui/jobs.ts" && importer.endsWith("/jobs.test.ts"))
            return fileURLToPath(new URL("./ui-jobs.ts", import.meta.url));
          if (source === "../../src/ingest/index.ts" && importer.endsWith("/bumper-sound.test.ts"))
            return fileURLToPath(new URL("./ingest-api.ts", import.meta.url));
          if (source === "../../src/render/index.ts" && importer.endsWith("/probe.test.ts"))
            return fileURLToPath(new URL("./render-api.ts", import.meta.url));
          if (
            /^\.\.\/\.\.\/src\/server\/(art|file-peaks|files|fit|learn|main|master|prepare|probe|proposals|save|store|voice)\.ts$/.test(
              source,
            ) ||
            (source === "../../src/server/api.ts" && importer.endsWith("/fit.test.ts")) ||
            (source === "../../src/server/without.ts" &&
              importer.endsWith("/without.property.test.ts"))
          )
            return fileURLToPath(new URL("./server-units.ts", import.meta.url));
        },
        transform(code, id) {
          if (id.endsWith("/test/server/helpers.ts")) return bloodHelper(code);
          if (id.endsWith("/test/server/without.property.test.ts")) {
            // Supply the generated episode and full series to one Blood process.
            const marker = "const without = createWithout({";
            ok(code.includes(marker));
            return code.replace(
              marker,
              "const without = createWithout({ episode, revisions, asks }, {",
            );
          }
        },
      },
    ],
  }),
);
