import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import reference from "../../vitest.config.ts";

// Change only the component imports of the stand-in browser. The stage,
// including the clocks and media doubles, is part of the original tests.
export default mergeConfig(
  reference,
  defineConfig({
    plugins: [
      {
        name: "blood-ui",
        enforce: "pre",
        resolveId(source, importer) {
          if (
            importer?.endsWith("/test/ui/stage.ts") &&
            /^\.\.\/\.\.\/src\/ui\/(player|listening)\.ts$/.test(source)
          )
            return fileURLToPath(new URL("./stage.ts", import.meta.url));
          if (
            (source === "./reader.ts" && importer?.includes("/src/ui/")) ||
            (importer?.includes("/test/ui/") &&
              /^\.\.\/\.\.\/src\/ui\/(reader|cast)\.ts$/.test(source))
          )
            return fileURLToPath(new URL("./ui-reader.ts", import.meta.url));
          if (
            (importer?.endsWith("/test/ui/place.test.ts") && source === "../../src/ui/place.ts") ||
            (importer?.endsWith("/test/ui/render.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(view|jobs)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/reconnect.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(api|connection)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/finalize.test.ts") && source === "../../src/ui/api.ts")
          )
            return fileURLToPath(new URL("./ui-desk.ts", import.meta.url));
          if (
            importer &&
            /\/test\/ui\/(microphone|voice-learn)\.test\.ts$/.test(importer) &&
            source === "../../src/ui/voice.ts"
          )
            return fileURLToPath(new URL("./ui-recorder.ts", import.meta.url));
          if (
            (importer?.endsWith("/test/ui/voice-learn.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(view|learn)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/finalize.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(voice|jobs)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/tools.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(models|jobs)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/models.test.ts") && source === "../../src/ui/models.ts")
          )
            return fileURLToPath(new URL("./ui-jobs.ts", import.meta.url));
          if (importer?.endsWith("/test/ui/slots.test.ts") && source === "../../src/ui/slots.ts")
            return fileURLToPath(new URL("./ui-slots.ts", import.meta.url));
          if (
            (importer?.endsWith("/test/ui/stills.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(stills|slots)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/art.test.ts") && source === "../../src/ui/art.ts") ||
            (importer?.endsWith("/test/ui/videos.test.ts") && source === "../../src/ui/videos.ts")
          )
            return fileURLToPath(new URL("./ui-gallery.ts", import.meta.url));
          if (importer?.includes("/test/ui/") && source === "../../src/ui/keys.ts")
            return fileURLToPath(new URL("./ui-keys.ts", import.meta.url));
          if (
            (importer?.endsWith("/test/ui/audition.test.ts") &&
              source === "../../src/ui/view.ts") ||
            (importer?.endsWith("/test/ui/voice-trim.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(view|voice-trim)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/typed.test.ts") && source === "../../src/ui/typed.ts") ||
            (importer?.endsWith("/test/ui/trimming.test.ts") && source === "../../src/ui/trim.ts")
          )
            return fileURLToPath(new URL("./ui-trim.ts", import.meta.url));
          if (
            importer?.endsWith("/test/ui/trim.test.ts") ||
            importer?.endsWith("/test/ui/cut-audio.test.ts")
          ) {
            if (/^\.\.\/\.\.\/src\/ui\/(trim|cut-audio)\.ts$/.test(source))
              return fileURLToPath(new URL("./ui-burst.ts", import.meta.url));
            if (source === "../../src/ui/view.ts")
              return fileURLToPath(new URL("./ui-jobs.ts", import.meta.url));
            if (source === "../../src/ui/inspector.ts")
              return fileURLToPath(new URL("./ui-sting.ts", import.meta.url));
          }
          if (
            importer?.endsWith("/test/ui/framing.test.ts") &&
            /^\.\.\/\.\.\/src\/ui\/(framing|inspector|timeline|watch|view)\.ts$/.test(source)
          )
            return fileURLToPath(new URL("./ui-framing.ts", import.meta.url));
          if (importer?.endsWith("/test/ui/sting.test.ts")) {
            if (source === "../../src/ui/view.ts")
              return fileURLToPath(new URL("./ui-trim.ts", import.meta.url));
            if (/^\.\.\/\.\.\/src\/ui\/(sting|tracks|inspector)\.ts$/.test(source))
              return fileURLToPath(new URL("./ui-sting.ts", import.meta.url));
          }
          if (
            (importer &&
              /\/test\/ui\/(art|tools)\.test\.ts$/.test(importer) &&
              source === "../../src/ui/proposals.ts") ||
            (importer?.endsWith("/test/ui/art.test.ts") && source === "../../src/ui/view.ts") ||
            (importer?.endsWith("/test/ui/mutes.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(view|watch|timeline|mutes)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/variety.test.ts") &&
              source === "../../src/ui/variety.ts") ||
            (importer?.endsWith("/test/ui/notes.test.ts") &&
              /^\.\.\/\.\.\/src\/ui\/(notes|view)\.ts$/.test(source)) ||
            (importer?.endsWith("/test/ui/timeline.test.ts") &&
              source === "../../src/ui/timeline.ts") ||
            (importer?.endsWith("/test/ui/zoom.test.ts") && source === "../../src/ui/zoom.ts") ||
            (importer &&
              /\/test\/ui\/(zoom|tools)\.test\.ts$/.test(importer) &&
              source === "../../src/ui/bleeps.ts")
          )
            return fileURLToPath(new URL("./ui-screen.ts", import.meta.url));
          if (
            importer?.endsWith("/test/ui/tracks.test.ts") &&
            /^\.\.\/\.\.\/src\/ui\/(view|waves|tracks|timeline|zoom)\.ts$/.test(source)
          )
            return fileURLToPath(new URL("./ui-waves.ts", import.meta.url));
          if (importer?.endsWith("/blood/ui/host.js") && source === "./page.js")
            return fileURLToPath(new URL("../web/js/page.js", import.meta.url));
        },
      },
    ],
  }),
);
