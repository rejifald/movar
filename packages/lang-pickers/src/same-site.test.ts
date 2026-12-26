import { describe, expect, it } from 'vitest';
import { isSameSiteUrl } from './same-site';

const url = (host: string): string => `https://${host}/some/page?lang=uk`;

describe('isSameSiteUrl', () => {
  it.each([
    ['example.com', 'example.com'],
    ['example.com', 'www.example.com'],
    ['ru.example.com', 'ua.example.com'],
    ['ru.example.com', 'example.com'],
    ['www.example.com', 'uk.example.com'],
    ['m.ru.example.com', 'uk.example.com'],
    ['ru.shop.example.com', 'shop.example.com'],
    ['ru.example.com.ua', 'example.com.ua'],
    ['ru-ru.example.com', 'uk-ua.example.com'],
    ['EXAMPLE.com', 'example.com.'],
    ['localhost', 'localhost'],
    ['127.0.0.1', '127.0.0.1'],
  ])('accepts %s → %s', (from, to) => {
    expect(isSameSiteUrl(url(to), url(from))).toBe(true);
  });

  it.each([
    ['example.com', 'evil.example'],
    ['example.com', 'example.com.evil.example'],
    ['example.com', 'notexample.com'],
    ['example.com', 'uk.evil.example'],
    ['example.ru', 'example.ua'],
    // Hosts that hand out subdomains: siblings belong to different people.
    ['alice.github.io', 'mallory.github.io'],
    ['github.io', 'mallory.github.io'],
    // A language-looking name directly under a shared suffix IS the site.
    ['ru.com.ua', 'uk.com.ua'],
    ['ru.co.uk', 'en.co.uk'],
    // Only a language-region label is peeled, not any label that starts like one.
    ['ru-shop.example.com', 'uk-shop.example.com'],
    ['127.0.0.1', '10.0.0.1'],
  ])('rejects %s → %s', (from, to) => {
    expect(isSameSiteUrl(url(to), url(from))).toBe(false);
  });

  it('ignores the port and the scheme, and never matches a URL without a host', () => {
    expect(isSameSiteUrl('http://example.com:8080/uk', 'https://example.com/')).toBe(true);
    expect(isSameSiteUrl('https://example.com@evil.example/uk', 'https://example.com/')).toBe(
      false,
    );
    for (const bad of ['', 'not a url', 'javascript:void(0)', 'data:text/html,x']) {
      expect(isSameSiteUrl(bad, 'https://example.com/')).toBe(false);
      expect(isSameSiteUrl(bad, bad)).toBe(false);
    }
  });
});
