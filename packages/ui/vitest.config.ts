import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test-setup.ts'],
    coverage: {
      // `json-summary` is not optional: `scripts/gen-readme-metrics.mts` sums
      // every project's `coverage/coverage-summary.json`, so a package without
      // this reporter silently drops out of the README's coverage denominator.
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.stories.tsx', 'src/test-setup.ts'],
    },
  },
});
