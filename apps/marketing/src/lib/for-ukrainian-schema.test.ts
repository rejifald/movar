import { describe, expect, it } from 'vitest';
import { z } from 'astro/zod';

import { projectSchema } from './for-ukrainian-schema';
import { entriesInSphere, markShape } from './for-ukrainian';
import type { Sphere } from './for-ukrainian';

/**
 * Stands in for Astro's `image()`: a path in, image metadata out — the shape
 * the content layer hands the schema. It accepts any path, so every rejection
 * below is the schema's own rule and not this fake's.
 */
const fakeImage = () =>
  z.string().transform((src) => ({ src, width: 120, height: 32, format: 'svg' as const }));

const schema = projectSchema(fakeImage);

const entry = {
  name: 'Проєкт',
  sphere: 'games',
  url: 'https://example.com/',
  summary: { uk: 'Опис.', en: 'Summary.' },
  lastVerified: '2026-11-12',
};

const markConsent = { date: '2026-11-12', channel: 'email' };

describe('projects schema — spheres', () => {
  it.each([
    ['one sphere', 'games', ['games']],
    ['a list of one', ['games'], ['games']],
    ['several spheres', ['games', 'creators'], ['games', 'creators']],
  ])('reads %s as a list', (_label, sphere, expected) => {
    expect(schema.parse({ ...entry, sphere }).sphere).toEqual(expected);
  });

  it.each([
    ['an empty list', []],
    ['a sphere named twice', ['games', 'games']],
    ['an unknown sphere', 'podcasts'],
    ['an unknown sphere in a list', ['games', 'podcasts']],
  ])('rejects %s', (_label, sphere) => {
    expect(schema.safeParse({ ...entry, sphere }).success).toBe(false);
  });
});

const inSpheres = (name: string, ...sphere: Sphere[]) => ({ data: { name, sphere } });

describe('entriesInSphere', () => {
  const entries = [inSpheres('one', 'games'), inSpheres('both', 'games', 'creators')];
  const namesIn = (sphere: Sphere) =>
    entriesInSphere(entries, sphere).map((found) => found.data.name);

  it('lists an entry under every sphere it names, and nowhere else', () => {
    expect(namesIn('games')).toEqual(['one', 'both']);
    expect(namesIn('creators')).toEqual(['both']);
    expect(namesIn('media')).toEqual([]);
  });
});

describe('projects schema — mark permission', () => {
  it('accepts an entry with neither a mark nor a permission record', () => {
    expect(schema.safeParse(entry).success).toBe(true);
  });

  it('accepts an SVG mark with a permission record', () => {
    const parsed = schema.safeParse({ ...entry, mark: './marks/project.svg', markConsent });
    expect(parsed.success).toBe(true);
  });

  it('rejects a mark without a permission record', () => {
    const parsed = schema.safeParse({ ...entry, mark: './marks/project.svg' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path)).toContainEqual(['markConsent']);
  });

  it('rejects a permission record without a mark', () => {
    const parsed = schema.safeParse({ ...entry, markConsent });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path)).toContainEqual(['markConsent']);
  });

  it.each(['./marks/project.png', './marks/project.webp', './marks/project.svg.png'])(
    'rejects a non-SVG mark (%s), even with a permission record',
    (mark) => {
      const parsed = schema.safeParse({ ...entry, mark, markConsent });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.path)).toContainEqual(['mark']);
    },
  );

  it('keeps the person rule: a named individual still needs consent', () => {
    expect(schema.safeParse({ ...entry, person: true }).success).toBe(false);
    expect(schema.safeParse({ ...entry, person: true, consent: markConsent }).success).toBe(true);
  });
});

describe('markShape', () => {
  it.each([
    [{ width: 24, height: 24 }, 'square'],
    [{ width: 36, height: 24 }, 'square'], // exactly 1.5 is still a symbol
    [{ width: 37, height: 24 }, 'wordmark'],
    [{ width: 120, height: 32 }, 'wordmark'],
    [{ width: 16, height: 32 }, 'square'], // a tall mark takes the square box
  ] as const)('%o → %s', (mark, shape) => {
    expect(markShape(mark)).toBe(shape);
  });
});
