// @ts-check
import { workspaceIgnores, base, quality, tests } from '@movar/eslint-config';

/** @type {import("eslint").Linter.Config[]} */
export default [
  workspaceIgnores,
  ...base,
  ...quality,
  ...tests,
  {
    ignores: ['playwright-report*/**', 'test-results/**', '.movar-e2e-profile/**'],
  },
  {
    // Playwright spec files are tests; loosen the same rules tests.js loosens
    // for *.test.ts so we don't fight no-console / magic-numbers in fixtures.
    files: [
      'src/**/*.spec.ts',
      'src/fixtures/**/*.ts',
      'src/live/sites/**/*.ts',
      'playwright.config.ts',
      'playwright.live.config.ts',
      'playwright.demo.config.ts',
    ],
    rules: {
      'no-console': 'off',
    },
  },
  {
    // The extension opens its own tab (onboarding, on install), so these specs
    // share a browser context with a tab they do not control (#585).
    files: ['src/fixtures/**/*.ts', 'src/offline/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'clock',
          message:
            "Playwright's clock acts on every tab of the context and throws if one is still loading (#585). Replace Date.now in the one page with page.addInitScript, as openPopup does.",
        },
      ],
    },
  },
];
