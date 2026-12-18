/**
 * Google SERP PageExtractor — produces { kind: 'result', hideMode: 'hide' }
 * nodes for Google search result pages.
 *
 * Organic-result text is classified from an allow-list of the result's OWN
 * content (title + snippet — see ORGANIC_CONTENT_SELECTORS), so Google's
 * injected UI-language chrome never contaminates the language sample and new
 * chrome needs no ignore-list. A whole-card-minus-chrome fallback
 * (FALLBACK_CHROME_SELECTOR) covers the rare case where a content anchor
 * rotates. Sponsored text ads (`[data-text-ad]`) and sponsored product tiles
 * («Рекламовані товари», `[data-pla] [data-pla-slot-pos]`) get the same treatment
 * for the same reason — they classify on their headline ALONE (AD_CONTENT_SELECTORS),
 * because Google injects a Search-UI-language location extension (address,
 * opening hours) that would otherwise flip a Russian ad to the interface
 * language. PAA rows have no inner structure, so they serialize whole. AI
 * Overview answers ride Google's own `data-rl` response-language label —
 * surfaced as `declaredLang`, so the filter can act on the declaration
 * instead of sampling the block's chrome-contaminated, late-streaming text.
 *
 * Product/shopping results carry no <h3> — their title is a `role="heading"`
 * div — so the <h3> anchor misses them and the whole card would slip through.
 * They're recovered by the standard `lang` attribute Google tags them with
 * (DECLARED_RESULT_SELECTOR): the same declared-language evidence class as
 * `data-rl`, folded into the organic bucket carrying that declaration, so the
 * filter decides them on Google's own label rather than their date-contaminated
 * snippet.
 *
 * AI Overview citation cards (the "N сайтів" sources list) have no durable
 * title anchor at all — the visible title is a bare <span>, and the cover-<a>
 * bundles it with Google's own "opens in new tab" UI chrome in one aria-label
 * string with no separator. They're recovered via the citation SNIPPET
 * (`[data-crb-snippet-text]`, AI_SOURCE_SNIPPET_SELECTOR), classified alone
 * with no whole-card fallback, same rationale as sponsored ads.
 *
 * This module registers itself on import. Importers only need:
 *   import './page-content/google';
 */
import { isGoogleHost } from '@movar/host-match';
import { normalizeBCP47 } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import type { ContentNode, PageContentModel, PageExtractor } from './types';
import { serializeContentText, serializeElementText, serializeNodeText } from './serialize';
import { registerExtractor } from './registry';

// ─── Selector constants ───────────────────────────────────────────────────
//
// Google ships two kinds of selector and only one is safe to build on:
//
//   - Obfuscated *styling* classes (div.tF2Cxc, div.MjjYud, jscontroller hashes
//     like Da4hkd/SC7lYd) are minifier output. They rotate without notice — a
//     selector built on them silently matches zero nodes after a redesign while
//     synthetic unit tests stay green. div.g already died this way. We do NOT
//     keep them even as fallbacks: a rotating fallback is just a deferred
//     silent-miss. If a layout isn't covered, the fix is another *reliable*
//     anchor, not a class crutch.
//   - Signals Google has kept for ~a decade because click-logging and a11y
//     depend on them: the #rso results-list id, the <h3> result title, and the
//     data-hveid logging attribute on each result card.
//
// Google uses no list semantics for web results — no <ul>/<li>, and the only
// role="listitem" elements are the search-mode tabs (Усі / Зображення / …), not
// results. So the durable anchor for an organic result is its <h3> title; we
// climb from there to the enclosing data-hveid card (the unit to hide).

/** Organic result titles: each web result is a title <h3> inside the #rso
 *  results list. We climb each <h3> to its {@link ORGANIC_CONTAINER}. */
const ORGANIC_TITLE_ANCHOR = '#rso h3';

/** The card an organic title sits in — its nearest data-hveid ancestor.
 *  Hiding this hides the whole result (title + snippet + url). */
const ORGANIC_CONTAINER = '[data-hveid]';

/** Some organic results carry no <h3>: product/shopping cards render their
 *  title as a `role="heading"` div, so {@link ORGANIC_TITLE_ANCHOR} never
 *  matches and the whole card slips through unfiltered. Google does, though,
 *  tag such a card's content with a standard `lang` attribute — the same
 *  declared-language evidence class as {@link DECLARED_LANG_ATTR} (data-rl),
 *  and a W3C attribute a11y depends on, so durable where a styling class isn't.
 *  We recover these missed results by that declaration: any `lang` scoped INSIDE
 *  #rso (so the page-level <html lang> and non-result chrome never match),
 *  climbed to its self-contained result unit and folded into the organic bucket
 *  carrying the normalized code as {@link ContentNode.declaredLang}. The filter
 *  then decides the card on Google's own label — no <h3> needed, and no
 *  dependence on sampling the card's chrome-contaminated text (the localized
 *  date «25 квіт. 2026 р.» that would otherwise pull a short Russian result
 *  toward the interface language). */
const DECLARED_RESULT_SELECTOR = '#rso [lang]';

/** "People also ask" (Схожі запитання) — one row of the accordion as its own
 *  node. `related-question-pair` is a *readable*, long-stable class (not a
 *  styling hash); scoping [data-q] to the block instead would reintroduce the
 *  rotating jscontroller hash. Per-row nodes keep filtering atomic — a Russian
 *  question is hidden while a Ukrainian one in the same block stays. */
const PAA_QUESTION_SELECTOR = 'div.related-question-pair';

/** `data-rl` — Google's response-language label: a generic language-BEARER
 *  attribute, not an AI-Overview marker per se (observed live: `data-rl="ru"`
 *  on the AI Overview's answer region of a Ukrainian SERP, but nothing about
 *  the attribute is answer-specific). Same durable `data-*` family as the
 *  data-hveid/data-sncf we already build on, and it carries a language
 *  *verdict*, not just a boundary: the normalized value is surfaced as
 *  {@link ContentNode.declaredLang}, which the filter decides on outright —
 *  strong enough to conceal a block before its streamed text arrives.
 *
 *  The label may sit on an inner text region, so the node's element is not
 *  the labeled element itself but the whole self-contained unit found by
 *  {@link declaredBlockFor} — the goal is to not see the unit at all
 *  (header, media carousel, "show more" included) when it isn't in a
 *  targeted language. On today's SERP the known carrier of this label is
 *  the AI Overview («Огляд від ШІ»), which is why labeled units map to the
 *  'ai-answer' card kind below. If the attribute rotates away we fail open
 *  (the block shows unfiltered), never closed. */
const DECLARED_LANG_ATTR = 'data-rl';

/** Elements carrying {@link DECLARED_LANG_ATTR}. */
const DECLARED_LANG_SELECTOR = '[data-rl]';

/** Allow-list of an organic result's OWN content — the title <h3> and the
 *  result snippet (`data-sncf="1"`, Google's structured-snippet "format 1"
 *  slot). These, and only these, drive language classification.
 *
 *  Why an allow-list and not whole-card text: Google injects its own chrome
 *  (the "Translate this page" link, a rich-annotation row) INTO each card,
 *  rendered in the user's Search language regardless of the result's language.
 *  Whole-card serialization sweeps that in and mislabels a short foreign result
 *  as the UI language — e.g. a Russian shopping result whose only distinctive
 *  Russian letters (`ы`/`э`/`ъ`/`ё`, rare in running text) get outnumbered by
 *  the Ukrainian chrome's `і`s, so it classifies as Ukrainian and is kept.
 *  Serializing only the content sidesteps that, AND — being an allow-list — it
 *  excludes any chrome Google adds LATER for free, with no ignore-list to grow.
 *  `data-sncf` is the durable `data-sn*` family (cf. the data-hveid/data-ved we
 *  anchor results on), not a rotating styling hash. */
const ORGANIC_CONTENT_SELECTORS = ['h3', '[data-sncf="1"]'];

/** Whole-card FALLBACK chrome block-list — consulted by {@link serializeContentText}
 *  ONLY when {@link ORGANIC_CONTENT_SELECTORS} comes up short (e.g. the snippet
 *  slot rotated away, leaving a bare title). It widens to the whole card with the
 *  two injected UI-language regions pruned, so we still get a usable, mostly
 *  chrome-free sample rather than classifying a title alone:
 *   - `[data-sncf="2"]` — the rich-annotation row (store rating «оцінка
 *     магазину», distance «Магазин поблизу», delivery «Безкоштовна доставка»).
 *   - `a[href*="translate.google.com"]` — the "Translate this page"
 *     («Перекласти цю сторінку») link, which Google injects precisely because it
 *     detected the result as foreign (`…&sl=ru&tl=uk`).
 *  This block-list is the defensive net, not the steady state — so it does not
 *  need to chase every new chrome type the way whole-card serialization would. */
const FALLBACK_CHROME_SELECTOR = '[data-sncf="2"], a[href*="translate.google.com"]';

/** The "Перекласти цю сторінку" / "Translate this page" link Google injects into
 *  a result card. Above it is pruned as UI-language CHROME; here the same
 *  element is read as EVIDENCE, because its href carries Google's own verdict on
 *  the result's language:
 *
 *      translate.google.com/translate?u=…&sl=ru&tl=uk&client=search
 *                                        ^^^^^ source language
 *
 *  Google emits this link ONLY for a result whose language differs from the
 *  interface language — verified against a live SERP: on a Ukrainian-interface
 *  page every Russian card carried `sl=ru`, and every Ukrainian card had no
 *  link at all. That makes `sl` a declared-language signal of exactly the same
 *  class as {@link DECLARED_LANG_ATTR} (data-rl) and the `lang` attribute on
 *  product cards, and it is surfaced the same way: as
 *  {@link ContentNode.declaredLang}, for the fused gate to decide on.
 *
 *  Why it matters: a shop card's own content can be almost pure product noise —
 *  «Реле напряжения ColorWay DS1, white (CW-VR16-01D)», «VP-3F40А M6R на
 *  DIN-рейку, 340А, 38500Вт» — which carries no Russian-distinctive letter for
 *  rungs 1–2 and gives franc so little running prose that it ranked such cards
 *  `ru` at a margin of 0.02–0.08 against a 0.22 hide bar (measured on live
 *  cards). They were kept while plainly Russian. The declaration decides those.
 *
 *  It cannot cost a Ukrainian card its place: the fusion lets a confident text
 *  read override the declaration (docs/per-snippet-language-detection.md's
 *  block-only asymmetry — a keep is free, only a hide is gated), so a
 *  mislabeled card still classifies on what it actually says, and a card whose
 *  text genuinely mixes languages stays kept. */
const TRANSLATE_LINK_SELECTOR = 'a[href*="translate.google.com"]';

/** Query param on {@link TRANSLATE_LINK_SELECTOR} holding the source language. */
const TRANSLATE_SOURCE_PARAM = 'sl';

/** Sponsored text ads (Реклама / «Спонсорований результат»): each ad card is a
 *  `data-text-ad` div — the same durable `data-*` family we anchor organic
 *  results on (data-hveid/data-sncf), not a rotating styling hash. Ads live in
 *  the `#tvcap`/`#bottomads` rails OUTSIDE `#rso`, and carry a
 *  `div[role="heading"]` headline instead of an `<h3>`, so the organic anchor
 *  never sees them — they need their own pass. Presence-matched (`[data-text-ad]`,
 *  not `="1"`) so a value change doesn't drop them. */
const SPONSORED_AD_SELECTOR = '[data-text-ad]';

/** Allow-list of a sponsored ad's OWN content: the headline
 *  `div[role="heading"]` (durable a11y role — screen readers announce an ad's
 *  headline as a heading, so Google keeps it, same rationale as the organic
 *  `<h3>`). This is the ONLY chrome-free content anchor an ad exposes: it has no
 *  `data-sncf` snippet, and Google injects a LOCATION extension (address, weekday
 *  opening hours, «Понад … відвідувань за останній місяць») rendered in the
 *  Search UI language. On a Russian ad shown to a Ukrainian user that injected
 *  chrome is Ukrainian and OUTWEIGHS the ad body — a whole-card sample flips the
 *  verdict to Ukrainian and the ad survives. So ads classify on the headline
 *  ALONE, with no whole-card fallback (see {@link toContentNode}): fail open (an
 *  unreadable headline → empty text → kept), never re-admit the localized chrome
 *  the way the organic fallback safely can. */
const AD_CONTENT_SELECTORS = ['[role="heading"]'];

/** Sponsored product-listing carousels («Рекламовані товари» / shopping PLA): a
 *  `data-pla` container of product tiles, living in the `#atvcap`/`#tvcap` ad
 *  rails OUTSIDE `#rso`. Presence-matched (`[data-pla]`, the same durable
 *  ad-disclosure `data-*` family as {@link SPONSORED_AD_SELECTOR}), so a
 *  slot-value change can't drop it. The CONTAINER is a LANDMARK ONLY, never a
 *  content node: it bounds the declared-block climbs ({@link declaredBlockFor})
 *  so an AI-Overview answer sharing an ancestor with an adjacent carousel can't
 *  swallow it, and a carousel packs many products in possibly-mixed languages, so
 *  concealing it wholesale would bury valid items (the reported over-cover bug).
 *  The decision is per TILE — see {@link PRODUCT_AD_TILE_SELECTOR}. */
const PRODUCT_AD_SELECTOR = '[data-pla]';

/** One product tile inside a {@link PRODUCT_AD_SELECTOR} carousel: the unit to
 *  classify and hide, so a Russian listing is concealed while its Ukrainian
 *  neighbours stay. `data-pla-slot-pos` is the tile's 1-based position — the same
 *  `data-pla*` family as the container, set on every tile's root (verified live on
 *  a mobile google.com.ua SERP, 2026-12-18), and presence-matched because its
 *  VALUE is a per-render ordinal. Tiles carry no `lang`, so the declared-result
 *  path never saw them; they classify on their title ({@link AD_CONTENT_SELECTORS})
 *  exactly like a text ad. The tile also holds the price and the merchant name
 *  (a brand/domain, language-neutral), so the headline alone is the sample. */
const PRODUCT_AD_TILE_SELECTOR = `${PRODUCT_AD_SELECTOR} [data-pla-slot-pos]`;

/** AI Overview citation ("N сайтів") cards — the sources list Google renders
 *  alongside its generated answer (in a hover popup AND a persistent aside
 *  list simultaneously, so a query can yield more card ELEMENTS than distinct
 *  sources; each is hidden independently, which is the correct outcome since
 *  either rendering may be the one on screen). `data-src-id` is the per-card
 *  container — presence-matched, the same durable `data-*` family as
 *  data-hveid/data-pla; its VALUE is a per-render slot index, never pinned.
 *  The card's visible title is a bare `<span>` with no durable anchor at all,
 *  and the enclosing cover-`<a>`'s `aria-label` bakes that title together with
 *  Google's own UI-language "opens in new tab" chrome with no separator
 *  (observed live: `aria-label="<title>. Відкриється в новій вкладці."`) — so
 *  sampling the aria-label would reintroduce the chrome-contamination bug
 *  ORGANIC_CONTENT_SELECTORS exists to avoid. `data-crb-snippet-text` (the
 *  citation snippet slot) is the durable, chrome-free alternative and long
 *  enough to classify on alone. */
const AI_SOURCE_SNIPPET_SELECTOR = '[data-crb-snippet-text]';

/** The card enclosing an {@link AI_SOURCE_SNIPPET_SELECTOR} match — the unit to hide. */
const AI_SOURCE_CARD_SELECTOR = '[data-src-id]';

/** Allow-list of an AI Overview source card's OWN content: the citation
 *  snippet alone. No whole-card fallback — like sponsored ads, the card's
 *  other visible text (the site-name row, e.g. "Магазин електротоварів") is
 *  Google's own UI-language chrome, so a missing/rotated snippet fails open
 *  (empty text, kept) rather than re-admitting that chrome into the sample. */
const AI_SOURCE_CONTENT_SELECTORS = [AI_SOURCE_SNIPPET_SELECTOR];

/** What a labeled answer's sample leaves out: Google's own chrome inside the
 *  `data-rl` region, which is written in the INTERFACE language whatever
 *  language the answer is in. Observed live on a Ukrainian SERP (Dec 2026):
 *   - `[role="heading"]`, `h1`–`h6` — the «Огляд від ШІ» header (a
 *     `div[role=heading]`) and the hidden «Відповідь у режимі ШІ» `<h3>`, both
 *     inside the labeled region;
 *   - `[data-ignore-copy]` — Google's own "not part of the answer" marker, on
 *     the copy/share toolbar, the citation-chip duplicates and the sources
 *     list;
 *   - `button`, `[role="button"]` — «Докладніше», «Про цю відповідь», the
 *     source-name citation chips;
 *   - {@link AI_SOURCE_CARD_SELECTOR} — the source cards, which are classified
 *     as nodes of their own and say nothing about the answer's language.
 *  While the answer is still streaming the header can be ALL the region holds,
 *  and «Огляд від ШІ» read as confident Ukrainian, overrode the block's `ru`
 *  label and kept the block for good. With the chrome pruned, a region with no
 *  answer yet samples empty and its declaration decides. The answer's own
 *  section headings (also `role=heading`) go with the chrome: they are a few
 *  words, and the paragraphs carry the language. Fails open — an answer Google
 *  marks as chrome wholesale samples empty, and the declaration decides. */
const AI_ANSWER_CHROME_SELECTOR = [
  '[data-ignore-copy]',
  '[role="heading"]',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'button',
  '[role="button"]',
  AI_SOURCE_CARD_SELECTOR,
].join(', ');

// ─── Extractor implementation ─────────────────────────────────────────────
//
// Host gate: SERP structure (#rso h3 → data-hveid, related-question-pair) is
// identical across every Google ccTLD, so this extractor accepts *any* google.*
// host via the shared `isGoogleHost` predicate (also used by the redirect rules
// in @movar/host-match, so both layers agree on what a Google host is). Non-SERP
// Google properties (mail/docs/maps/sites.google.com) match too, but extract()
// finds no #rso results there and returns no nodes, so running on them is
// harmless.

/**
 * Climb from an organic title <h3> to the result card enclosing it: the nearest
 * data-hveid ancestor. Returns null when there's no card boundary, or when
 * `closest` escapes a subtree `root` (it walks the live tree, not just `root`).
 */
function organicCardFor(h3: HTMLElement, root: ParentNode): HTMLElement | null {
  const card = h3.closest<HTMLElement>(ORGANIC_CONTAINER);
  if (!card) return null;
  if (root instanceof Element && !root.contains(card)) return null;
  return card;
}

/**
 * Climb from an AI Overview citation snippet to its enclosing
 * {@link AI_SOURCE_CARD_SELECTOR} card. Returns null when there's no card
 * boundary, or when the climb escapes a subtree `root`.
 */
function aiSourceCardFor(snippetEl: HTMLElement, root: ParentNode): HTMLElement | null {
  const card = snippetEl.closest<HTMLElement>(AI_SOURCE_CARD_SELECTOR);
  if (!card) return null;
  if (root instanceof Element && !root.contains(card)) return null;
  return card;
}

/**
 * Climb from a language-labeled element to the whole unit it labels: the
 * highest ancestor that still contains none of the page's other landmarks —
 * the #rso results list, any selected result/PAA card, any other labeled
 * block. A labeled unit is a self-contained subtree sitting NEXT TO the
 * results, never around them, so the climb tops out exactly one level below
 * their common ancestor: the full block, header and media carousel included,
 * not just the labeled text region. Landmarks already inside the labeled
 * element (a nested inner label) don't bound the climb — the outer label wins.
 *
 * With no landmark to bound the climb (no results on the page) the labeled
 * element itself is returned rather than risking a climb to <body>.
 */
function declaredBlockFor(
  rlEl: HTMLElement,
  root: ParentNode,
  landmarks: readonly Element[],
): HTMLElement {
  const foreign = landmarks.filter((l) => !rlEl.contains(l));
  if (foreign.length === 0) return rlEl;
  let block = rlEl;
  for (let parent = block.parentElement; parent !== null; parent = parent.parentElement) {
    if (root instanceof Element && !root.contains(parent)) break;
    if (foreign.some((f) => parent.contains(f))) break;
    block = parent;
  }
  return block;
}

/** The language-labeled units on a SERP, keyed for node-building: the set of
 *  blocks to hide, each block's declared language (normalized, when its label
 *  resolves), and the labeled REGION whose text classifies it. */
interface LabeledBlocks {
  blocks: Set<HTMLElement>;
  declaredByBlock: Map<HTMLElement, LanguageCode>;
  labelRegionByBlock: Map<HTMLElement, HTMLElement>;
}

/**
 * Collect language-labeled units, anchored on Google's data-rl declared-language
 * attribute (today: the AI Overview). Sanity guards: a labeled element that
 * CONTAINS the #rso results list, or any selected result/PAA card, cannot be a
 * self-contained labeled unit (those sit alongside the results, never around
 * them) — treating such a wrapper as one node would swallow the per-card nodes
 * via the outermost-wins pass and hide them wholesale on one verdict. Skip it
 * and let the per-card nodes do their atomic work. Each surviving label is
 * climbed to its whole unit ({@link declaredBlockFor}) so a conceal removes the
 * block's header and media, not just the labeled region; the label's value is
 * normalized HERE, so the model hands the filter a known code or nothing.
 *
 * `nestableUnits` bound the climb like `atomicUnits` but do NOT disqualify a
 * label that contains them: units that live INSIDE a labeled answer and are
 * judged on their own (the AI source cards).
 */
function collectLabeledBlocks(
  root: ParentNode,
  atomicUnits: readonly HTMLElement[],
  nestableUnits: readonly HTMLElement[],
): LabeledBlocks {
  const rso = root.querySelector('#rso');
  const labeled = [...root.querySelectorAll<HTMLElement>(DECLARED_LANG_SELECTOR)].filter(
    (el) => el.querySelector('#rso') === null && !atomicUnits.some((unit) => el.contains(unit)),
  );
  const landmarks = [...atomicUnits, ...nestableUnits];
  const blocks = new Set<HTMLElement>();
  const declaredByBlock = new Map<HTMLElement, LanguageCode>();
  const labelRegionByBlock = new Map<HTMLElement, HTMLElement>();
  for (const rlEl of labeled) {
    const block = declaredBlockFor(rlEl, root, [
      ...(rso === null ? [] : [rso]),
      ...landmarks,
      ...labeled.filter((other) => other !== rlEl),
    ]);
    blocks.add(block);
    // The classification sample is the LABELED region's own text, not the whole
    // block's: the block carries localized UI chrome («Показати більше») that
    // would pull a language read toward the interface language and mask a
    // foreign answer. The region itself still holds some of that chrome (the
    // «Огляд від ШІ» header, the sources list), which classificationText prunes
    // with AI_ANSWER_CHROME_SELECTOR. First label wins per block.
    if (!labelRegionByBlock.has(block)) labelRegionByBlock.set(block, rlEl);
    const declared = normalizeBCP47(rlEl.getAttribute(DECLARED_LANG_ATTR) ?? '');
    if (declared !== null && !declaredByBlock.has(block)) declaredByBlock.set(block, declared);
  }
  return { blocks, declaredByBlock, labelRegionByBlock };
}

/**
 * Google's own source-language verdict for `card`, read off the translate
 * link's `sl` param ({@link TRANSLATE_LINK_SELECTOR}). Returns null when the
 * card carries no such link — which is the normal case for a result already in
 * the interface language, and therefore NOT evidence of anything.
 *
 * Fails open on every unusable shape: an unparseable href, a missing `sl`, or a
 * code {@link normalizeBCP47} doesn't recognise all yield null, leaving the card
 * to be decided on its text alone exactly as before.
 */
function translateDeclaredLang(card: HTMLElement): LanguageCode | null {
  const link = card.querySelector<HTMLAnchorElement>(TRANSLATE_LINK_SELECTOR);
  if (!link) return null;
  let source: string | null;
  try {
    source = new URL(link.href).searchParams.get(TRANSLATE_SOURCE_PARAM);
  } catch {
    return null;
  }
  return source === null ? null : normalizeBCP47(source);
}

/** Google's translate-link verdict for every organic card that carries one.
 *  Cards without the link are simply absent — see {@link translateDeclaredLang}. */
function collectTranslateDeclared(
  organic: ReadonlySet<HTMLElement>,
): Map<HTMLElement, LanguageCode> {
  const declared = new Map<HTMLElement, LanguageCode>();
  for (const card of organic) {
    const lang = translateDeclaredLang(card);
    if (lang !== null) declared.set(card, lang);
  }
  return declared;
}

/** A set of declared-language result cards plus each block's normalized code. */
interface DeclaredResults {
  blocks: Set<HTMLElement>;
  declaredByBlock: Map<HTMLElement, LanguageCode>;
}

/**
 * Collect result cards Google labels with a `lang` attribute but that carry no
 * <h3> (product/shopping cards, whose title is a `role="heading"` div). Mirrors
 * {@link collectLabeledBlocks}'s guards and climb, with two differences: the
 * anchor is the standard `lang` attribute scoped to #rso, and {@link
 * extractGoogle} folds each block into the ORGANIC bucket — so these classify on
 * their own title+snippet allow-list and stay kind 'result', not 'ai-answer'.
 *
 * A `lang` element that CONTAINS a selected result/PAA/ad card can't itself be
 * one atomic result (it wraps one) — skip it and let the per-card nodes do their
 * atomic work. Each surviving label is climbed to its self-contained result unit
 * ({@link declaredBlockFor}); the code is normalized HERE. An inner `lang` span
 * (a foreign-language quote inside a result) resolves to its own block, but the
 * outermost-wins pass in {@link extractGoogle} drops it inside the enclosing
 * result — so the outer result's declaration is the one that survives.
 */
function collectDeclaredResults(
  root: ParentNode,
  atomicUnits: readonly HTMLElement[],
): DeclaredResults {
  const rso = root.querySelector('#rso');
  const labeled = [...root.querySelectorAll<HTMLElement>(DECLARED_RESULT_SELECTOR)].filter(
    (el) => !atomicUnits.some((unit) => el.contains(unit)),
  );
  const blocks = new Set<HTMLElement>();
  const declaredByBlock = new Map<HTMLElement, LanguageCode>();
  for (const langEl of labeled) {
    const block = declaredBlockFor(langEl, root, [
      ...(rso === null ? [] : [rso]),
      ...atomicUnits,
      ...labeled.filter((other) => other !== langEl),
    ]);
    blocks.add(block);
    const declared = normalizeBCP47(langEl.getAttribute('lang') ?? '');
    if (declared !== null && !declaredByBlock.has(block)) declaredByBlock.set(block, declared);
  }
  return { blocks, declaredByBlock };
}

/** The text sample used to classify one selected element's language, dispatched
 *  on its bucket. A text organic card classifies its own title+snippet
 *  (allow-list, widening to the whole card minus injected chrome only if those
 *  anchors come up short). A `lang`-DECLARED card (product/shopping result,
 *  folded into the organic bucket) classifies from that allow-list ALONE with NO
 *  whole-card fallback — because its non-content text is Google's UI-language
 *  chrome (the "Люди також шукають" pivots, the store-review prompt, the
 *  rich-annotation row). ORGANIC_CONTENT_SELECTORS keys the snippet on
 *  `data-sncf="1"`, but that slot is a POSITIONAL ordinal: an inline thumbnail
 *  row occupies slot 1 and shoves the snippet to `data-sncf="2"` — which
 *  FALLBACK_CHROME_SELECTOR then prunes as "chrome", and a snippet under the
 *  min-chars bar trips the fallback regardless. Either way the whole-card
 *  fallback re-admits that chrome, and a confident UI-language read overrides the
 *  reliable `lang` declaration (a short foreign result kept — the reported bug).
 *  With no fallback, an empty/short allow-list falls to the declaration (the
 *  fused gate decides on it), never to leaked chrome; a card whose snippet the
 *  allow-list DOES capture still corrects a genuine mislabel via that text — the
 *  same trade-off ads and AI-source cards already accept.
 *
 *  `isDeclared` is deliberately NOT "this node has a declaredLang". It means the
 *  declaration came from the card's OWN markup (a `lang` attribute, a `data-rl`
 *  label). A card declared only by Google's translate-link `sl`
 *  ({@link TRANSLATE_LINK_SELECTOR}) keeps the ordinary organic sampling,
 *  fallback included: the no-fallback rule above exists to stop injected chrome
 *  from overriding a declaration, but here it would cost the fallback's own
 *  protection — with the snippet anchor rotated away, a card whose `sl` is WRONG
 *  would be left with a title too thin to correct it, and a mislabeled Ukrainian
 *  result would be concealed on Google's say-so. Movar's asymmetry runs the
 *  other way (docs/per-snippet-language-detection.md): letting a Russian card
 *  through is the acceptable failure, hiding a Ukrainian one is not. So `sl`
 *  only ever ADDS evidence — it never narrows what the card is read from.
 *
 *  Sponsored ads classify their headline ALONE via {@link AD_CONTENT_SELECTORS}
 *  (a pure allow-list, no fallback, so Google's injected UI-language location
 *  extension never enters the sample — an empty headline yields empty text and
 *  the ad is kept, failing open). AI Overview source cards classify their
 *  citation snippet ALONE via {@link AI_SOURCE_CONTENT_SELECTORS}, same no-
 *  fallback rationale. A labeled unit classifies the labeled REGION's text (the
 *  answer) minus Google's in-region chrome ({@link AI_ANSWER_CHROME_SELECTOR}),
 *  keeping the block's UI chrome out even though the whole block conceals.
 *  Everything else (a PAA row) serializes whole — the row IS the question text. */
function classificationText(
  el: HTMLElement,
  organic: ReadonlySet<HTMLElement>,
  sponsored: ReadonlySet<HTMLElement>,
  aiSources: ReadonlySet<HTMLElement>,
  labeled: LabeledBlocks,
  isDeclared: boolean,
): string {
  if (organic.has(el)) {
    return isDeclared
      ? serializeNodeText(el, ORGANIC_CONTENT_SELECTORS)
      : serializeContentText(el, {
          content: ORGANIC_CONTENT_SELECTORS,
          excludeOnFallback: FALLBACK_CHROME_SELECTOR,
        });
  }
  if (sponsored.has(el)) return serializeNodeText(el, AD_CONTENT_SELECTORS);
  if (aiSources.has(el)) return serializeNodeText(el, AI_SOURCE_CONTENT_SELECTORS);
  const region = labeled.labelRegionByBlock.get(el);
  if (region !== undefined) return serializeElementText(region, AI_ANSWER_CHROME_SELECTOR);
  return serializeElementText(el);
}

/** Build the ContentNode for one selected element: its kind, its classification
 *  text ({@link classificationText}), and — for a `lang` product card or a
 *  `data-rl` answer, both of which reach `declaredByEl` — its declaration, which
 *  the fused gate decides on regardless of which source found it. */
function toContentNode(
  el: HTMLElement,
  organic: ReadonlySet<HTMLElement>,
  sponsored: ReadonlySet<HTMLElement>,
  labeled: LabeledBlocks,
  declaredByEl: ReadonlyMap<HTMLElement, LanguageCode>,
  aiSources: ReadonlySet<HTMLElement>,
  markupDeclared: ReadonlySet<HTMLElement>,
): ContentNode {
  let kind: ContentNode['kind'] = 'result';
  if (labeled.blocks.has(el) || aiSources.has(el)) kind = 'ai-answer';
  else if (sponsored.has(el)) kind = 'ad';

  const text = classificationText(
    el,
    organic,
    sponsored,
    aiSources,
    labeled,
    markupDeclared.has(el),
  );

  const node: ContentNode = { el, kind, hideMode: 'hide', text };
  const declared = declaredByEl.get(el);
  if (declared !== undefined) node.declaredLang = declared;
  return node;
}

function extractGoogle(root: ParentNode): PageContentModel {
  // Reliable sources, each in its own set because their text is serialized
  // differently (see toContentNode): organic results (anchor each #rso <h3> to
  // its data-hveid card), People-also-ask question rows, and sponsored ads.
  const organic = new Set<HTMLElement>();
  for (const h3 of root.querySelectorAll<HTMLElement>(ORGANIC_TITLE_ANCHOR)) {
    const card = organicCardFor(h3, root);
    if (card) organic.add(card);
  }

  const paa = new Set(root.querySelectorAll<HTMLElement>(PAA_QUESTION_SELECTOR));

  // Sponsored text ads — the paid rails above/below the organic results.
  const sponsored = new Set(root.querySelectorAll<HTMLElement>(SPONSORED_AD_SELECTOR));

  // Sponsored product carousels («Рекламовані товари»). The CONTAINER is a
  // LANDMARK ONLY — never added to `all` below, so never a node: it bounds the
  // climbs so a declared block (an AI Overview) whose shared ancestor also holds a
  // shopping carousel stops at that ancestor instead of swallowing the
  // still-valid carousel. Each product TILE inside it is its own ad node, decided
  // on its own title, so one Russian listing never buries the rest.
  const productAds = new Set(root.querySelectorAll<HTMLElement>(PRODUCT_AD_SELECTOR));
  for (const tile of root.querySelectorAll<HTMLElement>(PRODUCT_AD_TILE_SELECTOR)) {
    sponsored.add(tile);
  }

  // AI Overview citation cards (the "N сайтів" sources list) — outside #rso,
  // untouched by the organic/PAA/ad collection above.
  const aiSources = new Set<HTMLElement>();
  for (const snippet of root.querySelectorAll<HTMLElement>(AI_SOURCE_SNIPPET_SELECTOR)) {
    const card = aiSourceCardFor(snippet, root);
    if (card) aiSources.add(card);
  }

  // Declared-language results: cards Google labels with a standard `lang` whose
  // title is NOT an <h3> (product/shopping cards). Fold each into the organic
  // bucket — same result kind + own-content allow-list — and carry the
  // declaration so the fused gate can decide the card on Google's own label.
  const declaredResults = collectDeclaredResults(root, [
    ...organic,
    ...paa,
    ...sponsored,
    ...productAds,
    ...aiSources,
  ]);
  for (const block of declaredResults.blocks) organic.add(block);

  // AI source cards are NESTABLE in a labeled answer: Google now renders the
  // sources list inside the `data-rl` region itself (observed live, Dec 2026),
  // so they must not disqualify the label the way a result card would. They
  // still bound the climb when they sit OUTSIDE it.
  const labeled = collectLabeledBlocks(
    root,
    [...organic, ...paa, ...sponsored, ...productAds],
    [...aiSources],
  );

  // One declared-language lookup keyed by element: the `lang`-anchored results
  // plus the `data-rl`-labeled answers. toContentNode reads a node's declaration
  // from here regardless of which source found it.
  // Google's translate-link verdict for every organic card that has one. Listed
  // FIRST so a card's own markup declaration — a `lang` attribute, a `data-rl`
  // label — overrides it: those label the content itself, `sl` labels Google's
  // read of the destination page.
  const declaredByEl = new Map<HTMLElement, LanguageCode>([
    ...collectTranslateDeclared(organic),
    ...declaredResults.declaredByBlock,
    ...labeled.declaredByBlock,
  ]);

  // Cards whose declaration came from their OWN markup, which is what narrows
  // the classification sample to the allow-list (see classificationText). A
  // translate-link `sl` is evidence about the destination page, not a label on
  // this card's text, so it must not narrow anything.
  const markupDeclared = new Set<HTMLElement>([
    ...declaredResults.declaredByBlock.keys(),
    ...labeled.declaredByBlock.keys(),
  ]);

  // Drop any element nested inside another selected one — keep the outermost
  // result container, so nested cards (e.g. sitelinks carrying their own
  // data-hveid under a parent result, or an inner `lang` quote under a product
  // card) collapse to one node instead of two.
  // The one exception: an AI source card inside a labeled answer stays a node of
  // its own. Each source is in its own language, whatever the answer's — a
  // Russian citation under a Ukrainian answer must still be hidden, and a
  // Ukrainian one must survive a Russian answer the user reveals.
  const all = [...organic, ...paa, ...sponsored, ...labeled.blocks, ...aiSources];
  const nestedIn = (el: HTMLElement, other: HTMLElement): boolean =>
    other !== el && other.contains(el) && !(aiSources.has(el) && labeled.blocks.has(other));
  const nodes: ContentNode[] = all
    .filter((el) => !all.some((other) => nestedIn(el, other)))
    .map((el) =>
      toContentNode(el, organic, sponsored, labeled, declaredByEl, aiSources, markupDeclared),
    );

  return { extractor: 'google', nodes };
}

export const GOOGLE_EXTRACTOR: PageExtractor = {
  id: 'google',
  matches: isGoogleHost,
  extract: extractGoogle,
};

// Self-register on import so `import './page-content/google'` is all a
// caller needs to activate this extractor.
registerExtractor(GOOGLE_EXTRACTOR);
