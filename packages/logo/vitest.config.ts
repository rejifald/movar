import { defineConfig } from 'vitest/config';

// No `coverage` block on purpose: the package has no `src/` TypeScript, so there is
// nothing to count. Without the `json-summary` reporter it is absent from the repo
// coverage denominator (docs/testing.md), which is the honest value for a package of files.
export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
  },
});
