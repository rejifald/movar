/**
 * Per-node conceal/reveal primitives for the page-content module.
 *
 * concealNode      — attach a blur curtain (blur mode) or display:none (hide
 *                    mode) to a ContentNode. Idempotent.
 * revealNode       — remove the curtain + BLURRED marker; mark REVEALED so
 *                    future applyContentFilter passes skip this node.
 * revealAllNodes   — sweep every BLURRED node on the page (or in `root`).
 * isConcealed      — true when the node has been blurred or hidden by Movar.
 * isRevealed       — true when the user clicked "Show" on the curtain.
 * applyContentFilter — the main per-model scan-and-conceal loop.
 */
import { isFusedVerdict } from '@movar/lang-detect';
import type { FusedVerdict, LanguageCode, SnippetItem, SnippetVerdict } from '@movar/lang-detect';
import type { ConcealMode } from '@movar/settings';
import type { ContentPresenter } from './content-presenter';
import { isHiddenElement } from '@movar/page-content';
import { isDeclaredLangNode } from '@movar/page-content/types';
import type {
  ContentNode,
  FilteredCard,
  HideMode,
  PageContentModel,
} from '@movar/page-content/types';
import { CONTENT_REASON_PREFIX, hideElement, restoreElement } from './concealment';
import {
  HIDDEN_ATTR,
  CONTENT_CHECKED_ATTR as CHECKED_ATTR,
  CONTENT_BLURRED_ATTR as BLURRED_ATTR,
  REVEALED_ATTR,
} from './movar-markers';
import { countOnce, rememberShown, tagRevealKey, wasShown } from './revealed-keys';

/** Cards concealed as curtain-only, for the sweeps that only have the element:
 *  "hide" must not escalate them. */
const curtainOnlyCards = new WeakSet<HTMLElement>();

// ─── Data attributes (stable contract — must not change) ─────────────────
// Names live in ./movar-markers (imported at the top) so the content-script
// observer's "ignore our own insertions" predicate can't drift from what we
// stamp here. CHECKED/BLURRED are aliased to keep this module's local names.

// ─── Node-state predicates ────────────────────────────────────────────────

/**
 * True when the node has been actively concealed — either blurred (curtain
 * attached) or hard-hidden (display:none). Does NOT include the CHECKED_ATTR
 * stamp, which records the input a card was last judged on (see
 * {@link judgmentKey}) — a "was examined" sentinel, not an "is hidden" one.
 */
export function isConcealed(node: ContentNode): boolean {
  return node.el.hasAttribute(BLURRED_ATTR) || node.el.hasAttribute(HIDDEN_ATTR);
}

/** True when the user has explicitly revealed this node via the curtain. */
export function isRevealed(node: ContentNode): boolean {
  return node.el.hasAttribute(REVEALED_ATTR);
}

/** 32-bit FNV-1a parameters for {@link judgmentKey}. */
const FNV1A_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV1A_PRIME = 0x01_00_01_93;
/** Base 36 keeps the stamp short: digits plus lowercase letters. */
const STAMP_RADIX = 36;

/**
 * The CHECKED stamp's value: a fingerprint of the exact input a card was last
 * judged on — its declared language, its sampled text, and the platform's
 * language hint and translated-from label where the model carries them.
 *
 * A bare "was checked" flag made the FIRST read of a card final. That is wrong
 * for any card whose content changes after Movar first sees it: Google streams
 * its AI Overview into a block that already exists, so the first read caught
 * only Google's own Ukrainian header («Огляд від ШІ»), kept the block, and the
 * Russian answer that streamed in afterwards was never looked at. Keyed on the
 * input instead, a kept card is judged again whenever what it says changes —
 * streaming answers, lazily hydrated snippets, an element reused for new
 * content — and only then: an unchanged card costs one hash per pass, never a
 * classifier call. FNV-1a over the input, plus its length, in base 36.
 */
function judgmentKey(
  item: SnippetItem,
  { langHint = '', translatedFrom = '' }: Partial<ContentNode> = {},
): string {
  const input = `${item.declared ?? ''}\u0000${item.text}\u0000${langHint}\u0000${translatedFrom}`;
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.codePointAt(i) ?? 0;
    hash = Math.imul(hash, FNV1A_PRIME);
  }
  return `${(hash >>> 0).toString(STAMP_RADIX)}.${input.length.toString(STAMP_RADIX)}`;
}

/**
 * True when a judgment on `item` may run for `node` this pass.
 *
 * A user-revealed card is settled for good. A kept card never is — it is judged
 * again whenever its {@link judgmentKey} moves. A concealed card is settled too,
 * with one exception: a card concealed on its declaration ALONE (the label said
 * `ru`, the text had not streamed in yet) is judged once more, the first time it
 * has text of its own. Without that, a block Google mislabels — a Ukrainian
 * answer under a `ru` label — would stay curtained on the label's word, and
 * hiding untargeted content is the failure block-only forbids. Only once: after
 * that the card's stamp is a text judgment, so a concealed card never re-judges
 * what Movar's own concealment did to it (the curtain marks its children
 * `aria-hidden`, hide mode sets `display:none` — either can change the read).
 */
function mayJudge(node: ContentNode, item: SnippetItem, priorStamp: string | null): boolean {
  if (node.el.hasAttribute(REVEALED_ATTR)) return false;
  if (!isConcealed(node)) return true;
  return (
    item.declared !== undefined &&
    item.text !== '' &&
    priorStamp === judgmentKey({ text: '', declared: item.declared }, node)
  );
}

// ─── Conceal-mode resolution ──────────────────────────────────────────────

/** Resolve the user's conceal-mode preference to the concrete DOM treatment.
 *  `ContentNode.hideMode` is older model metadata and no longer acts as a floor:
 *  curtain means a reversible curtain everywhere, hide means `display:none`
 *  everywhere. See docs/content-filtering-modes.md. */
export function concealModeToHideMode(pref: ConcealMode): HideMode {
  return pref === 'hide' ? 'hide' : 'blur';
}

/** Per-pass conceal inputs the node itself can't carry. Injected by the
 *  content-modification facade so this module stays settings-free. */
export interface ConcealOptions {
  /** The user's conceal-mode preference. */
  concealMode: ConcealMode;
  /** Optional presentation surface. Omit it in hide mode so no curtain/tooltip
   *  code is pulled into the structural chunk. */
  presenter?: ContentPresenter;
  /** Persist 'hide' as the standing preference — invoked by a blur curtain's
   *  "Hide all" action. The facade wires this to settings; omitted in contexts
   *  that don't persist (e.g. direct unit tests). */
  onHideAll?: (() => void) | undefined;
}

// ─── Internal hide helpers ────────────────────────────────────────────────

/**
 * Stand a curtain on `el`, or hide it outright under `fallbackReason` when there
 * is no presenter or it declines: blocked content must not stay readable for
 * want of an overlay. Returns whether the curtain is up.
 *
 * The only place a card is curtained, so "Show" and "Hide all" mean the same on
 * a card concealed just now and on one the hide → curtain switch brought back.
 */
function curtainCard(
  el: HTMLElement,
  language: LanguageCode,
  fallbackReason: string,
  { presenter, onHideAll }: Pick<ConcealOptions, 'presenter' | 'onHideAll'>,
): boolean {
  if (presenter?.hasVisiblePresentation === true) {
    el.setAttribute(BLURRED_ATTR, language);
    const handle = presenter.attachContentCurtain({
      target: el,
      language,
      reveal: () => {
        el.removeAttribute(BLURRED_ATTR);
        el.setAttribute(REVEALED_ATTR, 'true');
        rememberShown(el);
      },
      hideAll: curtainOnlyCards.has(el)
        ? undefined
        : () => {
            hideAllConcealed(document, presenter);
            onHideAll?.();
          },
    });
    if (handle !== null) return true;
    el.removeAttribute(BLURRED_ATTR);
  }
  hideElement(el, fallbackReason);
  return false;
}

function cardReason(kind: string, language: LanguageCode): string {
  return `${CONTENT_REASON_PREFIX}${kind}:${language}`;
}

// ─── Empty-container cleanup ──────────────────────────────────────────────
//
// General rule, not site-specific: concealing a node can leave its parent
// container with nothing left to show — a sources list whose every citation
// just got hidden, a shelf whose every item is gone. Left alone that's a
// dangling empty box (or, in curtain mode, nothing at all — see below). This
// module owns the CLEANUP (not @movar/page-content, which stays concealment-
// free) so every conceal path gets it for free, not just Google's — but reuses
// page-content's own hidden-element test (isHiddenElement) rather than a
// second copy, so the two modules' notions of "hidden" can't drift apart.

/** Replaced/media elements that render visually with no child text of their
 *  own — must count as "content" or an emptied text check would wrongly treat
 *  a container that still shows a lone image/icon as empty. */
const VISUAL_LEAF_TAGS = new Set(['img', 'svg', 'video', 'canvas', 'iframe', 'picture', 'embed']);

/** A passive section label — a heading (`<h1>`–`<h6>` or an explicit
 *  `[role=heading]`) — as opposed to a functional control (a button, link, or
 *  toggle). Lets the empty-ancestor climb tell a dangling "Схожі запитання" /
 *  "People also ask" label (hide it once its list is emptied) apart from the AI
 *  Overview "5 сайтів" sources toggle (a `<button>`, which must survive). */
function isHeadingLabel(el: Element): boolean {
  return /^h[1-6]$/.test(el.tagName.toLowerCase()) || el.getAttribute('role') === 'heading';
}

/** True when `el` is something a user could see: not hidden outright, and
 *  either a visible media leaf, content inside an attached shadow root (a
 *  blur-mode curtain is a CHILD of its target, curtain.ts, but renders its
 *  pill inside an `open` shadow root — invisible to plain childNodes
 *  traversal, so a container whose cards are curtained rather than hidden
 *  must not be misread as empty), or a visible descendant.
 *
 *  With `ignoreHeadings`, a bare section heading/label counts as nothing — the
 *  empty-ancestor climb passes this so a heading left dangling over a
 *  fully-hidden list is torn down with it, while a functional control (not a
 *  heading) still counts and keeps its container alive. */
function isVisibleElement(el: Element, ignoreHeadings = false): boolean {
  if (isHiddenElement(el)) return false;
  if (ignoreHeadings && isHeadingLabel(el)) return false;
  if (VISUAL_LEAF_TAGS.has(el.tagName.toLowerCase())) return true;
  return hasVisibleContentInside(el, ignoreHeadings);
}

/** True when something inside `el` would show if `el` itself did. Whether `el`
 *  is on show is a separate question: an outer card's curtain marks its children
 *  `aria-hidden`, and a site keeps closed panels in the page, and neither says
 *  there is nothing in them. */
function hasVisibleContentInside(el: Element, ignoreHeadings = false): boolean {
  if (el.shadowRoot !== null && hasVisibleContent(el.shadowRoot, ignoreHeadings)) return true;
  return [...el.childNodes].some((child) => hasVisibleContent(child, ignoreHeadings));
}

/** True when `node` — element, shadow root, or text — has any visible content
 *  anywhere in its subtree: non-whitespace text, a visible media leaf, or
 *  shadow-root content, recursing through non-hidden descendants only, so a
 *  display:none child (ours or the page's own) contributes nothing — same
 *  as serialize.ts's text walk. `ignoreHeadings` is threaded through to
 *  `isVisibleElement` (see there). */
function hasVisibleContent(node: Node, ignoreHeadings = false): boolean {
  switch (node.nodeType) {
    case Node.TEXT_NODE: {
      return (node.nodeValue ?? '').trim() !== '';
    }
    case Node.ELEMENT_NODE: {
      return isVisibleElement(node as Element, ignoreHeadings);
    }
    case Node.DOCUMENT_FRAGMENT_NODE: {
      return [...node.childNodes].some((child) => hasVisibleContent(child, ignoreHeadings));
    }
    default: {
      return false;
    }
  }
}

/** Reason prefix {@link concealEmptyAncestors} stamps on an ancestor it hard-
 *  hides because concealing its content left it empty — as opposed to a real
 *  content card's own reason (`content-filter:<kind>:<language>`). Consumed by
 *  {@link curtainAllHidden}, which must clear an emptied wrapper back to plain
 *  on a mode switch rather than wrap it in a curtain of its own: there's no
 *  content of its own behind it to curtain (#296). */
const EMPTY_CONTAINER_REASON_PREFIX = `${CONTENT_REASON_PREFIX}container:`;

/**
 * After concealing `el`, climb its ancestor chain and hard-hide any ancestor
 * now left with no visible content of its own. Stops at the first ancestor
 * that still has visible content (nothing further up can be empty either, so
 * there's nothing more to do), or at an ancestor already marked HIDDEN_ATTR
 * (a previous card's climb already resolved everything above it, and
 * concealment only ever removes visibility within one pass — never restores
 * it — so that resolution can't have gone stale). Never climbs to
 * `<body>`/`<html>`: this is page-content cleanup, not page-chrome removal.
 *
 * Marked with the same `content-filter:` HIDDEN_ATTR reason prefix as a
 * regular hide, so revealAllNodes/hideAllConcealed sweep these containers
 * too — "Show everything" must bring an emptied section back along with its
 * cards.
 *
 * A leftover section *heading* (`<h2>Схожі запитання</h2>` / "People also ask")
 * does not count as content that keeps the section alive — otherwise the label
 * would dangle over a now-empty list. A leftover *control* (the AI Overview
 * "5 сайтів" sources toggle, a `<button>` sibling) still does, and survives —
 * see `isVisibleElement`'s `ignoreHeadings`.
 */
function concealEmptyAncestors(el: HTMLElement): void {
  let parent = el.parentElement;
  while (parent !== null && parent !== document.body && parent !== document.documentElement) {
    if (parent.hasAttribute(HIDDEN_ATTR)) return;
    if (hasVisibleContentInside(parent, /* ignoreHeadings */ true)) return;
    hideElement(parent, `${EMPTY_CONTAINER_REASON_PREFIX}empty`);
    parent = parent.parentElement;
  }
}

// ─── Public conceal/reveal API ────────────────────────────────────────────

/**
 * Conceal a ContentNode whose language is blocked. Dispatches on the
 * user's `opts.concealMode`: 'curtain' attaches a reversible curtain, 'hide'
 * sets display:none. A `curtainOnly` node gets the curtain in either mode.
 *
 * The blur curtain is delegated to an injected presenter. In hide mode, or when
 * presenter loading fails, the fallback is a hard hide so blocked content still
 * disappears without loading UI bytes.
 *
 * Returns true when a new concealment was applied, false when already
 * concealed/revealed (idempotent).
 */
export function concealNode(
  node: ContentNode,
  language: LanguageCode,
  opts: ConcealOptions,
): boolean {
  // Guard against double-conceal or concealing a user-revealed card.
  // Deliberately does NOT check CHECKED_ATTR — that stamp records what a card
  // was last judged on, not whether it is hidden; concealNode may be called
  // directly by callers who set their own gate before this point.
  if (isRevealed(node) || isConcealed(node)) return false;
  const reason = cardReason(node.kind, language);
  if (node.revealKey !== undefined) tagRevealKey(node.el, node.revealKey);
  if (node.curtainOnly === true) {
    curtainOnlyCards.add(node.el);
    // No ancestor climb: a collapsed wrapper is what sets such a feed loading.
    curtainCard(node.el, language, reason, opts);
    return true;
  }
  if (concealModeToHideMode(opts.concealMode) === 'hide') hideElement(node.el, reason);
  else curtainCard(node.el, language, reason, opts);
  concealEmptyAncestors(node.el);
  return true;
}

/**
 * Remove the blur curtain from `node` and mark it REVEALED so subsequent
 * filter passes skip it.
 */
export function revealNode(node: ContentNode, presenter?: ContentPresenter): void {
  node.el.removeAttribute(BLURRED_ATTR);
  node.el.setAttribute(REVEALED_ATTR, 'true');
  if (node.revealKey !== undefined) tagRevealKey(node.el, node.revealKey);
  rememberShown(node.el);
  presenter?.detachCurtains(node.el);
}

/** Selector for content cards hard-hidden by the content filter (reason prefix
 *  `content-filter:…`), as opposed to picker links hidden with reason
 *  `not-in-priority`. Keeps the two concealment channels from crossing in the
 *  page-wide sweeps below. */
const HIDDEN_CONTENT_SELECTOR = `[${HIDDEN_ATTR}^="${CONTENT_REASON_PREFIX}"]`;

/**
 * Sweep every concealed content card inside `root` and reveal them all, marking
 * each REVEALED so subsequent filter passes skip it. Covers BOTH concealment
 * shapes symmetrically: blurred cards (curtain detached) and hard-hidden cards
 * (put back as the site had them). Used by the popup's "Show everything on this
 * page".
 *
 * The hard-hide branch is what makes a popup reveal durable: without the
 * REVEALED stamp, the next applyContentFilter pass would re-hide the card the
 * moment the page re-renders (the blur path has always had this; the hide path
 * did not). Picker hides use a different reason and are handled separately.
 */
export function revealAllNodes(root: ParentNode = document, presenter?: ContentPresenter): void {
  for (const card of root.querySelectorAll<HTMLElement>(`[${BLURRED_ATTR}]`)) {
    card.removeAttribute(BLURRED_ATTR);
    card.setAttribute(REVEALED_ATTR, 'true');
    rememberShown(card);
    presenter?.detachCurtains(card);
  }
  for (const card of root.querySelectorAll<HTMLElement>(HIDDEN_CONTENT_SELECTOR)) {
    restoreElement(card);
    card.setAttribute(REVEALED_ATTR, 'true');
    rememberShown(card);
  }
}

/** Stands in for the card's kind in the reason of a card a mode switch hid,
 *  where only the element is at hand. */
const ESCALATED_KIND = 'escalated';

/**
 * Escalate every blurred content card inside `root` to a hard hide: detach the
 * curtain, drop the BLURRED marker, and set display:none. Used by the curtain's
 * "Hide all" action and by the content-modification facade to enforce 'hide'
 * mode on cards that were curtained before the user escalated. Idempotent —
 * already-hidden cards have no BLURRED marker, so they're left untouched.
 *
 * Does NOT mark cards REVEALED: a hidden card is still concealed, just more
 * firmly. A later "Show everything" reveals them via {@link revealAllNodes}.
 */
export function hideAllConcealed(root: ParentNode = document, presenter?: ContentPresenter): void {
  for (const card of root.querySelectorAll<HTMLElement>(`[${BLURRED_ATTR}]`)) {
    if (curtainOnlyCards.has(card)) continue;
    const language = card.getAttribute(BLURRED_ATTR) ?? '';
    presenter?.detachCurtains(card);
    card.removeAttribute(BLURRED_ATTR);
    hideElement(card, cardReason(ESCALATED_KIND, language));
  }
}

/** Per-element body of {@link curtainAllHidden}'s sweep. `card` may be a genuine
 *  content card, OR an emptied ancestor wrapper {@link concealEmptyAncestors}
 *  hid alongside it (reason prefix {@link EMPTY_CONTAINER_REASON_PREFIX}) — the
 *  latter has no content of its own to curtain, so it's cleared back to plain
 *  and left uncurtained; its real cards get their own curtain from this same
 *  sweep (#296). Returns false when the presenter declined and the card is
 *  hidden again. Assumes `presenter.hasVisiblePresentation`, checked once by the
 *  caller. */
function curtainOrClearHiddenAncestor(
  card: HTMLElement,
  presenter: ContentPresenter,
  onHideAll: (() => void) | undefined,
): boolean {
  const reason = card.getAttribute(HIDDEN_ATTR) ?? '';
  restoreElement(card);
  if (reason.startsWith(EMPTY_CONTAINER_REASON_PREFIX)) return true;

  const language: LanguageCode = reason.slice(reason.lastIndexOf(':') + 1);
  return curtainCard(card, language, cardReason(ESCALATED_KIND, language), {
    presenter,
    onHideAll,
  });
}

/**
 * De-escalate every hard-hidden content card inside `root` back into a curtain:
 * put it back as the site had it, attach a curtain, and mark BLURRED. Mirror
 * of {@link hideAllConcealed} for the opposite mode switch — used by the
 * content-modification facade to enforce 'curtain' mode on cards hidden before
 * the user de-escalated. Idempotent — already-curtained cards have no
 * HIDDEN_ATTR content-filter reason, so they're left untouched.
 *
 * Picker hides (`not-in-priority`) are a different concealment channel and
 * never match {@link HIDDEN_CONTENT_SELECTOR}, so they are untouched here.
 *
 * {@link HIDDEN_CONTENT_SELECTOR}'s `^="content-filter"` prefix also matches an
 * emptied ancestor wrapper {@link concealEmptyAncestors} hid alongside its last
 * card (reason `content-filter:container:empty`) — that's cleanup bookkeeping,
 * not a content card, so {@link curtainOrClearHiddenAncestor} clears it back to
 * plain rather than wrapping it in a spurious curtain of its own (#296).
 *
 * No ContentNode is available for a card found this way (only a raw element
 * survives in the DOM), so this goes through {@link curtainCard} rather than
 * {@link concealNode}. When presentation isn't available (no presenter, or
 * attach fails), the card stays hidden — still a valid concealed state, just
 * not the requested one.
 *
 * `onHideAll` is what each curtain's "Hide all" calls to store the choice;
 * without it the next pass would curtain the page again.
 */
export function curtainAllHidden(
  root: ParentNode = document,
  presenter?: ContentPresenter,
  onHideAll?: () => void,
): void {
  if (presenter?.hasVisiblePresentation !== true) return;
  const stillHidden: HTMLElement[] = [];
  for (const card of root.querySelectorAll<HTMLElement>(HIDDEN_CONTENT_SELECTOR)) {
    if (!curtainOrClearHiddenAncestor(card, presenter, onHideAll)) stillHidden.push(card);
  }
  // Their wrappers were cleared above and may be empty again. Only once the sweep
  // is over: until then a neighbour still waiting for its curtain reads as hidden.
  for (const card of stillHidden) concealEmptyAncestors(card);
}

/**
 * Strip every bookkeeping mark Movar added — BLURRED and CHECKED on cards,
 * plus their curtains — without marking any card REVEALED. Used when the
 * user turns content modification OFF in the popup.
 *
 * Deliberately leaves REVEALED_ATTR alone — that flag records per-card
 * "Show" clicks the user made on the curtain itself, and those choices
 * should survive a toggle off/on cycle.
 *
 * Equivalent to the old `clearAllContentMarks`.
 */
export function clearAllMarks(root: ParentNode = document, presenter?: ContentPresenter): void {
  for (const card of root.querySelectorAll<HTMLElement>(`[${BLURRED_ATTR}]`)) {
    card.removeAttribute(BLURRED_ATTR);
    presenter?.detachCurtains(card);
  }
  for (const card of root.querySelectorAll<HTMLElement>(`[${CHECKED_ATTR}]`)) {
    card.removeAttribute(CHECKED_ATTR);
  }
}

// ─── Main filter loop ─────────────────────────────────────────────────────

/** Batched snippet classifier. Receives every scanned card (its text, plus a
 *  declared language when the model labels the node) and the candidate codes,
 *  and returns one verdict (or null) per item, in order — a rung-margin
 *  {@link SnippetVerdict} for text-only cards, a {@link FusedVerdict} for
 *  declared ones. The whole classifier — the language profiles AND franc — runs
 *  behind this, off the content thread: the extension wires it to the background
 *  worker (`classifySnippets`); tests inject a direct in-process classifier. */
export type SnippetClassifier = (
  items: readonly SnippetItem[],
  candidateCodes: readonly LanguageCode[],
) => Promise<readonly (SnippetVerdict | FusedVerdict | null)[]>;

/** Inputs for {@link applyContentFilter}. */
export interface ContentFilterOptions {
  /** Languages to tell apart — the user's enabled languages ∪ the imposed
   *  overlay (today: priority ∪ blocked), as codes. Empty disables the filter. */
  candidateCodes: readonly LanguageCode[];
  /** Languages the user keeps. A card is concealed only when its detected
   *  language is confidently NOT one of these (the allowlist predicate). */
  enabled: ReadonlySet<LanguageCode>;
  /** Classifier for the scanned card texts — runs off the content thread (the
   *  language profiles + franc live in the worker, not the content bundle). */
  classify: SnippetClassifier;
  /** User's conceal-mode preference. */
  concealMode: ConcealMode;
  /** Presenter for curtain mode. Omit in hide mode. */
  presenter?: ContentPresenter;
  /** Persist 'hide' as the standing preference — threaded to each blur curtain's
   *  "Hide all" action. */
  onHideAll?: (() => void) | undefined;
  /** Staleness predicate, checked once immediately after the async classify
   *  round-trip and before the conceal loop. When it returns true the tick has
   *  been superseded (settings toggled off, "Show everything", pause) — bail
   *  with no concealment so we don't re-hide cards the user just revealed. The
   *  worker round-trip itself isn't cancellable, so this gates only the
   *  post-await DOM writes — which is the only window that could re-conceal. */
  isStale?: (() => boolean) | undefined;
}

/** Minimum lead a verdict must clear before a *hide* — a keep needs none. The
 *  bar tightens for less-trusted rungs (the block-only asymmetry; see the ADR
 *  docs/per-snippet-language-detection.md). */
/** Rung 3 (franc) minimum score-gap needed to commit a hide. Calibrated
 *  against distinctive-free residual titles: genuinely-Russian ones franc-rank
 *  ru at ~0.24–0.45, while Ukrainian almost always trips rung 1/2a. Not enough
 *  by itself: see {@link FRANC_MIN_HIDE_PIECES}. */
const FRANC_MIN_HIDE_MARGIN = 0.22;

/** Rung identifier for the franc (character-trigram) classifier. */
const FRANC_RUNG = 3;

/** Curated pieces (rung 2c's net lead) a franc verdict needs behind it to commit
 *  a hide. franc alone put a Ukrainian title over its bar, so it only confirms
 *  what a Russian word or word ending already says: docs/markerless-russian-titles.md,
 *  decision 5. */
const FRANC_MIN_HIDE_PIECES = 1;

function minHideMargin(rung: SnippetVerdict['rung']): number {
  switch (rung) {
    case 1:
    case '2a': {
      return 1;
    }
    case '2c':
    case '2b': {
      return 2;
    }
    case FRANC_RUNG: {
      return FRANC_MIN_HIDE_MARGIN;
    }
    // null verdict → never hide
    case null: {
      return Number.POSITIVE_INFINITY;
    }
  }
}

/** Whether a text verdict is strong enough to hide on: its rung's lead, and for
 *  franc a curated piece as well. */
function clearsHideBar({ rung, margin, pieces = 0 }: SnippetVerdict): boolean {
  if (rung === FRANC_RUNG && pieces < FRANC_MIN_HIDE_PIECES) return false;
  return margin >= minHideMargin(rung);
}

/** Whether a text verdict rests on at least one curated piece of evidence: any
 *  letter or word rung, or franc with a Russian word ending behind it. */
function hasCuratedEvidence({ rung, pieces = 0 }: SnippetVerdict): boolean {
  if (rung === null) return false;
  return rung !== FRANC_RUNG || pieces >= FRANC_MIN_HIDE_PIECES;
}

/**
 * The language a node is concealed in on its text path, or null to keep it.
 *
 * A translation label comes first: a node the platform translated from a blocked
 * language counts as that language. Otherwise the text verdict decides, on the
 * rung's own hide bar. The platform's hint only stands in for the missing margin
 * of a verdict in that same language that has curated evidence behind it; it
 * never turns an 'unknown' or contrary verdict into a hide, nor rescues one.
 *
 * Exported for the corpus harness, for the reason {@link concealsLanguage} is.
 */
export function blockedTextLanguage(
  { langHint, translatedFrom }: Pick<ContentNode, 'langHint' | 'translatedFrom'>,
  verdict: SnippetVerdict | null,
  enabled: ReadonlySet<LanguageCode>,
  candidates: ReadonlySet<LanguageCode>,
): LanguageCode | null {
  if (translatedFrom !== undefined && concealsLanguage(translatedFrom, enabled, candidates)) {
    return translatedFrom;
  }
  if (verdict === null || !concealsLanguage(verdict.language, enabled, candidates)) return null;
  const hinted = verdict.language === langHint && hasCuratedEvidence(verdict);
  return clearsHideBar(verdict) || hinted ? verdict.language : null;
}

/** One card queued for the classifier: the node to conceal, the wire item (its
 *  text, plus a declared language when the model labels the node), and the
 *  CHECKED stamp it carried before this pass (null when never judged), so a
 *  superseded tick can put it back. */
interface ScannableCard {
  node: ContentNode;
  item: SnippetItem;
  priorStamp: string | null;
}

/** Collect the cards to classify this pass. A node the model declares carries
 *  its declaration and is scannable even with empty text; an undeclared node
 *  with no text yet is lazy-loading — skipped (unmarked) for the next mutation
 *  pass. A node already settled ({@link isSettled}) is skipped. A card is
 *  collected only when it has never been judged on exactly this input
 *  ({@link judgmentKey}), so a declaration-only card (empty text) re-fuses once
 *  its text streams, and a kept card whose text later changes is judged again.
 *  The stamp is provisional until the tick actually commits a verdict —
 *  if the tick is superseded before then, {@link applyContentFilter}'s isStale
 *  bail restores the prior stamp via {@link uncheckSupersededCards} (#289). */
function collectScannableCards(nodes: readonly ContentNode[]): ScannableCard[] {
  const cards: ScannableCard[] = [];
  for (const node of nodes) {
    if (isSettled(node)) continue;
    const item = wireItem(node);
    if (item === null) continue;
    const key = judgmentKey(item, node);
    const priorStamp = node.el.getAttribute(CHECKED_ATTR);
    if (priorStamp === key || !mayJudge(node, item, priorStamp)) continue;
    node.el.setAttribute(CHECKED_ATTR, key);
    cards.push({ node, item, priorStamp });
  }
  return cards;
}

/** The node as the classifier takes it, or null while it has nothing to judge:
 *  no text, no declared language, no translation label. */
function wireItem(node: ContentNode): SnippetItem | null {
  if (isDeclaredLangNode(node)) return { text: node.text, declared: node.declaredLang };
  return node.text || node.translatedFrom !== undefined ? { text: node.text } : null;
}

/** True when the user's "Show" or an outer card already decides this node. A
 *  rebuilt element whose `revealKey` was shown gets its revealed mark back. */
function isSettled(node: ContentNode): boolean {
  if (node.revealKey !== undefined && wasShown(node.revealKey)) {
    node.el.setAttribute(REVEALED_ATTR, 'true');
    return true;
  }
  return isSettledByOuterCard(node);
}

/** True when the card containing this one is concealed or shown by the user:
 *  either way this one gets no curtain of its own. */
function isSettledByOuterCard({ within }: ContentNode): boolean {
  if (within === undefined) return false;
  return [BLURRED_ATTR, HIDDEN_ATTR, REVEALED_ATTR].some((attr) => within.hasAttribute(attr));
}

/** Undo the CHECKED stamps {@link collectScannableCards} set for this pass,
 *  restoring whatever each card carried before it. Called only when the tick
 *  turns out to be superseded (the isStale bail in {@link applyContentFilter}) —
 *  the classify round-trip never produced a committed verdict for this input,
 *  so the next pass must not treat it as already judged.
 *
 *  Not every supersede path tears down (and thus runs {@link clearAllMarks}) —
 *  a settings reaction with `{teardown:false}` (e.g. a conceal-mode flip) and a
 *  query-only SPA route change both only bump the apply generation — so this
 *  is the only place these particular cards get uncommitted (#289). */
function uncheckSupersededCards(cards: readonly ScannableCard[]): void {
  for (const { node, priorStamp } of cards) {
    if (priorStamp === null) node.el.removeAttribute(CHECKED_ATTR);
    else node.el.setAttribute(CHECKED_ATTR, priorStamp);
  }
}

/**
 * Movar's conceal predicate, in one place: a language is concealed iff the
 * verdict is real, the language is one of the CANDIDATES the classifier was
 * asked to decide between, and it is not one the user keeps.
 *
 * Block-only lives in the middle clause. The text classifier gets it for free —
 * `classifyBySnippet` is closed-set, so it can only ever answer with a
 * candidate or 'unknown' — but the declared fusion does not: langtell returns
 * an out-of-roster `nodeLangAttributes` declaration VERBATIM (measured: a
 * roster of {uk, ru} fed `declared: 'en'` returns `en` at 0.752). Without the
 * candidate test, "not enabled" silently means "not preferred" rather than
 * "blocked", and Movar hides languages nobody blocked. That is the failure
 * `picker-filter`'s block-only mode already refuses to make ("languages outside
 * `keep` but not in `blocked` are tolerated") and the one
 * docs/per-snippet-language-detection.md rules out: letting a card through is
 * the acceptable failure, hiding an untargeted one is not.
 *
 * EXPORTED ON PURPOSE, and shared rather than mirrored. The corpus harness
 * (corpus-content.test.ts) has to score a fixture the way the product does, and
 * a second copy of this rule living in a test is precisely how a suite ends up
 * certifying a predicate the product no longer uses — which is how the
 * out-of-roster over-hide reached users past a green corpus. The
 * mirror-and-pin pattern (dnr.ts against strategy.ts) earns its duplication by
 * buying content-bundle bytes back; a test file has no such budget, so this is
 * shared outright and cannot drift.
 *
 * The rung-margin gate is deliberately NOT folded in: it applies only to the
 * text path, whose confidence is a per-rung lead, while a fused verdict carries
 * an incomparable 0..1 score. Callers apply it where it means something.
 */
export function concealsLanguage(
  language: LanguageCode,
  enabled: ReadonlySet<LanguageCode>,
  candidates: ReadonlySet<LanguageCode>,
): boolean {
  if (language === 'unknown') return false;
  return candidates.has(language) && !enabled.has(language);
}

/** Decide a declared card on its fused verdict — langtell already combined the
 *  page's declaration with the card's own text (the declaration decides on
 *  weak/absent text; a confident text read overrides a mislabel) and applied
 *  its own winning-score threshold, so a non-unknown verdict is a real one.
 *  Conceal iff {@link concealsLanguage}; otherwise keep. */
function decideFused(
  node: ContentNode,
  verdict: FusedVerdict,
  enabled: ReadonlySet<LanguageCode>,
  candidates: ReadonlySet<LanguageCode>,
  hits: FilteredCard[],
  opts: ConcealOptions,
): void {
  const blocked = concealsLanguage(verdict.language, enabled, candidates);
  settleCard(node, blocked ? verdict.language : null, hits, opts);
}

/** Apply one committed verdict: conceal `node` in `language` and record the hit,
 *  or — on a keep (`null`) — lift the concealment a declaration-only judgment
 *  put on it ({@link mayJudge} is the only way a concealed card reaches here). */
function settleCard(
  node: ContentNode,
  language: LanguageCode | null,
  hits: FilteredCard[],
  opts: ConcealOptions,
): void {
  if (language === null) {
    if (isConcealed(node)) unconcealNode(node.el, opts.presenter);
    return;
  }
  if (!concealNode(node, language, opts)) return;
  if (node.revealKey === undefined || countOnce(node.revealKey)) {
    hits.push({ el: node.el, fromLang: language, kind: node.kind });
  }
}

/**
 * Lift Movar's concealment from `el` because a later judgment kept it — the
 * opposite of {@link concealNode}, and unlike {@link revealNode} NOT a user
 * choice: no REVEALED stamp, so the card stays under the filter and is judged
 * again if what it says changes. Clears either concealment shape (curtain, or a
 * hard hide of a content card), then the ancestors
 * {@link concealEmptyAncestors} hid because this card had left them empty —
 * the card is visible content inside them again.
 */
function unconcealNode(el: HTMLElement, presenter?: ContentPresenter): void {
  if (el.hasAttribute(BLURRED_ATTR)) {
    el.removeAttribute(BLURRED_ATTR);
    presenter?.detachCurtainOf(el);
  }
  if ((el.getAttribute(HIDDEN_ATTR) ?? '').startsWith(CONTENT_REASON_PREFIX)) restoreElement(el);
  for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
    if (!(parent.getAttribute(HIDDEN_ATTR) ?? '').startsWith(EMPTY_CONTAINER_REASON_PREFIX)) break;
    restoreElement(parent);
  }
}

/**
 * Scan every node in `model` and conceal any whose detected language is
 * confidently not in `enabled` (classified against `candidateCodes`). Idempotent
 * — nodes already concealed or user-revealed are skipped.
 *
 * A node the model labels with a declared language (e.g. Google's `data-rl`)
 * rides the SAME batch, carrying its declaration alongside its text. The worker
 * fuses the two: the declaration decides when the text is weak or absent (a
 * block whose answer hasn't streamed in yet), and a confident text read
 * overrides a mislabel — so a page that mislabels Ukrainian content as Russian
 * can't force a conceal, and one that mislabels Russian as Ukrainian doesn't
 * escape one. A declared card is scannable even with empty text; an undeclared
 * card with no text yet is left for the next mutation pass.
 *
 * Classification (rungs 1–3 — the language profiles and franc) runs off the
 * content thread via `classify`: collect every scanned card, classify the batch
 * in ONE round-trip, then conceal the confident, non-enabled hits. The conceal
 * decision — the block-only rung-margin gate for text cards, the fused gate for
 * declared ones — stays here. The blur curtains' color scheme is read from the
 * page-mode context. Returns the nodes newly concealed on this call, so the
 * caller can log one correction event per card. A node with a `revealKey` is
 * returned once per document, however often its element is rebuilt.
 */
export async function applyContentFilter(
  model: PageContentModel,
  {
    candidateCodes,
    enabled,
    classify,
    concealMode,
    presenter,
    onHideAll,
    isStale,
  }: ContentFilterOptions,
): Promise<FilteredCard[]> {
  if (candidateCodes.length === 0) return [];
  // The roster the classifier was asked to decide between. Only a language IN
  // it can be concealed — see {@link decideFused}.
  const candidates = new Set<LanguageCode>(candidateCodes);
  const concealOpts: ConcealOptions = { concealMode };
  if (presenter) concealOpts.presenter = presenter;
  if (onHideAll) concealOpts.onHideAll = onHideAll;

  const hits: FilteredCard[] = [];

  // Collect every scannable card into the batch — each carries its text and,
  // when the model declares the node's language, that declaration.
  const cards = collectScannableCards(model.nodes);
  if (cards.length === 0) return hits;

  // One batched classification round-trip, then conceal the confident hits.
  const verdicts = await classify(
    cards.map((c) => c.item),
    candidateCodes,
  );
  // The classify await is the deepest async window in the apply tick. If the
  // user toggled the feature off, clicked "Show everything", or paused while it
  // was in flight, the page has already been revealed/torn down — concealing now
  // would re-hide cards with no further mutation to undo it. Bail before any DOM
  // write. Some supersede paths never teardown at all — a settings reaction with
  // {teardown:false} (e.g. a conceal-mode flip) or a query-only SPA route change
  // both just bump the apply generation — so teardown's clearAllMarks can't be
  // relied on to sweep the CHECKED stamps collectScannableCards set above. This
  // tick never committed a verdict for these cards, so restore the stamps they
  // had: otherwise the next pass would read this input as already judged and
  // never re-evaluate them for blocking (#289).
  if (isStale?.() === true) {
    uncheckSupersededCards(cards);
    return hits;
  }
  cards.forEach((card, i) => {
    // An outer card concealed earlier in this very loop covers its quote. Take
    // the stamp back: the quote was never judged.
    if (isSettledByOuterCard(card.node)) {
      uncheckSupersededCards([card]);
      return;
    }
    const verdict = verdicts[i] ?? null;
    if (verdict !== null && isFusedVerdict(verdict)) {
      decideFused(card.node, verdict, enabled, candidates, hits, concealOpts);
      return;
    }
    // No verdict (the worker did not answer) is no keep: leave the card as it
    // is, unless its translation label alone decides it.
    const language = blockedTextLanguage(card.node, verdict, enabled, candidates);
    if (verdict !== null || language !== null) {
      settleCard(card.node, language, hits, concealOpts);
    }
  });
  return hits;
}
