/**
 * Concealment — takes site elements out of sight and puts them back.
 *
 * Every change Movar makes to an element the SITE owns goes through here: an
 * inline `display` or border width, an `<option>`'s state and label, a trimmed
 * separator. Each one records what it replaced as it is made, and undo reads
 * that record, so no caller writes an inverse and the two can't drift.
 *
 * The record lives in `data-movar-*` attributes on the element itself. That is
 * what lets a page swept by a different content-script instance, or a node a
 * framework re-mounted, still be put back.
 *
 * Curtains and tooltips are not here: they undo their own side effects on
 * detach. A curtain restores the inline `display` it found, which for a chip is
 * the `none` written below, so it has to be down BEFORE its target is put back.
 * Undo for a picker and for the page takes them down itself, in that order;
 * undo for one element expects the caller to have done it.
 */
import {
  ORIGINAL_BORDER_ATTRS,
  ORIGINAL_DISPLAY_ATTR,
  ORIGINAL_DISPLAY_PRIORITY_ATTR,
  ORIGINAL_OPTION_STATE_ATTR,
  ORIGINAL_TEXT_ATTR,
  TEXT_DIVIDER_KIND,
} from '@movar/lang-pickers/types';
import type { Picker } from '@movar/lang-pickers/types';
import type { ContentPresenter } from './content-presenter';
import { HIDDEN_ATTR, TEXT_DIVIDER_SELECTOR } from './movar-markers';

/** Prefix of the {@link HIDDEN_ATTR} reason on everything the card filter hides,
 *  which keeps cards apart from picker entries in every sweep. */
export const CONTENT_REASON_PREFIX = 'content-filter:';

/** One inline property Movar overrides, and where the site's own value is kept. */
interface InlineOverride {
  property: string;
  /** What Movar writes, always `!important`: a site stylesheet may pin it. */
  value: string;
  attrs: { readonly value: string; readonly priority: string };
}

const DISPLAY: InlineOverride = {
  property: 'display',
  value: 'none',
  attrs: { value: ORIGINAL_DISPLAY_ATTR, priority: ORIGINAL_DISPLAY_PRIORITY_ATTR },
};

export type BorderSide = keyof typeof ORIGINAL_BORDER_ATTRS;

// `0px`, not `0`: what CSSOM stores, so reading it back compares equal.
const BORDERS: Record<BorderSide, InlineOverride> = {
  left: { property: 'border-left-width', value: '0px', attrs: ORIGINAL_BORDER_ATTRS.left },
  right: { property: 'border-right-width', value: '0px', attrs: ORIGINAL_BORDER_ATTRS.right },
};

/** Everything undo has to visit. The snapshots are listed beside the stamp
 *  because a border or a trimmed label sits on an entry that was never hidden,
 *  and because a site may strip one attribute and keep the other. */
const CONCEALED_SELECTOR = [
  `[${HIDDEN_ATTR}]`,
  `[${DISPLAY.attrs.value}]`,
  `[${BORDERS.left.attrs.value}]`,
  `[${BORDERS.right.attrs.value}]`,
  `[${ORIGINAL_TEXT_ATTR}]`,
  TEXT_DIVIDER_SELECTOR,
].join(',');

// ─── Out of sight ─────────────────────────────────────────────────────────

/** Hide `el`, stamping `reason` as its {@link HIDDEN_ATTR}. No-op on an element
 *  that is already hidden: its first reason and its record stand. */
export function hideElement(el: HTMLElement, reason: string): void {
  if (el.hasAttribute(HIDDEN_ATTR)) return;
  el.setAttribute(HIDDEN_ATTR, reason);
  const recorded = overrideInline(el, DISPLAY);
  // Older engines ignore `display: none` on an `<option>`.
  if (recorded && el instanceof HTMLOptionElement) setOptionState(el, 'hidden');
}

/**
 * Take an `<option>` out of reach where it stands: disabled, and relabelled as
 * Movar's mark. Called again on a marked option it only updates the label. An
 * option already hidden outright is left that way.
 */
export function markOption(option: HTMLOptionElement, reason: string, label: string): void {
  if (option.hasAttribute(HIDDEN_ATTR) && !isMarkedOption(option)) return;
  // Never record our own label as the site's: undo would then put the mark back
  // for good. That includes a mark whose stamp alone was stripped.
  const recorded =
    option.hasAttribute(ORIGINAL_TEXT_ATTR) &&
    (option.hasAttribute(HIDDEN_ATTR) || option.textContent === label);
  if (!recorded) {
    option.setAttribute(ORIGINAL_TEXT_ATTR, option.textContent);
    setOptionState(option, 'disabled');
  }
  option.setAttribute(HIDDEN_ATTR, reason);
  if (option.textContent !== label) option.textContent = label;
}

/** True for an `<option>` concealed by {@link markOption}, as opposed to one
 *  hidden outright, which carries no label to put back. */
export function isMarkedOption(el: HTMLElement): el is HTMLOptionElement {
  return (
    el instanceof HTMLOptionElement &&
    el.hasAttribute(HIDDEN_ATTR) &&
    el.hasAttribute(ORIGINAL_TEXT_ATTR)
  );
}

/** Zero the border on one side of an element that stays visible. */
export function zeroBorder(el: HTMLElement, side: BorderSide): void {
  overrideInline(el, BORDERS[side]);
}

/** Replace the text of a leaf element with a trimmed version of it. */
export function trimText(leaf: HTMLElement, trimmed: string): void {
  // A second trim, once the other neighbour goes too, starts from our text. The
  // record keeps what the site wrote unless the site has rewritten the label.
  const recorded = leaf.getAttribute(ORIGINAL_TEXT_ATTR);
  if (recorded?.includes(leaf.textContent) !== true) {
    leaf.setAttribute(ORIGINAL_TEXT_ATTR, leaf.textContent);
  }
  leaf.textContent = trimmed;
}

/** Replace a bare text node with a trimmed version of it. A text node can carry
 *  no record, so a span Movar owns stands in for it until undo. */
export function trimTextNode(node: Text, trimmed: string): void {
  const span = node.ownerDocument.createElement('span');
  span.dataset['movarKind'] = TEXT_DIVIDER_KIND;
  span.setAttribute(ORIGINAL_TEXT_ATTR, node.data);
  span.textContent = trimmed;
  node.replaceWith(span);
}

// ─── Back in sight ────────────────────────────────────────────────────────

/** Put back everything Movar changed on `el` itself, not on what is inside it.
 *  Any curtain on `el` must already be down. No-op on an untouched element. */
export function restoreElement(el: HTMLElement): void {
  if (el.matches(TEXT_DIVIDER_SELECTOR)) {
    const text = el.getAttribute(ORIGINAL_TEXT_ATTR) ?? el.textContent;
    el.replaceWith(el.ownerDocument.createTextNode(text));
    return;
  }
  // Before the text: whether an option was marked or hidden is read off it.
  restoreHidden(el);
  restoreInline(el, BORDERS.left);
  restoreInline(el, BORDERS.right);
  const text = el.getAttribute(ORIGINAL_TEXT_ATTR);
  if (text === null) return;
  el.removeAttribute(ORIGINAL_TEXT_ATTR);
  el.textContent = text;
}

/**
 * Put back everything the picker filter changed in one picker.
 *
 * Sweeps the container rather than trusting `picker`'s entries, which are a
 * snapshot: a row the site added later was hidden by a later pass. `takeDown`
 * is called on each element before it is put back and must remove whatever
 * Movar surface stands for it. Cards the content filter hid inside the
 * container are a separate choice and stay hidden.
 */
export function restorePicker(picker: Picker, takeDown: (el: HTMLElement) => void): void {
  const touched = new Set([
    ...(picker.allLinks ?? picker.links).map((link) => link.el),
    ...picker.container.querySelectorAll<HTMLElement>(CONCEALED_SELECTOR),
  ]);
  for (const el of touched) {
    if (el.getAttribute(HIDDEN_ATTR)?.startsWith(CONTENT_REASON_PREFIX) === true) continue;
    takeDown(el);
    restoreElement(el);
  }
}

/** Put back everything on the page, after taking down every curtain and tooltip. */
export function restorePage(presenter?: ContentPresenter): void {
  presenter?.detachCurtains();
  presenter?.detachAllTooltips();
  for (const el of document.querySelectorAll<HTMLElement>(CONCEALED_SELECTOR)) restoreElement(el);
}

// ─── The record ───────────────────────────────────────────────────────────

/** Record the site's inline value and write Movar's over it. Returns false when
 *  Movar's value is already in place under an earlier record, which stands:
 *  recording again would keep our own value as the site's. */
function overrideInline(el: HTMLElement, { property, value, attrs }: InlineOverride): boolean {
  const current = el.style.getPropertyValue(property);
  const priority = el.style.getPropertyPriority(property);
  if (el.hasAttribute(attrs.value) && current === value && priority === 'important') return false;
  el.setAttribute(attrs.value, current);
  el.setAttribute(attrs.priority, priority);
  el.style.setProperty(property, value, 'important');
  return true;
}

function restoreInline(el: HTMLElement, { property, attrs }: InlineOverride): void {
  const original = el.getAttribute(attrs.value);
  if (original === null) return;
  const priority = el.getAttribute(attrs.priority) ?? '';
  el.removeAttribute(attrs.value);
  el.removeAttribute(attrs.priority);
  if (original === '') removeInline(el, property);
  else el.style.setProperty(property, original, priority);
}

/** CSSOM leaves `style=""` behind, which the site did not write. */
function removeInline(el: HTMLElement, property: string): void {
  el.style.removeProperty(property);
  if (el.getAttribute('style') === '') el.removeAttribute('style');
}

function restoreHidden(el: HTMLElement): void {
  const marked = isMarkedOption(el);
  const stamped = el.hasAttribute(HIDDEN_ATTR);
  const recorded = el.hasAttribute(DISPLAY.attrs.value);
  if (!stamped && !recorded) return;
  el.removeAttribute(HIDDEN_ATTR);
  if (recorded) restoreInline(el, DISPLAY);
  // An older build hid cards without a record. A marked option has none either,
  // but there its `display` was never touched.
  else if (!marked) removeInline(el, DISPLAY.property);
  if (el instanceof HTMLOptionElement) clearOptionState(el, marked ? 'disabled' : 'hidden');
}

/** Set a boolean attribute on an option, or note that the site already had. */
function setOptionState(option: HTMLOptionElement, state: 'hidden' | 'disabled'): void {
  if (option.hasAttribute(state)) option.setAttribute(ORIGINAL_OPTION_STATE_ATTR, state);
  else option.setAttribute(state, '');
}

function clearOptionState(option: HTMLOptionElement, state: 'hidden' | 'disabled'): void {
  if (option.getAttribute(ORIGINAL_OPTION_STATE_ATTR) !== state) option.removeAttribute(state);
  option.removeAttribute(ORIGINAL_OPTION_STATE_ATTR);
}
