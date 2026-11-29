import { defineConfig } from "vitest/config";

// Unit tests do not need the Vite development proxy or React plugins.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/tests/**/*.test.ts"],
  },
});
