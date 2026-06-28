import tsconfigPaths from "vite-tsconfig-paths"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    testTimeout: 30000,
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      exclude: [
        "docs/**",
        ".opencode/**",
        ".repos/**",
        ".fallow/**",
        ".omo/**",
        "plans/**",
        "scripts/**",
        "src/**/*.test.ts",
        "test/**/*.test.ts",
        "**/*.d.ts",
        "**/*.config.*",
        "**/node_modules/**",
      ],
    },
  },
  plugins: [tsconfigPaths()],
})
