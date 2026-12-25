import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND_NAME } from '@movar/brand';
import { EXTENSION_NAME } from '@movar/browser-ui';
import { describe, expect, it } from 'vitest';

// The name is written by hand wherever a file cannot import it: the manifest's
// locale catalogues and the store-listing source. This holds them to
// `BRAND_NAME`.
function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, '../..', relative), 'utf8'));
}

const manifestName = (locale: 'en' | 'uk'): string =>
  (readJson(`src/public/_locales/${locale}/messages.json`) as { extName: { message: string } })
    .extName.message;

describe('the extension name', () => {
  it.each(['en', 'uk'] as const)('is the brand name in the %s manifest and mockups', (locale) => {
    expect(manifestName(locale)).toBe(BRAND_NAME[locale]);
    expect(EXTENSION_NAME[locale]).toBe(BRAND_NAME[locale]);
  });

  it('is the brand name in the store listings', () => {
    const listing = readJson('store-assets/listing.json') as {
      amo: { name: Record<string, string> };
      chrome: { name: Record<string, string> };
    };

    expect(listing.amo.name).toEqual({ 'en-US': BRAND_NAME.en, uk: BRAND_NAME.uk });
    expect(listing.chrome.name).toEqual({ en: BRAND_NAME.en, uk: BRAND_NAME.uk });
  });
});
