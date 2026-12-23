import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOMAIN_PATTERN } from '@movar/settings';

/** The Safari app validates "Sites Movar skips" natively, with a hand copy of
 *  `DOMAIN_PATTERN`. A copy that drifts accepts an entry the settings boundary
 *  then drops, or rejects one the extension takes. */
describe('the Swift copy of DOMAIN_PATTERN', () => {
  it('equals DOMAIN_PATTERN.source', () => {
    const swift = readFileSync(
      path.resolve(__dirname, '../../safari/Movar/Shared (App)/HostSettings.swift'),
      'utf8',
    );
    const literal = /let domainPattern =\s*"((?:[^"\\]|\\.)*)"/.exec(swift)?.[1];

    // Undo the Swift string escaping: `\\.` in the literal is `\.` in the regex.
    expect(literal?.replaceAll(String.raw`\\`, '\\')).toBe(DOMAIN_PATTERN.source);
  });
});
