/**
 * Bytes to text, for everything the Node collector reads: a response body, a
 * built page on disk, a header value.
 *
 * `fetch`'s own `text()` always decodes UTF-8 and ignores the charset the
 * response declared, and a windows-1251 page read that way is replacement
 * characters from end to end. Every rule that reads text would then judge the
 * collector's garbage and publish the result about the site, so the encoding is
 * settled here, in the order a browser settles it:
 *
 * 1. a byte-order mark, which outranks every declaration;
 * 2. the `Content-Type` charset;
 * 3. a `<meta charset>` or its `http-equiv` form, inside the first
 *    {@link PRESCAN_BYTES} bytes;
 * 4. UTF-8, with a replacement character for each byte sequence that is not.
 *
 * A label the platform does not know counts as no declaration and the next step
 * is asked. Step 4 is where this leaves browsers, which fall back to a
 * locale-dependent legacy encoding: an undeclared page is UTF-8 in practice, and
 * where it is not, replacement characters are text no classifier will name a
 * language for, while a guessed Latin encoding turns Cyrillic into letters that
 * look like somebody's words.
 *
 * `AuditProbe.swift` follows the same four steps. Both runtimes hash the decoded
 * text, so a page's identity agrees between them only while the steps do.
 */

/** How far into a document a declaration may sit and still count (WHATWG HTML §13.2.3.2). */
const PRESCAN_BYTES = 1024;

/** The byte-order marks, spelled as {@link headOf} reads their bytes. */
const BYTE_ORDER_MARKS: readonly (readonly [mark: string, label: string])[] = [
  ['\u00EF\u00BB\u00BF', 'utf8'],
  ['\u00FE\u00FF', 'utf-16be'],
  ['\u00FF\u00FE', 'utf-16le'],
];

/** The largest code point one byte can stand for. */
const MAX_BYTE = 255;

/** The start of a document, one character per byte, for reading declarations. */
function headOf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes.subarray(0, PRESCAN_BYTES));
}

/** A decoder for a declared label, or `null` for one the platform does not know. */
function decoderFor(label: string | null): TextDecoder | null {
  if (label === null) return null;
  try {
    return new TextDecoder(label);
  } catch {
    return null;
  }
}

function markedLabel(head: string): string | null {
  return BYTE_ORDER_MARKS.find(([mark]) => head.startsWith(mark))?.[1] ?? null;
}

/** The `charset=` of a `Content-Type`, whether it came from the header or a `<meta>`. */
function charsetParameter(contentType: string): string | null {
  const value = /charset\s*=\s*["']?([^\s"',;]+)/iu.exec(contentType);
  return value?.[1] ?? null;
}

/** One tag's attributes, names lower-cased; the first of a repeated name wins. */
function attributesOf(tag: string): ReadonlyMap<string, string> {
  const attributes = new Map<string, string>();
  // `charset = "x"` is one attribute, spaces and all.
  const joined = tag
    .split('=')
    .map((part) => part.trim())
    .join('=');
  for (const [pair] of joined.matchAll(/[^\s"'/=>]+(?:=(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/gu)) {
    const [name = '', ...value] = pair.split('=');
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, value.join('=').replaceAll(/["']/gu, '').trim());
  }
  return attributes;
}

/**
 * The decoder a document's own markup asks for.
 *
 * Comments are dropped and other tags stepped over whole, so a declaration
 * commented out, or quoted inside another element's attribute, is not read as
 * one. Markup readable as ASCII is not UTF-16 whatever it says, so that label
 * means UTF-8 here, as the prescan's spec has it.
 */
function markupDecoder(head: string): TextDecoder | null {
  const markup = head.replaceAll(/<!--[\s\S]*?(?:-->|$)/gu, '');
  for (const [tag] of markup.matchAll(/<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/giu)) {
    if (!/^<meta[\s/]/iu.test(tag)) continue;
    const attributes = attributesOf(tag.slice('<meta'.length));
    const pragma = attributes.get('http-equiv')?.trim().toLowerCase() === 'content-type';
    const label =
      attributes.get('charset') ??
      (pragma ? charsetParameter(attributes.get('content') ?? '') : null);
    const decoder = decoderFor(label);
    if (decoder === null) continue;
    return decoder.encoding.startsWith('utf-16') ? new TextDecoder() : decoder;
  }
  return null;
}

/**
 * Decode a document. `contentType` is the response header, or `null` where there
 * is none — a file on disk. A leading byte-order mark is consumed, never text.
 */
export function decodeDocument(bytes: Uint8Array, contentType: string | null): string {
  const head = headOf(bytes);
  const decoder =
    decoderFor(markedLabel(head)) ??
    decoderFor(contentType === null ? null : charsetParameter(contentType)) ??
    markupDecoder(head) ??
    new TextDecoder();
  return decoder.decode(bytes);
}

/**
 * A header value as the server meant it.
 *
 * `fetch` hands a header over one character per byte, so a `Location: /укр/`
 * sent as raw UTF-8 arrives as mojibake, and resolving that walks to a URL the
 * site never named. Browsers read those bytes as UTF-8 and so does this; a value
 * that is not valid UTF-8, or is already past one byte per character, is left
 * exactly as it came.
 */
export function decodeHeaderValue(value: string): string {
  const bytes = Array.from(value, (character) => character.codePointAt(0) ?? 0);
  if (bytes.some((byte) => byte > MAX_BYTE)) return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return value;
  }
}
