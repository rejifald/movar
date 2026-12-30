import { describe, expect, it } from 'vitest';
import { X_EXTRACTOR } from './x';

const RU = 'Сегодня мы пойдём гулять по городу';
const UK = 'Сьогодні ми підемо гуляти містом';
const LINE = `<div><div dir="ltr"><svg></svg><span>Мова оригіналу: російська</span><button aria-label="Показати оригінал">Показати оригінал</button></div></div>`;

const block = (lang: string, text: string): string =>
  `<div dir="auto" lang="${lang}" data-testid="tweetText"><span>${text}</span></div>`;

const permalink = (id: string): string =>
  `<a href="/someone/status/${id}"><time datetime="2026-12-30">2 год</time></a>`;

const tweet = (inner: string, id = '42'): string =>
  `<article role="article" data-testid="tweet">${permalink(id)}${inner}</article>`;

const quote = (inner: string): string => `<div role="link" tabindex="0">${inner}</div>`;

function extract(html: string): ReturnType<typeof X_EXTRACTOR.extract>['nodes'] {
  document.body.innerHTML = html;
  return X_EXTRACTOR.extract(document).nodes;
}

describe('X_EXTRACTOR.matches', () => {
  it.each([
    'x.com',
    'www.x.com',
    'mobile.x.com',
    'twitter.com',
    'www.twitter.com',
    'mobile.twitter.com',
    'x.com.',
  ])('matches %s', (host) => {
    expect(X_EXTRACTOR.matches(host)).toBe(true);
  });

  it.each(['pro.x.com', 'api.x.com', 'help.twitter.com', 'fakex.com', 'x.com.evil.com'])(
    'rejects %s',
    (host) => {
      expect(X_EXTRACTOR.matches(host)).toBe(false);
    },
  );
});

describe('X_EXTRACTOR.extract', () => {
  it('reads a signed-in post: text, hint, key, curtain-only', () => {
    const [node, ...rest] = extract(tweet(block('ru', RU)));

    expect(rest).toHaveLength(0);
    expect(node).toMatchObject({
      kind: 'post',
      text: RU,
      langHint: 'ru',
      revealKey: '42',
      curtainOnly: true,
    });
    expect(node?.el.tagName).toBe('ARTICLE');
    expect(node?.declaredLang).toBeUndefined();
    expect(node?.translatedFrom).toBeUndefined();
  });

  it('reads a signed-out post, keyed by the wrapper data-href', () => {
    const nodes = extract(
      `<ul><li><div role="article" data-href="/someone/status/77"><article role="none">
        <div dir="auto" lang="uk"><span id="id__1-text">${UK}</span></div>
      </article></div></li></ul>`,
    );

    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ text: UK, langHint: 'uk', revealKey: '77' });
  });

  it('gives a quoted post its own node, text, hint and key', () => {
    const [outer, inner] = extract(tweet(block('uk', UK) + quote(block('ru', RU))));

    expect(outer).toMatchObject({ text: UK, langHint: 'uk', revealKey: '42' });
    expect(inner).toMatchObject({ text: RU, langHint: 'ru', revealKey: '42:quote' });
    expect(inner?.within).toBe(outer?.el);
    expect(inner?.el.getAttribute('role')).toBe('link');
  });

  it('keeps a quote-only repost to the quote node', () => {
    const nodes = extract(tweet(quote(block('ru', RU))));

    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.el.getAttribute('role')).toBe('link');
  });

  it('keys on the timestamp permalink, not a status the post links to', () => {
    const nodes = extract(
      `<article><a href="/other/status/9">link</a>${permalink('42')}${block('uk', UK)}</article>`,
    );

    expect(nodes[0]?.revealKey).toBe('42');
  });

  it('leaves the key unset without a status id', () => {
    const nodes = extract(`<article>${block('uk', UK)}</article>`);

    expect(nodes[0]?.revealKey).toBeUndefined();
  });

  it('reads the original language and keeps the line out of the sample', () => {
    const [node] = extract(tweet(LINE + block('uk', UK)));

    expect(node).toMatchObject({ translatedFrom: 'ru', text: UK });
  });

  it('reads a translation line inside a quote as the quote’s alone', () => {
    const [outer, inner] = extract(tweet(block('uk', UK) + quote(LINE + block('uk', UK))));

    expect(outer?.translatedFrom).toBeUndefined();
    expect(inner).toMatchObject({ translatedFrom: 'ru', text: UK });
  });

  it.each([
    ['an unknown language name', '<div dir="ltr"><span>Мова оригіналу: ельфійська</span></div>'],
    ['another wording', '<div dir="ltr">Перекладено з російської</div>'],
  ])('leaves translatedFrom unset for %s', (_label, line) => {
    expect(extract(tweet(line + block('uk', UK)))[0]?.translatedFrom).toBeUndefined();
  });

  it('ignores the same words after the text or inside it', () => {
    const after = extract(tweet(block('uk', UK) + LINE));
    const inside = extract(
      tweet(block('uk', '<div dir="ltr"><span>Мова оригіналу: російська</span></div>')),
    );

    expect(after[0]?.translatedFrom).toBeUndefined();
    expect(inside[0]?.translatedFrom).toBeUndefined();
  });

  it('carries no hint for a label that is no language', () => {
    expect(extract(tweet(block('qme', UK)))[0]?.langHint).toBeUndefined();
  });

  it('reads only the first unquoted block of a post', () => {
    expect(extract(tweet(block('uk', UK) + block('ru', RU))).map((n) => n.text)).toEqual([UK]);
  });

  it('emits no node for a post with no text block', () => {
    expect(extract(tweet('<img alt="фото">'))).toEqual([]);
  });
});
