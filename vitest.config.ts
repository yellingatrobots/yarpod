import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // For a test that hangs. Many properties write to disk or talk to a server, and on a busy
    // machine take more than vitest's five seconds without anything being wrong.
    testTimeout: 60_000,
    // Only this project's tests. Left to its default, vitest also runs the
    // tests in nixpkgs' sources, which direnv links under `.direnv/`.
    include: ["test/**/*.test.ts"],
    // `pnpm coverage` reports; nothing is enforced. Every source file is
    // listed, whether or not a test loads it.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: [["text", { skipFull: false }], "html"],
      reportsDirectory: "coverage",
    },
  },
});
