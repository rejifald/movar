import { describe, expect, it } from 'vitest';
import { siteKey } from './site-key';

describe('siteKey', () => {
  it.each([
    ['example.com', 'example.com'],
    ['a.b.example.com', 'example.com'],
    ['example.com.', 'example.com'],
    ['shop.example.com.ua', 'example.com.ua'],
    ['www.example.co.uk', 'example.co.uk'],
    ['192.168.0.1', '192.168.0.1'],
    ['[::1]', '[::1]'],
    ['localhost', 'localhost'],
  ])('reads %s as %s', (hostname, site) => {
    expect(siteKey(hostname)).toBe(site);
  });
});
