import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    // bcrypt (12 rounds) + real Postgres/Redis in the integration tests need more than the 5s default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
