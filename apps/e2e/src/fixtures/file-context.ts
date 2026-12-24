import { chromium } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';

type PersistentContextOptions = NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>;

/** Chromium sometimes crashes while launching (SIGSEGV on CI), and Playwright
 *  reports it with this message. */
const LAUNCH_CRASH_MESSAGE = 'Target page, context or browser has been closed';

/**
 * The one way the suites launch a persistent context (fresh tmpdir profile).
 * A launch that rejects because the browser crashed is made once more; nothing
 * under test has run yet, so this is not a test retry. Any other error, and a
 * second crash, is thrown unchanged.
 */
export async function launchContext(options: PersistentContextOptions): Promise<BrowserContext> {
  try {
    return await chromium.launchPersistentContext('', options);
  } catch (error) {
    if (!(error instanceof Error && error.message.includes(LAUNCH_CRASH_MESSAGE))) throw error;
    console.warn(`Chromium crashed while launching; launching once more. ${error.message}`);
    return chromium.launchPersistentContext('', options);
  }
}

/**
 * A plain Chromium persistent context (NO extension) for the `file://`-loaded
 * visual suites — the Safari host-app bundle (`host.ts`) and the diagnostics
 * harness (`diagnostics.ts`). Two shared guarantees:
 *   - `--allow-file-access-from-files` so a bundle's sibling `./x.js` / `./x.css`
 *     resolve over `file://` (Chromium otherwise blocks the cross-`file://` fetch
 *     and the page renders blank);
 *   - `deviceScaleFactor: 1` so CSS pixels are constant across 1x / 2x hosts —
 *     the same pixel-stability guarantee the extension fixture gives the
 *     popup/options baselines.
 *
 * When headless, forces the full `chromium` channel (not the stripped
 * `chromium-headless-shell`, which can't load extensions and renders subtly
 * differently) so rendering — and thus the committed baselines — matches the
 * repo's other visual specs.
 */
export async function launchFileAccessContext(headless: boolean): Promise<BrowserContext> {
  return launchContext({
    ...(headless ? { headless: true, channel: 'chromium' as const } : { headless: false }),
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-dev-shm-usage'],
    deviceScaleFactor: 1,
  });
}
