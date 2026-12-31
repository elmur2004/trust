import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// .mts so Vite loads it as native ESM (the package is CommonJS; a .ts ESM config triggers a Vite warning).
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": r("./src"),
      // `server-only` throws outside React Server Components; tests and the worker run plain Node.
      "server-only": r("./src/test/shims/server-only.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
          exclude: ["src/**/*.int.test.ts", "src/**/*.pdf.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.int.test.ts"],
          globalSetup: ["./src/test/global-setup.int.ts"],
          setupFiles: ["./src/test/setup.int.ts"],
          testTimeout: 120000,
          hookTimeout: 180000,
          fileParallelism: false,
        },
      },
      { extends: true, test: { name: "pdf", include: ["src/pdf/**/*.pdf.test.ts"], testTimeout: 120000 } },
    ],
  },
});
