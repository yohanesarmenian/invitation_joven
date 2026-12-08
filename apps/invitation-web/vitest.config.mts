import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Test-only: Vitest does not understand Next's `server-only` compiler alias.
    alias: {
      "server-only": "next/dist/compiled/server-only/empty",
      // Mirrors tsconfig "@/*" so route handlers can be imported in tests.
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  oxc: {
    jsx: {
      runtime: "automatic",
      importSource: "react",
    },
  },
  test: {
    environment: "node",
  },
});
