import { describe, expect, it } from 'vitest';
import { decodeDocument, decodeHeaderValue } from './charset';
import { encodeSingleByte } from './charset.test-utils';

const TEXT = 'Їжак з’їв ґрунт';
const HEADER_1251 = 'text/html; charset=windows-1251';
const UTF8_MARK = [0xef, 0xbb, 0xbf];

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const cp1251 = (text: string): Uint8Array => encodeSingleByte(text, 'windows-1251');
/** A declaration that starts `offset` bytes into the document. */
const declaredAt = (offset: number): string =>
  `${' '.repeat(offset)}<meta charset="windows-1251">ї`;
/** What `fetch` hands over for a header the server sent as raw bytes. */
const onePerByte = (bytes: Uint8Array): string => String.fromCodePoint(...bytes);

describe('decodeDocument', () => {
  it.each([
    HEADER_1251,
    'text/html;charset="windows-1251"',
    "text/html; charset='windows-1251'",
    'text/html; CHARSET=Windows-1251; boundary=x',
    'text/html; charset=cp1251',
  ])('decodes the charset the header declares: %s', (contentType) => {
    expect(decodeDocument(cp1251(TEXT), contentType)).toBe(TEXT);
  });

  it.each(['koi8-u', 'iso-8859-5', 'ibm866', 'x-mac-cyrillic'])(
    'decodes the other Cyrillic encodings: %s',
    (label) => {
      const text = 'Привет';
      expect(decodeDocument(encodeSingleByte(text, label), `text/html; charset=${label}`)).toBe(
        text,
      );
    },
  );

  it.each([
    '<meta charset="windows-1251">',
    '<META CHARSET=windows-1251 />',
    "<meta name='x' charset = 'windows-1251'>",
    '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">',
    '<meta content="text/html; charset=windows-1251" http-equiv=content-type>',
    '<!-- <meta charset="utf-8"> --><meta charset="windows-1251">',
    '<html data-x="<meta charset=utf-8>"><meta charset="windows-1251">',
    '<meta charset="no-such-charset"><meta charset="windows-1251">',
    // The first of a repeated attribute wins, as in a browser's own parser.
    '<meta charset="windows-1251" charset="utf-8">',
    // A pragma with no `content` declares nothing.
    '<meta http-equiv="Content-Type"><meta charset="windows-1251">',
  ])('decodes the charset only the markup declares: %s', (markup) => {
    const html = `${markup}<p>${TEXT}</p>`;
    expect(decodeDocument(cp1251(html), null)).toBe(html);
    expect(decodeDocument(cp1251(html), 'text/html')).toBe(html);
  });

  it.each([
    ['no declaration', '', null],
    ['a header', '', 'text/html; charset=utf-8'],
    ['markup', '<meta charset="utf-8">', null],
    // Readable as ASCII, so it cannot be the UTF-16 it claims to be.
    ['markup claiming utf-16', '<meta charset="utf-16">', null],
  ])('leaves UTF-8 as it was, given %s', (_, markup, contentType) => {
    const html = `${markup}<p>${TEXT}</p>`;
    expect(decodeDocument(utf8(html), contentType)).toBe(html);
    expect(decodeDocument(new Uint8Array([...UTF8_MARK, ...utf8(html)]), contentType)).toBe(html);
  });

  it('puts a byte-order mark above the header, and the header above the markup', () => {
    const marked = new Uint8Array([...UTF8_MARK, ...utf8(TEXT)]);
    expect(decodeDocument(marked, HEADER_1251)).toBe(TEXT);

    const html = `<meta charset="utf-8"><p>${TEXT}</p>`;
    expect(decodeDocument(cp1251(html), HEADER_1251)).toBe(html);
  });

  it('reads UTF-16 off its byte-order mark, either way round', () => {
    expect(decodeDocument(new Uint8Array([0xff, 0xfe, 0x57, 0x04]), null)).toBe('ї');
    expect(decodeDocument(new Uint8Array([0xfe, 0xff, 0x04, 0x57]), null)).toBe('ї');
  });

  it('asks the next step when the platform does not know the label', () => {
    const unknown = 'text/html; charset=no-such-charset';
    const html = `<meta charset="windows-1251"><p>${TEXT}</p>`;
    expect(decodeDocument(cp1251(html), unknown)).toBe(html);
    expect(decodeDocument(utf8(TEXT), unknown)).toBe(TEXT);
  });

  /** Never a guessed Latin encoding: that spells Cyrillic as somebody's words. */
  it('replaces what is not UTF-8 when nothing declared an encoding', () => {
    expect(decodeDocument(cp1251('<p>так</p>'), null)).toBe('<p>\uFFFD\uFFFD\uFFFD</p>');
  });

  it('stops looking for a declaration after 1024 bytes', () => {
    expect(decodeDocument(cp1251(declaredAt(900)), null)).toContain('ї');
    expect(decodeDocument(cp1251(declaredAt(1024)), null)).toContain('\uFFFD');
  });
});

describe('decodeHeaderValue', () => {
  it('reads raw UTF-8 bytes as UTF-8', () => {
    expect(decodeHeaderValue(onePerByte(utf8('/укр/')))).toBe('/укр/');
  });

  it.each(['/uk/', '/%D1%83%D0%BA%D1%80/', '/укр/', onePerByte(cp1251('/укр/'))])(
    'leaves anything else as it came: %s',
    (value) => {
      expect(decodeHeaderValue(value)).toBe(value);
    },
  );
});
