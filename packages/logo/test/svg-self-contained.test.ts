import { readdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SVG_DIRECTORY = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', 'svg');

const svgFiles = readdirSync(SVG_DIRECTORY).filter((name) => name.endsWith('.svg'));

// An `href`, `xlink:href` or `src` attribute, or a `url(...)`, that points at http(s): the
// renderer would fetch it. `xmlns="http://www.w3.org/2000/svg"` is a namespace name, not
// a reference, and matches none of these.
const REMOTE_REFERENCE =
  /(?:\b(?:xlink:)?href|\bsrc)\s*=\s*["']\s*https?:|url\(\s*["']?\s*https?:/i;

describe('logo svg files', () => {
  it('has files to check', () => {
    expect(svgFiles.length).toBeGreaterThan(0);
  });

  describe.each(svgFiles)('%s', (name) => {
    const source = readFileSync(nodePath.join(SVG_DIRECTORY, name), 'utf8');

    it('has no live text, which would depend on an installed font', () => {
      expect(source).not.toContain('<text');
    });

    it('names no font family', () => {
      expect(source).not.toContain('font-family');
    });

    it('references nothing over http', () => {
      expect(source).not.toMatch(REMOTE_REFERENCE);
    });
  });
});
