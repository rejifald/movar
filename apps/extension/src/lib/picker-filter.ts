import type { LanguageCode } from '@movar/lang-detect';
import type { ContentPresenter, PresenterHandle } from './content-presenter';
import {
  hideElement,
  isMarkedOption,
  markOption,
  restoreElement,
  restorePicker,
  trimText,
  trimTextNode,
  zeroBorder,
} from './concealment';
import type { BorderSide } from './concealment';
import { CURTAIN_HOST_ATTR, HIDDEN_ATTR } from './movar-markers';
import { LABEL_SEPARATORS, SEPARATOR_CHARACTER, RESTORED_ATTR } from '@movar/lang-pickers/types';
import type { ClassifiedLink, Picker, PickerLayout } from '@movar/lang-pickers/types';

/** Pattern for class tokens that mark an element as a visual separator
 *  ("divider", "lang-sep", "separator-line", "bullet-icon", etc.). Tokenised
 *  match — requires a delimiter on each side so we don't false-positive on
 *  unrelated words that happen to contain "sep". */
const DIVIDER_CLASS_PATTERN = /(^|[-_\s])(divider|separator|sep|bullet|pipe)([-_\s]|$)/i;

const PICKER_ENTRY_CURTAIN_KIND = 'picker-entry';

/**
 * One mark Movar has put on the page, and what it currently says.
 *
 * Two registries share this shape — survivor tooltips (keyed by the anchor)
 * and in-row chips (by the hidden entry) — so one detach and one currency
 * check serve both. They were five maps and three near-identical helpers,
 * whose paired key/handle writes could drift and leave a permanently-stale
 * guard. The third was the control badge; a native `<select>` now carries its
 * mark on the option itself (concealOption), so it has no host to track.
 *
 * WeakMap throughout: an anchor the site re-renders away takes its mark with it.
 */
interface Mark {
  handle: PresenterHandle;
  /** What this mark SAYS — see {@link surfaceKey}. */
  key: string;
}
type MarkRegistry = WeakMap<HTMLElement, Mark>;

const survivorTooltips: MarkRegistry = new WeakMap();
const entryChips: MarkRegistry = new WeakMap();

/** Detach `el`'s mark from `registry`, if any — removing its host and its entry
 *  in the overlay's own registry. Idempotent. */
function detachMark(registry: MarkRegistry, el: HTMLElement): void {
  const mark = registry.get(el);
  if (!mark) return;
  mark.handle.detach();
  registry.delete(el);
}

/**
 * True when `el` already carries a mark saying exactly `key` AND that mark is
 * still ON THE PAGE.
 *
 * The connected check is what keeps idempotence from becoming erasure. The
 * page-wide sweeps (`detachAllCurtains` / `detachAllTooltips`) resolve handles
 * off the DOM and cannot reach these module-level maps, so after a pause, a
 * settings toggle or "Show everything" a registry still holds a mark whose host
 * is long gone. Keyed on presence alone, the next pass concluded "already
 * marked" and attached nothing — re-hiding the entry with no explanation and no
 * way back, which is the exact silent concealment this file exists to prevent.
 */
function markIsCurrent(registry: MarkRegistry, el: HTMLElement, key: string): boolean {
  const mark = registry.get(el);
  return mark?.key === key && mark.handle.host.isConnected;
}

/** Stable identity for a mark's copy: the hidden languages it names, plus the
 *  presenter's copy revision — the locale, which changes the WORDS without
 *  changing the languages, and which a locale-only settings change applies with
 *  no teardown behind it. */
function surfaceKey(
  hiddenLanguages: readonly LanguageCode[],
  presenter: ContentPresenter | undefined,
): string {
  return `${hiddenLanguages.join(',')}|${presenter?.copyRevision() ?? ''}`;
}

/** Text that is entirely separator characters and whitespace, and contains
 *  at least one non-whitespace separator. Pure-whitespace nodes are layout,
 *  not dividers. Separator set is the same one classifyLanguageElement uses
 *  for "UA | RU"-style bare-text splitting. */
function isPureSeparatorText(text: string): boolean {
  if (!text) return false;
  return /^[\s|/·•›→,;–—]+$/.test(text) && LABEL_SEPARATORS.test(text);
}

function hasDividerClass(el: HTMLElement): boolean {
  return typeof el.className === 'string' && DIVIDER_CLASS_PATTERN.test(el.className);
}

function isDividerCandidate(el: HTMLElement): boolean {
  if (hasDividerClass(el)) return true;
  return isPureSeparatorText(el.textContent.trim());
}

/** True when this picker-container direct child wraps (or is) a classified
 *  language link. Used by hideUselessDividers to identify the link-bearing
 *  slots; everything between them is fair game for divider detection. */
function childWrapsLanguageLink(child: HTMLElement, links: ClassifiedLink[]): boolean {
  return links.some((l) => l.el === child || child.contains(l.el));
}

/** True when every classified language link inside this child is hidden.
 *  Common case is one link per child; for the (rare) wrapper-of-many case
 *  we require ALL contained links to be hidden before treating the wrapper
 *  itself as a hidden link slot. */
function childIsHidden(child: HTMLElement, links: ClassifiedLink[]): boolean {
  const contained = links.filter((l) => l.el === child || child.contains(l.el));
  if (contained.length === 0) return false;
  return contained.every((l) => l.el.hasAttribute(HIDDEN_ATTR));
}

/**
 * Hide divider elements (visual separators between picker items —
 * `<span class="divider">|</span>`, `<i>·</i>`, etc.) whose immediately
 * adjacent classified-link siblings have been hidden by filterPickerLinks.
 *
 * A divider is "useful" only when both nearest link-bearing siblings are
 * still visible: a `|` between two visible links is structure, a `|` after
 * a hidden link is a stranded character. We walk the picker container's
 * direct children only — going deeper risks classifying a `/` inside a
 * button label as a divider.
 */
// Branchy by construction: two-pointer search for nearest link siblings
// on either side, plus the "hidden iff at least one side gone" decision.
// Each branch is a distinct case rather than nested logic, which is why
// the cyclomatic count is high relative to function length.
/* eslint-disable sonarjs/cognitive-complexity -- branchy two-pointer divider scan; each branch a distinct case, flattening obscures intent */
// fallow-ignore-next-line complexity
function hideUselessDividers(picker: Picker): void {
  const children = [...picker.container.children] as HTMLElement[];
  type Kind = 'link' | 'divider' | 'other';
  const kinds: Kind[] = children.map((child) => {
    if (childWrapsLanguageLink(child, picker.links)) return 'link';
    if (isDividerCandidate(child)) return 'divider';
    return 'other';
  });

  for (let i = 0; i < children.length; i++) {
    if (kinds[i] !== 'divider') continue;
    const divider = children[i];
    if (!divider) continue;
    let leftLink: HTMLElement | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (kinds[j] === 'link') {
        leftLink = children[j] ?? null;
        break;
      }
    }
    let rightLink: HTMLElement | null = null;
    for (let j = i + 1; j < children.length; j++) {
      if (kinds[j] === 'link') {
        rightLink = children[j] ?? null;
        break;
      }
    }
    const leftHidden = !leftLink || childIsHidden(leftLink, picker.links);
    const rightHidden = !rightLink || childIsHidden(rightLink, picker.links);
    if (leftHidden || rightHidden) {
      hideElement(divider, 'useless-delimiter');
    }
  }
}
/* eslint-enable sonarjs/cognitive-complexity -- re-enable after hideUselessDividers */

// The run at each end is walked one character at a time: a `…+$` pattern
// restarts at every position of a long run that something else follows.

/** How many separator characters `text` starts with. */
function leadingRunLength(text: string): number {
  let length = 0;
  while (length < text.length && SEPARATOR_CHARACTER.test(text.charAt(length))) length += 1;
  return length;
}

/** Where the separator run that ends `text` begins, at or after `from`. */
function trailingRunStart(text: string, from: number): number {
  let start = text.length;
  while (start > from && SEPARATOR_CHARACTER.test(text.charAt(start - 1))) start -= 1;
  return start;
}

/** Compute a trimmed separator text given the hidden state of each side.
 *  Returns `null` when no trim is needed (i.e. result equals input). */
function trimSeparatorText(text: string, prevHidden: boolean, nextHidden: boolean): string | null {
  if (!prevHidden && !nextHidden) return null;
  const start = prevHidden ? leadingRunLength(text) : 0;
  const end = nextHidden ? trailingRunStart(text, start) : text.length;
  return end - start === text.length ? null : text.slice(start, end);
}

/**
 * Trim orphan separator runs (`UA  |  `) from the text of surviving leaf
 * links whose adjacent picker-container-level sibling is hidden. Covers
 * the 001.com.ua-style picker where the active language and its visual
 * `|` separator share a single text node, so they can't be hidden by
 * element-level passes (hideElement / hideUselessDividers).
 *
 * Only touches leaves (no element children) — anything with structure
 * would need DOM surgery, which the snapshot-and-restore contract doesn't
 * cover cleanly. Only touches links whose `link.el` is a direct child of
 * the picker container — nested cases (`<li><span>UA | </span></li>`)
 * would need to walk up to find the wrapper sibling, which is deferred.
 *
 * `trimText` records what the site wrote. A site re-render that replaces our
 * trimmed text is trimmed, and recorded, again on the next pass.
 */
// Six guard clauses + two trim branches = high cyclomatic count, but the
// guards are independent preconditions (each rules out a different class
// of input) rather than nested logic.
// fallow-ignore-next-line complexity
function trimOrphanSeparators(picker: Picker): void {
  for (const link of picker.links) {
    if (link.el.hasAttribute(HIDDEN_ATTR)) continue;
    if (link.el.children.length > 0) continue;
    if (link.el.parentElement !== picker.container) continue;
    const text = link.el.textContent;
    if (!LABEL_SEPARATORS.test(text)) continue;

    const prev = link.el.previousElementSibling;
    const next = link.el.nextElementSibling;
    const prevHidden = prev instanceof HTMLElement && prev.hasAttribute(HIDDEN_ATTR);
    const nextHidden = next instanceof HTMLElement && next.hasAttribute(HIDDEN_ATTR);
    const trimmed = trimSeparatorText(text, prevHidden, nextHidden);
    if (trimmed === null) continue;

    trimText(link.el, trimmed);
  }
}

/** Find the nearest element sibling of a node, walking past intervening
 *  text/comment nodes. Returns null if no such sibling exists. */
function adjacentElement(
  node: Node,
  direction: 'previousSibling' | 'nextSibling',
): HTMLElement | null {
  let cursor: Node | null = node[direction];
  while (cursor) {
    if (cursor.nodeType === Node.ELEMENT_NODE) return cursor as HTMLElement;
    cursor = cursor[direction];
  }
  return null;
}

/**
 * Trim orphan separators that live in TEXT NODES at the picker-container
 * level (siblings of the classified links, not children of them). This is
 * the spizhenko.clinic / many-WordPress-themes pattern:
 *
 *   <div>UA | <a>RU</a> | <a>EN</a></div>
 *
 * The active locale ("UA") and its trailing `|` share one text node; the
 * `|` between RU and EN is its own text node. When RU gets hidden by
 * filterPickerLinks, both the trailing `|` after UA and the standalone `|`
 * between RU and EN become stranded — element-level hide passes can't
 * touch them (text nodes have no style, no attributes).
 *
 * `trimTextNode` stands a marker `<span>` in for each affected text node. It
 * carries `data-movar-kind="text-divider"` so classifyContainerChildren
 * recognises it as structural and never classifies it as a language entry.
 *
 * Sibling to `trimOrphanSeparators` (which handles the leaf-link case
 * where the separator sits INSIDE a classified link's textContent) and
 * `hideUselessDividers` (which handles separator ELEMENTS).
 */
// Iterates childNodes, classifies each text node's two-sided "gone" state,
// then computes the trim — three independent decisions wrapped in one loop.
// fallow-ignore-next-line complexity
function trimContainerTextSeparators(picker: Picker): void {
  const container = picker.container;
  // Snapshot first; we mutate the DOM during iteration.
  const nodes = [...container.childNodes];
  for (const node of nodes) {
    if (!(node instanceof Text)) continue;
    const text = node.data;
    if (!text.trim()) continue;
    if (!LABEL_SEPARATORS.test(text)) continue;

    const prevEl = adjacentElement(node, 'previousSibling');
    const nextEl = adjacentElement(node, 'nextSibling');
    // Edge of container counts as "not gone" — there was never a sibling
    // there to be hidden, so the separator at that edge isn't orphan. The
    // text might still get trimmed on the OTHER side if that side is gone.
    const prevHidden = prevEl?.hasAttribute(HIDDEN_ATTR) ?? false;
    const nextHidden = nextEl?.hasAttribute(HIDDEN_ATTR) ?? false;
    const trimmed = trimSeparatorText(text, prevHidden, nextHidden);
    if (trimmed === null) continue;

    trimTextNode(node, trimmed);
  }
}

/**
 * The separator sides a surviving entry can carry, paired with the sibling
 * direction each one faces. `left` is drawn against whatever precedes the
 * entry, `right` against whatever follows it.
 */
const BORDER_SIDES = [
  { side: 'left', towards: 'previousElementSibling' },
  { side: 'right', towards: 'nextElementSibling' },
] as const;

/** True when that side's border currently resolves to a visible (non-zero)
 *  width. Read from computed style, not inline: the rule almost always comes
 *  from the site's stylesheet, which is the whole reason no node-level pass can
 *  see it. */
function hasVisibleBorder(el: HTMLElement, side: BorderSide): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const width = view.getComputedStyle(el).getPropertyValue(`border-${side}-width`);
  return width !== '' && Number.parseFloat(width) > 0;
}

/**
 * Zero a separator BORDER on a surviving entry's edge when the neighbour that
 * border was drawn against is now hidden.
 *
 * The fourth and subtlest divider shape. `hideUselessDividers` handles
 * separator ELEMENTS, `trimOrphanSeparators` separator characters inside a
 * surviving leaf, `trimContainerTextSeparators` separator TEXT NODES — but
 * stls.store draws its `|` as `border-right: 1px solid #e0e0e0` on the UA
 * entry itself. There is no node to hide or text to trim: once RU goes, that
 * rule is a stray vertical line hanging off the last remaining language.
 *
 * Runs AFTER hideUselessDividers on purpose — an intervening divider element
 * is hidden by then, so "immediate sibling is hidden" is the correct test even
 * when a `<span class="divider">` sat between the two entries. A neighbour
 * that is still visible keeps its border: that rule is separating the survivor
 * from something the user can still see.
 */
/** Zero one side of one survivor, if that side is currently a border facing a
 *  hidden neighbour. Split out from the loop below purely so each guard reads
 *  as its own precondition rather than as nested control flow. */
function hideEdgeBorderSide(
  el: HTMLElement,
  { side, towards }: (typeof BORDER_SIDES)[number],
): void {
  const neighbour = el[towards];
  if (!(neighbour instanceof HTMLElement)) return;
  if (!neighbour.hasAttribute(HIDDEN_ATTR)) return;
  if (!hasVisibleBorder(el, side)) return;
  zeroBorder(el, side);
}

function hideOrphanEdgeBorders(picker: Picker): void {
  for (const link of picker.links) {
    if (link.el.hasAttribute(HIDDEN_ATTR)) continue;
    if (link.el.parentElement !== picker.container) continue;
    for (const side of BORDER_SIDES) hideEdgeBorderSide(link.el, side);
  }
}

/**
 * Put one picker back as the site had it, and mark the container so the next
 * MutationObserver re-fire of filterPickers leaves it alone.
 *
 * Scoped to one picker: curtained and hidden content cards, and other pickers,
 * stay as they are. The page-wide sweep is `teardownContentModification`.
 */
function restorePickerInPlace(picker: Picker): void {
  restorePicker(picker, (el) => {
    detachMark(entryChips, el);
    detachMark(survivorTooltips, el);
  });
  picker.container.setAttribute(RESTORED_ATTR, '');
}

/** The commonest value in `heights`, or 0 for an empty list. Ties go to the
 *  SMALLER height: a floor under the row is invisible (the chip's own content
 *  fills it), a floor over it is the too-tall band this measurement exists to
 *  prevent. */
function commonestHeight(heights: readonly number[]): number {
  const counts = new Map<number, number>();
  let best = 0;
  let bestCount = 0;
  for (const height of heights) {
    const count = (counts.get(height) ?? 0) + 1;
    counts.set(height, count);
    if (count > bestCount || (count === bestCount && height < best)) {
      best = height;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Height of the box `entry` used to occupy, taken from the still-visible
 * siblings that are ROWS LIKE IT — 0 when none can be measured.
 *
 * Measured off siblings rather than off the entry itself because by the time a
 * chip goes up, `filterPickerLinks` has already hidden the entry and its box is
 * gone; un-hiding it to measure would mean a write, a forced reflow and a
 * re-hide on every observer re-fire.
 *
 * A list picker's ROWS are uniform by construction — that uniformity is most of
 * what makes it a list rather than a strip — but its child list holds more than
 * rows. Grouped listboxes (MUI's ListSubheader, HeadlessUI's section labels,
 * every "Recently used / All languages" split) put a `role="presentation"`
 * header first, and separators and "clear selection" affordances sit there too;
 * all of them are deliberately NOT row-shaped. Taking the first visible sibling
 * whatever it was measured a header at 37px against 28px option rows — a 32%
 * overshoot, one band in the list taller than everything around it.
 *
 * So the entry's own `role` picks its peers, and the commonest height among
 * them is the answer — the mode rather than the first, so one row that wrapped
 * to two lines doesn't set the floor for the rest either. Siblings with a
 * different role are the fallback for the picker that has no peers at all (one
 * classified row among unclassifiable ones is common; one row, full stop, is
 * not), where the shape of the list is all there is to go on.
 *
 * Skips Movar's own hosts and anything else already hidden, so a second chip in
 * the same container never measures the first one.
 */
function slotHeightFor(entry: HTMLElement): number {
  const parent = entry.parentElement;
  if (!parent) return 0;
  const role = entry.getAttribute('role');
  const peers: number[] = [];
  const rest: number[] = [];
  for (const sibling of parent.children) {
    if (!standsInForTheRow(sibling, entry)) continue;
    (sibling.getAttribute('role') === role ? peers : rest).push(sibling.offsetHeight);
  }
  return commonestHeight(peers.length > 0 ? peers : rest);
}

/** Whether `sibling`'s box can stand in for the hidden `entry`'s: a laid-out
 *  element that is neither the entry itself, nor something already hidden, nor
 *  one of Movar's own hosts — so a second chip in the same container is never
 *  what the first one measures.
 *
 *  Split out of {@link slotHeightFor} to keep it under the complexity gate;
 *  the five clauses are one question, and reading them as one is the point. */
function standsInForTheRow(sibling: Element, entry: HTMLElement): sibling is HTMLElement {
  return (
    sibling !== entry &&
    sibling instanceof HTMLElement &&
    !sibling.hasAttribute(HIDDEN_ATTR) &&
    !sibling.hasAttribute(CURTAIN_HOST_ATTR) &&
    sibling.offsetHeight > 0
  );
}

/**
 * Picker containers being watched for a box that arrives after the filter has
 * already run, each with the re-measure to run when one does.
 *
 * {@link slotHeightFor} needs a laid-out row, and a list picker is usually
 * inside a dropdown that is CLOSED on the pass that hides the entry, where every
 * row reports `offsetHeight === 0`. Recovering from that needs a LATER pass, and
 * the content script has exactly two triggers for one: a MutationObserver
 * configured `{ childList: true, subtree: true }` and `wxt:locationchange`
 * (both in content-runtime.ts). Neither fires for the shape this exists for — a
 * panel that is in the DOM from the first byte and opens by toggling a CLASS
 * (Bootstrap's `.dropdown-menu.show`, a HeadlessUI static panel, `<details>`, a
 * pure-CSS `:hover` menu), which adds and removes nothing. Measured in Chromium
 * on the Bootstrap-shaped fixture: rows 28px, chip 21px, the host's inline
 * `min-height` never set, for the life of the page.
 *
 * A ResizeObserver is what turns "the panel opened" into an event the filter can
 * hear: the closed container has no box and gains one the moment the class
 * lands. It re-runs {@link markHiddenEntries} for that picker, and the height in
 * the mark key does the rest — a rebuild only when the number actually changed.
 *
 * No feedback loop with the page-wide observer: a rebuilt chip is a curtain host
 * carrying CURTAIN_HOST_ATTR, so the batch reads as Movar's own and
 * `isMovarOwnedMutation` (movar-markers.ts) drops it. And no loop with itself —
 * the rebuild changes the container's height, the re-measure that follows reads
 * the same row height, the key matches and nothing moves.
 */
const slotWatchers = new Map<HTMLElement, () => void>();
let slotObserver: ResizeObserver | null = null;

/** Re-measure every watched picker, and evict the ones whose container has left
 *  the page. One observation per picker and a page has one or two, so sweeping
 *  the whole map costs a handful of offsetHeight reads and buys the eviction in
 *  the same loop — the same bargain `repositionAllBadges` makes in curtain.ts.
 *  Iterates a copy: a re-measure can unwatch. */
function onSlotResize(): void {
  // eslint-disable-next-line unicorn/no-useless-spread -- deliberate copy: a re-measure can unwatch and re-watch its own container, which a live Map iterator would then visit a second time
  for (const [container, remeasure] of [...slotWatchers]) {
    if (container.isConnected) remeasure();
    else unwatchSlot(container);
  }
}

function watchSlot(container: HTMLElement, remeasure: () => void): void {
  // No ResizeObserver — jsdom, and any engine old enough to lack it. The chip
  // keeps the recovery it had before this watcher existed: whatever the next
  // page-wide pass happens to measure.
  if (typeof ResizeObserver === 'undefined') return;
  slotObserver ??= new ResizeObserver(onSlotResize);
  if (!slotWatchers.has(container)) slotObserver.observe(container);
  // Always the newest closure. It holds the picker snapshot and the presenter of
  // the pass that installed it, and a settings change re-runs the filter with no
  // teardown behind it — so a stale closure would keep re-asserting the previous
  // settings' surface every time the dropdown moved.
  slotWatchers.set(container, remeasure);
}

/** Stop watching `container`, and put the observer away once the last watcher is
 *  gone. The half curtain.ts's badge listeners learned to have: "Turn Movar off"
 *  must be able to remove every global this module installs. */
function unwatchSlot(container: HTMLElement): void {
  if (!slotWatchers.delete(container)) return;
  slotObserver?.unobserve(container);
  if (slotWatchers.size > 0) return;
  slotObserver?.disconnect();
  slotObserver = null;
}

/**
 * A chip's curtain has come down — by its own "Show", by a picker-level restore,
 * or by the page-wide sweep behind "Turn Movar off", which resolves handles off
 * the DOM and never reaches this module's registries. That last path is the
 * reason this is an `onDetach` hook rather than a line in {@link detachMark}:
 * the same lesson the control badge's `releaseControl` records.
 *
 * Once the last chip of a picker is gone there is nothing left to re-measure, so
 * the watcher goes with it. A REBUILD also passes through here, one line before
 * the replacement goes up — the pass re-registers the watcher when it ends, at
 * the cost of one no-op observation.
 */
function releaseSlotWatch(picker: Picker): void {
  const standing = picker.links.some(
    (link) => entryChips.get(link.el)?.handle.host.isConnected === true,
  );
  if (!standing) unwatchSlot(picker.container);
}
/**
 * Mark each hidden entry of a LIST-shaped picker with a chip in its own row,
 * instead of hanging a tooltip off every survivor.
 *
 * Why the two shapes diverge here: the survivor tooltip is a hover popup, and a
 * list picker is the one shape where that is actively hostile. Its rows are what
 * the visitor sweeps the pointer across to read the options — so a tooltip on
 * each survivor turns every recognised row into a trap that opens a panel over
 * the rows around it, at a z-index above the site's own dropdown. On
 * bigfive-test.com (42 options, 9 of them languages Movar classifies) that was
 * eight hover traps inside the list, and picking any other language meant
 * dodging them. An inline strip has no such problem — and no row to mark either,
 * since the cleanup passes close the gap completely — so it keeps the tooltip.
 *
 * One chip per hidden LANGUAGE, not per hidden element: `picker.links` is the
 * deduped display set, so a picker carrying both `ru-RU` and `ru-UA` gets a
 * single marker while `filterPickerLinks` still hides both elements.
 *
 * Idempotent across MutationObserver re-fires — the previous chip is detached
 * first, the same way {@link annotateSurvivingLinks} handles its tooltips.
 *
 * Re-entrant by design: {@link slotWatchers} calls this again, for one picker,
 * when that picker's container gains the box it did not have on the first pass.
 */
function markHiddenEntries(picker: Picker, presenter: ContentPresenter | undefined): void {
  const visible = presenter?.hasVisiblePresentation === true;
  let standing = false;
  for (const link of picker.links) {
    const hidden = link.el.hasAttribute(HIDDEN_ATTR);
    // The eligibility checks come BEFORE the skip, never after it: a conceal-mode
    // flip to 'hide' drops the presenter without changing the hidden languages,
    // and a guard that ran first would leave curtain-mode chips standing in the
    // mode whose contract is that Movar adds no surface.
    //
    // A PARENTLESS entry is one the site re-rendered away since `picker.links`
    // was taken: it can measure nothing and can hold nothing (a replace-mode
    // curtain inserts itself before its target, and attachCurtain throws without
    // a parent). Only reachable since the slot watcher started calling this with
    // a snapshot that can outlive its DOM.
    if (!hidden || !visible || link.el.parentElement === null) {
      detachMark(entryChips, link.el);
      continue;
    }
    // The measured height is part of the key, and a rebuild is how a chip takes
    // a new measurement: a list picker is usually inside a dropdown that is
    // CLOSED when the filter runs, where every row measures 0, so a chip keyed
    // only on its language would keep the floorless height it was born with and
    // render at half its neighbours' for the life of the page. What re-runs this
    // function once the rows have a box is {@link slotWatchers} — the page-wide
    // observer cannot, because opening such a dropdown mutates no childList.
    const slotHeight = slotHeightFor(link.el);
    const key = `${surfaceKey([link.language], presenter)}|${String(slotHeight)}`;
    if (markIsCurrent(entryChips, link.el, key)) {
      standing = true;
      continue;
    }
    detachMark(entryChips, link.el);
    const handle = presenter.attachPickerEntryCurtain({
      entry: link.el,
      language: link.language,
      slotHeight,
      restore: () => {
        restorePickerInPlace(picker);
      },
      onDetach: () => {
        releaseSlotWatch(picker);
      },
    });
    if (handle === null) continue;
    handle.host.dataset['movarKind'] = PICKER_ENTRY_CURTAIN_KIND;
    entryChips.set(link.el, { handle, key });
    standing = true;
  }
  // Watch for a slot that becomes measurable only while there is a chip to
  // re-floor. Nothing standing — no hidden rows, no presenter, or a presenter
  // that declined to mount — means this module has nothing left to do for this
  // picker, and holding a live observer on its container would be one more
  // global for "Turn Movar off" to have to find.
  if (standing) {
    watchSlot(picker.container, () => {
      markHiddenEntries(picker, presenter);
    });
  } else {
    unwatchSlot(picker.container);
  }
}

/** Every language currently hidden in this picker, in DOM order, deduped. The
 *  tooltip lists EVERY hidden language — not just the ones hidden in the current
 *  call — so MutationObserver re-fires don't "forget" earlier hides. */
function collectHiddenLanguages(picker: Picker): LanguageCode[] {
  const hiddenLangsInOrder: LanguageCode[] = [];
  const seenHiddenLang = new Set<LanguageCode>();
  for (const link of picker.links) {
    if (!link.el.hasAttribute(HIDDEN_ATTR)) continue;
    if (seenHiddenLang.has(link.language)) continue;
    seenHiddenLang.add(link.language);
    hiddenLangsInOrder.push(link.language);
  }
  return hiddenLangsInOrder;
}

/**
 * Conceal a blocked `<option>` by DISABLING it in place, not by removing it.
 *
 * Every other layout hides the entry and puts the explanation somewhere the
 * layout can hold it — a chip in the row, a tooltip on a survivor. A `<select>`
 * can hold neither: an `<option>` may not contain an element, and (measured in
 * Chromium on the `picker-select-ru` fixture) reports a 0x0 box even with the
 * control on screen, so it can take no chip and feel no hover.
 *
 * This used to be answered with a badge floating beside the control, appended
 * to `document.body` and kept in place by hand — a capture-phase scroll
 * listener, a rAF coalescer, a ResizeObserver on the control AND the document
 * element, viewport clamping, and a flip to the control's leading side when the
 * expanded form would not fit. All of that existed only because the mark was
 * not in the control, and it put a permanent Movar-owned element on a page the
 * visitor never asked to have marked.
 *
 * An `<option>` cannot hold an element, but it holds TEXT, and that is enough:
 *
 *   - `disabled` is what actually takes the language out of reach. It cannot be
 *     selected by pointer or keyboard and is skipped by type-ahead, which is
 *     the whole job the `hidden` attribute was doing.
 *   - the label becomes the mark. Nothing is drawn on the page at all — the
 *     evidence appears only when the visitor opens the control, which is
 *     exactly when they would wonder where the language went.
 *   - the option stays in the list, so `select.options.length`, every
 *     `options[i]` index and `selectedIndex` are untouched. Inserting a
 *     placeholder instead would have shifted all three under any site that
 *     indexes its own control.
 *
 * The label is deliberately neutral (`pickerHiddenOptionLabel`) rather than the
 * endonym, for the reason the in-row chip gives: inside a list OF language
 * names, naming the one that was taken away reads as one more to pick.
 *
 * `HIDDEN_ATTR` is still set, because that is the channel the popup's hidden
 * summary counts (`buildHiddenSummary` re-classifies every `[data-movar-hidden]`
 * element) and the channel `teardownContentModification` sweeps. What changes
 * is only how the entry is taken out of reach, never whether Movar recorded it.
 *
 * Accessibility improves rather than degrades: the badge was mounted
 * `aria-hidden`, so it said nothing to a screen reader. A disabled option with
 * this text is announced when the visitor arrows through the control.
 */
function concealOption(el: HTMLElement, reason: string, label: string | null): void {
  // No visible presentation (conceal mode `hide`) means no explanation is owed
  // anywhere — the option just goes, exactly as a list row does.
  if (label === null || !(el instanceof HTMLOptionElement)) {
    hideElement(el, reason);
    return;
  }
  markOption(el, reason, label);
}

/** The blocked `<option>`s of this picker that currently carry an in-place
 *  mark, as opposed to ones hidden the plain way, which have nothing to refresh. */
function markedOptions(picker: Picker): HTMLOptionElement[] {
  return (picker.allLinks ?? picker.links).map((link) => link.el).filter(isMarkedOption);
}

/** Take the in-place mark off this picker's options and hide them outright
 *  instead — what `hide` mode means, and what a picker that no longer reads as
 *  `native` gets. They stay concealed either way, so the popup still counts them. */
function demoteMarkedOptions(picker: Picker): void {
  for (const option of markedOptions(picker)) {
    const reason = option.getAttribute(HIDDEN_ATTR) ?? '';
    restoreElement(option);
    hideElement(option, reason);
  }
}

/**
 * Keep a native `<select>`'s in-place marks current.
 *
 * The concealment itself happens in {@link concealOption}, at hide time. This
 * pass exists for the two things that outlive it, both of which re-run the
 * filter over entries that already carry `HIDDEN_ATTR` and are therefore
 * skipped by the conceal guard:
 *
 *   - the UI locale changing without a teardown. Without a re-label the page
 *     would keep the previous language's mark for its lifetime — the same
 *     staleness `copyRevision` exists to catch for the shadow-DOM surfaces.
 *   - the presenter going away (conceal mode flipped to `hide`). The in-row
 *     chip comes down in that case, so the option's mark has to as well.
 */
function refreshHiddenOptions(picker: Picker, presenter: ContentPresenter | undefined): void {
  const label =
    presenter?.hasVisiblePresentation === true ? presenter.pickerHiddenOptionLabel() : null;
  if (label === null) {
    demoteMarkedOptions(picker);
    return;
  }
  for (const option of markedOptions(picker)) {
    markOption(option, option.getAttribute(HIDDEN_ATTR) ?? '', label);
  }
}

/**
 * Attach a styled tooltip to every surviving classified link in this
 * picker. Carries a short title, body listing the hidden languages by
 * endonym, and a "Show hidden options" action that restores the picker
 * in place (un-hides links, dividers, and trimmed text within this
 * container — without touching curtains or other pickers).
 *
 * Idempotent across MutationObserver re-fires: each anchor's previous
 * tooltip mark is tracked in `survivorTooltips` and always detached first
 * (via {@link detachMark}), so the body stays in sync if the
 * hidden-language list changed since the last call. That detach runs even
 * for links this pass then skips — now HIDDEN_ATTR, or no visible
 * presenter — so a link that stops being a tooltip candidate never leaves
 * its old host/registry entry behind.
 */
function annotateSurvivingLinks(picker: Picker, presenter: ContentPresenter | undefined): void {
  const hiddenLanguages = collectHiddenLanguages(picker);
  const key = surfaceKey(hiddenLanguages, presenter);
  // Nothing hidden means nothing to explain — and any tooltip still up is now
  // stale, so this is a detach, never a bare return.
  const visible = hiddenLanguages.length > 0 && presenter?.hasVisiblePresentation === true;
  for (const link of picker.links) {
    // Eligibility first, skip second — see markHiddenEntries. Running the skip
    // first also re-opened movar#303: an anchor that stops being a candidate
    // without changing the key kept its stale tooltip.
    if (link.el.hasAttribute(HIDDEN_ATTR) || !visible) {
      detachMark(survivorTooltips, link.el);
      continue;
    }
    if (markIsCurrent(survivorTooltips, link.el, key)) continue;
    detachMark(survivorTooltips, link.el);
    const handle = presenter.attachPickerSurvivorTooltip({
      anchor: link.el,
      hiddenLanguages,
      restore: () => {
        restorePickerInPlace(picker);
      },
    });
    if (handle === null) continue;
    survivorTooltips.set(link.el, { handle, key });
  }
}

/** Hide blocked links in a single picker; return the ones hidden by this call.
 *
 *  Hides every classified element in `picker.allLinks` (the full pre-dedup
 *  set) whose language is blocked — not just the first-per-language entries
 *  in `picker.links`. `dedupByLanguage` (extract.ts) collapses regional
 *  variants (e.g. `ru-RU`/`ru-UA`) down to one display entry, so hiding only
 *  `picker.links` would leave a second same-language element fully visible
 *  and clickable, letting the blocked language leak through it (movar#293).
 *  Dedup is for display/tooltip purposes only. */
function filterPickerLinks(
  picker: Picker,
  blocked: ReadonlySet<LanguageCode>,
  presenter: ContentPresenter | undefined,
): ClassifiedLink[] {
  // The layout decides HOW an entry goes out of reach, not just what explains
  // it afterwards — a native `<select>` disables its option in place where the
  // others hide theirs. See LayoutSurface.conceal.
  const { conceal } = LAYOUT_SURFACES[picker.layout];
  const label =
    presenter?.hasVisiblePresentation === true ? presenter.pickerHiddenOptionLabel() : null;
  const hidden: ClassifiedLink[] = [];
  for (const link of picker.allLinks ?? picker.links) {
    if (!blocked.has(link.language)) continue;
    if (link.el.hasAttribute(HIDDEN_ATTR)) continue;
    conceal(link.el, 'not-in-priority', label);
    hidden.push(link);
  }
  return hidden;
}

/**
 * The one surface each layout gets, and the registry holding it.
 *
 * `Picker.layout` decides two things that used to be decided in two places: the
 * surface that explains the gap, and where that surface's marks are tracked.
 * The first was a branch ladder in {@link cleanupSurvivingContainer}, the second
 * a set of `layout !== …` booleans in {@link detachForeignSurfaces} — the same
 * mapping, written twice, with nothing keeping them in step. Adding a fourth
 * layout (a combobox, a flag grid) meant finding every site by hand, and missing
 * one compiled cleanly. As a `Record<PickerLayout, …>` a missing arm is a type
 * error, and `detachForeignSurfaces` falls out of the table instead of
 * restating it.
 *
 * What each layout gets and why is argued at the attach function it names; the
 * short version is that the surface has to go somewhere the layout can hold it.
 */
interface LayoutSurface {
  /** How a blocked entry is taken OUT OF REACH in this layout.
   *
   *  Two layouts hide the entry outright and explain the gap with a separate
   *  element. `native` cannot — an `<option>` has nowhere to put one — so it
   *  disables the option and makes its label the mark instead. That is a
   *  difference in the hide itself, not just in what explains it, which is why
   *  it belongs in this table rather than in a branch inside
   *  {@link filterPickerLinks}.
   *
   *  `label` is the neutral mark text when the conceal mode has a visible
   *  presentation, and `null` when it does not ("hide" mode owes no
   *  explanation anywhere). */
  conceal: (el: HTMLElement, reason: string, label: string | null) => void;
  /** Attach or refresh this layout's surface across one picker. Every arm is
   *  idempotent across MutationObserver re-fires and detaches what it skips. */
  attach: (picker: Picker, presenter: ContentPresenter | undefined) => void;
  /** Drop this layout's marks from a picker that no longer HAS this layout.
   *  The host-based layouts resolve theirs out of a registry; `native`'s live
   *  on the entries themselves, so each arm names its own undo. */
  detachForeign: (picker: Picker) => void;
}

/** `detachForeign` for a layout whose marks are hosts tracked per entry. */
function detachEntryMarks(registry: MarkRegistry): (picker: Picker) => void {
  return (picker) => {
    for (const link of picker.links) detachMark(registry, link.el);
  };
}

const LAYOUT_SURFACES: Record<PickerLayout, LayoutSurface> = {
  // Each row owns a full-width slot, so the gap is markable where the entry was.
  list: {
    conceal: hideElement,
    attach: markHiddenEntries,
    detachForeign: detachEntryMarks(entryChips),
  },
  // An `<option>` can hold no element, so it is marked by being disabled and
  // relabelled in place — see concealOption. Nothing is drawn on the page, and
  // `attach` only has to keep that label current across a locale change.
  native: {
    conceal: concealOption,
    attach: refreshHiddenOptions,
    detachForeign: demoteMarkedOptions,
  },
  // The separator passes close the gap completely, so the only anchor left on an
  // inline strip is something that survived.
  inline: {
    conceal: hideElement,
    attach: annotateSurvivingLinks,
    detachForeign: detachEntryMarks(survivorTooltips),
  },
};

/**
 * Drop any surface belonging to a layout this picker no longer has.
 *
 * `pickerLayout` is re-derived from live ARIA roles on every pass, so the
 * verdict can change mid-life — a react-aria picker that stamps `role="listbox"`
 * on after hydration is read as `inline` on the pass before and `list` on the
 * pass after. Each mark path only ever detached its OWN kind, so the earlier
 * verdict's surfaces stayed attached: on exactly the shape this work targets,
 * the chip went up while the inline-era survivor tooltips remained as hover
 * traps over the listbox rows — the defect being fixed, re-created by the fix.
 *
 * Reads {@link LAYOUT_SURFACES} rather than naming the foreign kinds, so a new
 * layout is dropped correctly here the moment it has a row — there is no second
 * place to remember.
 *
 * Every call is a no-op when there is nothing of that kind to drop, so this
 * costs nothing in the steady state.
 */
function detachForeignSurfaces(picker: Picker): void {
  for (const [layout, surface] of Object.entries(LAYOUT_SURFACES)) {
    if (layout === picker.layout) continue;
    surface.detachForeign(picker);
  }
}

/**
 * In-container cleanup for a picker some of whose links are hidden: drop
 * stranded `|` divider siblings, zero separator borders left facing the gap,
 * trim bare-text orphan separators (inside surviving leaves and at the
 * container level), then attach the survivor tooltip listing what's hidden.
 *
 * The four passes cover the four ways a site can draw a divider — as an
 * element, as a CSS border, as characters inside a label, and as a bare text
 * node — and they run in that order because the border pass reads "is my
 * neighbour hidden?", which only settles once the element pass has hidden any
 * stranded divider node between them.
 *
 * The four passes run for every layout — a list picker simply has no separators
 * for them to find. What the layout picks is the SURFACE that explains the gap,
 * and {@link LAYOUT_SURFACES} is where that choice is made; naming the arms
 * here too would be the same mapping written a third time.
 */
/**
 * The signature each container was last cleaned at — see
 * {@link separatorInputSignature}. WeakMap like the mark registries: a
 * container the site re-renders away takes its entry with it.
 */
const separatorState = new WeakMap<HTMLElement, string>();

/**
 * Everything the four separator passes read, as one string.
 *
 * Their inputs are narrower than they look, and that is what makes a guard
 * possible: `hideUselessDividers` and `trimContainerTextSeparators` walk the
 * container's DIRECT children only (going deeper would classify a `/` inside a
 * button label as a divider), and `trimOrphanSeparators` /
 * `hideOrphanEdgeBorders` walk `picker.links`. Nothing else is consulted. So a
 * signature over exactly those two sequences is not a heuristic for "did
 * anything change" — it is the passes' whole input domain, and an unchanged
 * signature means all four are provably no-ops.
 *
 * Keyed on ATTRIBUTES AND TEXT, not on the hidden-language set. #586 proposed
 * the latter and #592 pinned the two things it breaks, both of which move the
 * DOM without moving that set:
 *
 *   - a blocked duplicate arriving after the first pass. `dedupByLanguage`
 *     keeps it out of `picker.links`, so the hidden languages still read
 *     exactly ['ru'] while a clickable blocked link sits on the page
 *     (movar#293). Guarded on languages, the picker is skipped and it leaks.
 *   - a container separator the site re-renders back as a bare text node.
 *     Languages do not move, and the separator stays stranded for the life of
 *     the page.
 *
 * Both change this signature — the first adds a child, the second turns one of
 * our `text-divider` spans back into a text node — so both still repair. The
 * separate half of the answer is WHERE the guard sits: only the four passes are
 * skipped. `filterPickerLinks` (which is what actually hides, and the first
 * case's real fix) runs every tick as before, and so do the surface
 * attach/detach calls, whose own guards check that the mark is still connected
 * — something a container signature cannot see.
 *
 * Attributes rather than a hand-picked few: `style` carries the border override
 * and the hide, `data-movar-*` the original text a re-render would strip, and a
 * site re-applying its own inline style must still be repaired. Reading them
 * all costs one pass over a handful of attributes and cannot go stale the way
 * an enumerated list does.
 */
/** One element's contribution to {@link separatorInputSignature}.
 *
 *  Attributes in document order, not sorted: order is stable for an element
 *  nothing has touched, and sorting costs a comparator on every element of
 *  every picker on every tick to buy nothing. A site that rewrote the same
 *  attributes in a different order would simply spend one more re-run and
 *  settle, because the signature is re-stamped from the state we leave. */
function describeForSignature(el: HTMLElement): string {
  let attrs = '';
  for (const attribute of el.attributes) attrs += `${attribute.name}=${attribute.value};`;
  return `${el.tagName}[${attrs}]${el.textContent}`;
}

function separatorInputSignature(picker: Picker): string {
  const parts: string[] = [];

  for (const node of picker.container.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) parts.push(`t:${node.nodeValue ?? ''}`);
    else if (node instanceof HTMLElement) parts.push(`e:${describeForSignature(node)}`);
    else parts.push(`n:${String(node.nodeType)}`);
  }

  // Not folded into the loop above: a wrapper case puts the classified link a
  // level down, where neither its hidden state nor its own text is visible in
  // the wrapper's entry. `trimOrphanSeparators` reads exactly that link.
  for (const link of picker.links) {
    const own = link.el.parentElement === picker.container ? 'c' : '-';
    parts.push(`l:${own}:${String(link.el.children.length)}:${describeForSignature(link.el)}`);
  }

  return parts.join('\u0000');
}

function cleanupSurvivingContainer(picker: Picker, presenter: ContentPresenter | undefined): void {
  // Four traversals per MutationObserver fire, on SPA pages that re-render
  // aggressively (#586) — replaced by one.
  //
  // READS, not writes. #586 describes the passes as writing to the DOM every
  // tick; they do not. hideElement, hideEdgeBorderSide and both trims each
  // early-out once their work is done, so a steady tick is pure traversal, and
  // a characterization test in picker-filter.restore.test.ts pins that. What is saved
  // is the traversal itself — including hideUselessDividers' O(children x
  // links) `contains` scan — at the cost of one signature walk. Measured in
  // jsdom over a 12-language picker in steady state, three runs each: ~120 ->
  // ~92 us per tick, about 23%. A real saving, and a modest one — jsdom is not
  // a browser, and the honest claim is
  // "fewer walks", not "no longer writes".
  const dirty = separatorState.get(picker.container) !== separatorInputSignature(picker);
  if (dirty) {
    hideUselessDividers(picker);
    hideOrphanEdgeBorders(picker);
    trimOrphanSeparators(picker);
    trimContainerTextSeparators(picker);
  }

  // Deliberately OUTSIDE the guard. These carry their own idempotence, keyed on
  // what the mark says AND on its host still being connected — a host the site
  // tore off leaves the container's own children untouched, so this signature
  // would happily skip the re-attach and the entry would stay hidden with
  // nothing explaining it. That is the silent concealment this file exists to
  // prevent, and it is worth the two cheap calls.
  detachForeignSurfaces(picker);
  LAYOUT_SURFACES[picker.layout].attach(picker, presenter);

  // Re-read rather than reusing the value above: the passes just mutated the
  // very inputs the signature is taken over, and attach may add a host of its
  // own. What next tick must match is the state we are leaving behind.
  if (dirty) separatorState.set(picker.container, separatorInputSignature(picker));
}

/**
 * Hide the picker entries in a language the user blocked, and return the links
 * hidden by this call (none for entries an earlier pass already hid).
 *
 * Only blocked languages go. One the user neither prefers nor blocked stays
 * visible, and so does the picker itself, even with a single entry left: the
 * user chose what to block, and what survives is what they agreed to see. What
 * a survivor gets is {@link cleanupSurvivingContainer}: every trace of the entry
 * that went, plus the surface saying what was hidden.
 */
export function filterPickers(
  pickers: readonly Picker[],
  blocked: readonly LanguageCode[],
  presenter?: ContentPresenter,
): ClassifiedLink[] {
  const blockedSet = new Set(blocked);
  const hiddenLinks: ClassifiedLink[] = [];
  for (const picker of pickers) {
    // Containers the user explicitly restored stay out of future filtering
    // passes. MutationObserver fires aggressively on SPA pages — without this
    // skip, every re-render would re-hide the picker the user just chose to see.
    if (picker.container.hasAttribute(RESTORED_ATTR)) continue;
    hiddenLinks.push(...filterPickerLinks(picker, blockedSet, presenter));
    if (picker.links.some((link) => blockedSet.has(link.language))) {
      cleanupSurvivingContainer(picker, presenter);
    }
  }
  return hiddenLinks;
}
