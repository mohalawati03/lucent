import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Each suite builds its own PGlite instance; give the WASM boot room.
    testTimeout: 60_000,
    hookTimeout: 120_000,
    pool: "forks",
  },
})
