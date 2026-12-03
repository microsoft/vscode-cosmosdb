import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
    minWorkers: 1,
    maxWorkers: 2,
    testTimeout: 15_000,
  },
});
