import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "tests/runtime/**/*.test.ts",
      "tests/scene-types/**/*.test.ts",
      "tests/asset-optimize/**/*.test.ts",
      "tests/asset-textures/**/*.test.ts",
    ],
    environment: "node",
  },
});