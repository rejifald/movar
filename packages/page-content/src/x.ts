/**
 * X (x.com / twitter.com) PageExtractor: one ContentNode per post, and one more
 * for the post it quotes.
 *
 * Survey of x.com, 2026-12-30, Ukrainian UI:
 *
 * | Fact           | Signed in                              | Signed out (profile pages)                          |
 * | -------------- | -------------------------------------- | --------------------------------------------------- |
 * | Post           | `article[role=article][data-testid=tweet]` | `li > div[role=article][data-href] > article[role=none]` |
 * | Text block     | `div[dir=auto][lang][data-testid=tweetText]` | `div[dir=auto][lang] > span[id$="-text"]` (no data-testid anywhere) |
 * | Permalink      | `a[href*="/status/"]`                  | also `data-href` on the wrapper                     |
 * | Quoted post    | `div[role=link][tabindex=0]` inside the same `article` | not observed                     |
 *
 * Signed-in list items are absolutely positioned in a virtualised list: X
 * removes posts and builds new elements while scrolling (no element reused, no
 * text edited in place), so a mark on an element is lost. Hence `revealKey`.
 *
 * X machine-translates some posts: the text block is then Ukrainian with
 * `lang="uk"`, and a `div[dir=ltr]` stands before it, outside the block:
 * `svg`, `span` «Мова оригіналу: російська», then on a post (not on a quote) the
 * «Показати оригінал» button. The span is read into `translatedFrom`; the line
 * never enters the text sample.
 *
 * `lang` is X's guess and often wrong (short Ukrainian posts are labelled `ru`,
 * Belarusian ones `ru` or `uk`), so it goes to `langHint`, never `declaredLang`.
 *
 * Covered: both front ends above, quoted posts and translated posts in the
 * signed-in markup. A post with no text block gets no node (fail open).
 *
 * NOT verified: the running extension on the signed-in home feed and long reply
 * threads (only the selectors were checked there), mobile X, how a signed-out
 * quote is marked up, and the translation line's wording under a non-Ukrainian
 * UI (unrecognised wording leaves `translatedFrom` unset). Because of the quote
 * gap, a post's text is its FIRST unquoted block: a second one is left unread
 * rather than mixed into the post's sample.
 *
 * This module registers itself on import. Importers only need:
 *   import '@movar/page-content/x';
 */
import { isXHost } from '@movar/host-match';
import { normalizeBCP47, normalizeLanguageCode } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import type { ContentNode, PageContentModel, PageExtractor } from './types';
import { serializeElementText } from './serialize';
import { registerExtractor } from './registry';

const TEXT_BLOCK_SELECTOR = 'div[dir="auto"][lang]';
const QUOTE_SELECTOR = 'div[role="link"]';
const PERMALINK_SELECTOR = 'a[href*="/status/"]';
/** The original-language label. Matched against each child of the line, never
 *  the line as a whole: on a post its text runs on into the button's
 *  («…російськаПоказати оригінал»). */
const TRANSLATED_LINE = /^Мова оригіналу:\s*(\p{L}+)$/u;
const STATUS_ID = /\/status\/(\d+)/;

/** The quoted-post box `el` sits in within `article`, or null for the post's
 *  own content. */
function quoteOf(el: Element, article: Element): HTMLElement | null {
  const quote = el.closest<HTMLElement>(QUOTE_SELECTOR);
  return quote !== null && quote !== article && article.contains(quote) ? quote : null;
}

/** The language named by an original-language line, if `line` is one. */
function originalLanguage(line: Element): LanguageCode | null {
  for (const part of line.children) {
    const name = TRANSLATED_LINE.exec(part.textContent.replace(/\s+/g, ' ').trim())?.[1];
    if (name !== undefined) return normalizeLanguageCode(name);
  }
  return null;
}

/** The language X says it translated `block` from: the line
 *  stands before the block, in the same post or quote. */
function translatedFrom(
  article: Element,
  quote: HTMLElement | null,
  block: Element,
): LanguageCode | undefined {
  for (const line of (quote ?? article).querySelectorAll('div[dir="ltr"]')) {
    if (quoteOf(line, article) !== quote || line.closest(TEXT_BLOCK_SELECTOR) !== null) continue;
    if ((line.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) continue;
    const language = originalLanguage(line);
    if (language !== null) return language;
  }
  return undefined;
}

/** The post's status id: from the signed-out wrapper's `data-href`, else from
 *  its own permalink — the timestamp link first, since a post can link to other
 *  statuses. */
function statusId(article: Element): string | undefined {
  const wrapper = article.closest('[data-href*="/status/"]');
  const links = [...article.querySelectorAll(PERMALINK_SELECTOR)].filter(
    (link) => quoteOf(link, article) === null && link.closest(TEXT_BLOCK_SELECTOR) === null,
  );
  const permalink = links.find((link) => link.querySelector('time') !== null) ?? links[0];
  const url = wrapper?.getAttribute('data-href') ?? permalink?.getAttribute('href') ?? '';
  return STATUS_ID.exec(url)?.[1];
}

function postNode(
  el: HTMLElement,
  article: Element,
  quote: HTMLElement | null,
  block: Element,
): ContentNode {
  const node: ContentNode = {
    el,
    kind: 'post',
    hideMode: 'blur',
    // Hiding a post makes X load more to replace it.
    curtainOnly: true,
    text: serializeElementText(block as HTMLElement),
  };
  const hint = normalizeBCP47(block.getAttribute('lang') ?? '');
  if (hint !== null) node.langHint = hint;
  const original = translatedFrom(article, quote, block);
  if (original !== undefined) node.translatedFrom = original;
  return node;
}

/** The nodes of one `article`: the post, then the post it quotes. */
function postNodes(article: HTMLElement): ContentNode[] {
  const id = statusId(article);
  const nodes: ContentNode[] = [];
  const blocks = [...article.querySelectorAll(TEXT_BLOCK_SELECTOR)];

  const own = blocks.find((block) => quoteOf(block, article) === null);
  if (own !== undefined) {
    const node = postNode(article, article, null, own);
    if (id !== undefined) node.revealKey = id;
    nodes.push(node);
  }

  for (const block of blocks) {
    const quote = quoteOf(block, article);
    if (quote === null || nodes.some((node) => node.el === quote)) continue;
    const node = postNode(quote, article, quote, block);
    node.within = article;
    if (id !== undefined) node.revealKey = `${id}:quote`;
    nodes.push(node);
  }
  return nodes;
}

function extractX(root: ParentNode): PageContentModel {
  const nodes = [...root.querySelectorAll<HTMLElement>('article')].flatMap((article) =>
    postNodes(article),
  );
  return { extractor: 'x', nodes };
}

export const X_EXTRACTOR: PageExtractor = {
  id: 'x',
  matches: isXHost,
  extract: extractX,
};

// Self-register on import so `import '@movar/page-content/x'` is all a caller
// needs to activate this extractor.
registerExtractor(X_EXTRACTOR);
