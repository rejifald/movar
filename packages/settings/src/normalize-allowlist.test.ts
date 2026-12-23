import { describe, expect, it } from 'vitest';
import { DOMAIN_PATTERN, isStorableDomain, normaliseDomain, normalizeAllowlist } from './index';

describe('normaliseDomain', () => {
  it('reduces a pasted URL / www / mixed case to the bare domain', () => {
    expect(normaliseDomain('  HTTPS://www.Example.com/path?q=1  ')).toBe('example.com');
    expect(normaliseDomain('http://example.com:8080')).toBe('example.com');
    expect(normaliseDomain('www.news.example.co.uk')).toBe('news.example.co.uk');
  });
});

describe('DOMAIN_PATTERN', () => {
  it('accepts dotted registrable domains, accepts localhost, rejects other bare labels and wildcards', () => {
    expect(DOMAIN_PATTERN.test('example.com')).toBe(true);
    expect(DOMAIN_PATTERN.test('sub.example.co.uk')).toBe(true);
    expect(DOMAIN_PATTERN.test('localhost')).toBe(true);
    expect(DOMAIN_PATTERN.test('intranet')).toBe(false);
    expect(DOMAIN_PATTERN.test('localhostx')).toBe(false);
    expect(DOMAIN_PATTERN.test('xlocalhost')).toBe(false);
    expect(DOMAIN_PATTERN.test('*.example.com')).toBe(false);
    expect(DOMAIN_PATTERN.test('')).toBe(false);
  });
});

describe('isStorableDomain', () => {
  it('is true for a host/URL that normalizeAllowlist would keep', () => {
    expect(isStorableDomain('example.com')).toBe(true);
    expect(isStorableDomain('https://www.Example.com/path')).toBe(true);
    expect(isStorableDomain('news.example.co.uk')).toBe(true);
  });

  it('is false for a dotless host and other un-storable input', () => {
    // A bare label (an intranet name, a TLD), a wildcard, and empty input —
    // exactly what normalizeAllowlist drops at the storage boundary.
    expect(isStorableDomain('intranet')).toBe(false);
    expect(isStorableDomain('ua')).toBe(false);
    expect(isStorableDomain('com')).toBe(false);
    expect(isStorableDomain('*.example.com')).toBe(false);
    expect(isStorableDomain('')).toBe(false);
  });

  it('agrees with normalizeAllowlist per entry', () => {
    for (const host of [
      'example.com',
      'www.example.com',
      'localhost',
      '127.0.0.1',
      'intranet',
      'ua',
      '*.example.com',
      '',
      'a.b.c',
    ]) {
      expect(isStorableDomain(host)).toBe(normalizeAllowlist([host]).length === 1);
    }
  });
});

describe('normalizeAllowlist', () => {
  it('normalises every entry to the canonical stored form', () => {
    expect(normalizeAllowlist(['HTTPS://www.Example.com/', 'http://Foo.NET:443/x'])).toEqual([
      'example.com',
      'foo.net',
    ]);
  });

  it('keeps localhost, typed bare, with a port or as a URL, as one entry', () => {
    for (const input of ['localhost', 'localhost:3000', 'http://localhost:3000/path']) {
      expect(normalizeAllowlist([input])).toEqual(['localhost']);
    }
    expect(
      normalizeAllowlist(['localhost', 'localhost:3000', 'http://localhost:3000/path']),
    ).toEqual(['localhost']);
  });

  it('keeps 127.0.0.1', () => {
    expect(normalizeAllowlist(['http://127.0.0.1:3000/x'])).toEqual(['127.0.0.1']);
  });

  it('drops entries that are not syntactically valid domains', () => {
    // bare label (no dot), a wildcard pattern, and an empty/whitespace entry.
    expect(
      normalizeAllowlist(['intranet', 'ua', '*.example.com', '   ', 'ok.example.com']),
    ).toEqual(['ok.example.com']);
  });

  it('de-dupes across forms that collapse to the same domain, first-seen order', () => {
    expect(
      normalizeAllowlist(['example.com', 'www.example.com', 'HTTPS://example.com/a', 'b.org']),
    ).toEqual(['example.com', 'b.org']);
  });

  it('is idempotent', () => {
    const once = normalizeAllowlist(['www.example.com', 'localhost', 'intranet', 'b.org']);
    expect(normalizeAllowlist(once)).toEqual(once);
  });

  it('returns an empty list for an all-invalid input', () => {
    expect(normalizeAllowlist(['intranet', '', 'no_dot'])).toEqual([]);
  });
});
