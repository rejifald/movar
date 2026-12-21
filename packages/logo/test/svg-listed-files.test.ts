import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { GLYPH_FILES, HEAD_FILES, LOGO_FILES, SQUARE_FILES } from './logo-files';

const SVG_DIRECTORY = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', 'svg');

// Reads the root element's viewBox only, so a nested <svg viewBox> cannot satisfy it.
function rootViewBox(source: string): number[] | undefined {
  const rootTag = /<svg\b[^>]*>/.exec(source)?.[0] ?? '';
  const value = /\bviewBox\s*=\s*["']([^"']+)["']/.exec(rootTag)?.[1];
  return value
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
}

describe('listed logo files', () => {
  it.each(LOGO_FILES)('%s exists', (name) => {
    expect(existsSync(nodePath.join(SVG_DIRECTORY, name))).toBe(true);
  });

  it('lists seven head files', () => {
    expect(HEAD_FILES).toHaveLength(7);
  });

  it('lists two glyph files', () => {
    expect(GLYPH_FILES).toHaveLength(2);
  });

  it.each(SQUARE_FILES)('%s has a square viewBox', (name) => {
    const box = rootViewBox(readFileSync(nodePath.join(SVG_DIRECTORY, name), 'utf8'));

    expect(box).toHaveLength(4);
    const width = box?.[2] ?? 0;
    const height = box?.[3];
    expect(width).toBeGreaterThan(0);
    expect(width).toBe(height);
  });
});
