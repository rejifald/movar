/**
 * Single source of truth for the `data-movar-*` attribute names Movar puts on
 * the page. These are a STABLE CONTRACT: the string values must not change. The
 * popup's hidden-summary, the "Show everything" reveal sweeps, and the
 * cross-module selectors all key on them.
 *
 * Two kinds, and the difference matters:
 *
 *   - INSERTED — nodes Movar added: curtain and tooltip hosts, the live region,
 *     the span standing in for a trimmed separator.
 *   - STAMPED — nodes the SITE owns that Movar marked: hidden, blurred,
 *     revealed or checked. A stamp says nothing about who adds what inside the
 *     element, or who adds the element again.
 *
 * Only the first kind answers {@link isMovarOwnedMutation}. (The picker filter's
 * restore records are stamps too; they live in `@movar/lang-pickers/types`.)
 */

import { TEXT_DIVIDER_KIND } from '@movar/lang-pickers/types';

// ─── Inserted by Movar ────────────────────────────────────────────────────

/** Curtain host (blur / cover overlay), appended to the concealed target. */
export const CURTAIN_HOST_ATTR = 'data-movar-curtain';
/** Survivor-tooltip host, appended to `document.body`. */
export const TOOLTIP_HOST_ATTR = 'data-movar-tooltip';
/** The polite live region, appended to `document.body`. */
export const LIVE_REGION_ATTR = 'data-movar-live';
/** The span standing in for a separator text node Movar trimmed. */
export const TEXT_DIVIDER_SELECTOR = `[data-movar-kind="${TEXT_DIVIDER_KIND}"]`;

// ─── Stamped on the site's own elements ───────────────────────────────────

/** Hard-hide marker; its value is the reason (`not-in-priority` for picker
 *  items, `content-filter:…` for cards). Set and cleared only by
 *  `concealment.ts`. */
export const HIDDEN_ATTR = 'data-movar-hidden';
/** Marks a content card concealed by a blur curtain. */
export const CONTENT_BLURRED_ATTR = 'data-movar-content-blurred';
/** Marks a node the user explicitly revealed via the curtain. */
export const REVEALED_ATTR = 'data-movar-revealed';
/** "Scanned, not blocked" sentinel — skip on the next filter pass. */
export const CONTENT_CHECKED_ATTR = 'data-movar-content-checked';

/** Diagnostic sentinel on `<html>`: a capability chunk this (host, settings)
 *  pair NEEDED did not load, so concealment could not run on this tick. Its
 *  value is the space-joined chunk paths that came up empty.
 *
 *  Why it exists: a failed `import(runtime.getURL(...))` resolves to `null`
 *  (capability-loader) and the facade then returns no corrections — which looks
 *  from the page exactly like "scanned everything, nothing to hide". Both states
 *  leave a DOM with zero Movar marks, so a real capability outage was
 *  indistinguishable from a clean page and could only be found by rebuilding the
 *  extension with logging. This sentinel is the difference, readable straight
 *  off the page. Nothing branches on it — it is evidence, not control flow.
 *
 *  A stamp, so NOT in {@link MOVAR_OWNED_SELECTOR}. Here that would be fatal
 *  rather than merely wrong: the selector is consulted via `closest()`, and
 *  `<html>` is an ancestor of every node, so every page mutation would read as
 *  Movar's and the apply loop would fall silent. */
export const CAPABILITY_GAP_ATTR = 'data-movar-capability-gap';

/** Selector matching every element Movar INSERTS, and none it merely stamps. */
export const MOVAR_OWNED_SELECTOR = [
  `[${CURTAIN_HOST_ATTR}]`,
  `[${TOOLTIP_HOST_ATTR}]`,
  `[${LIVE_REGION_ATTR}]`,
  TEXT_DIVIDER_SELECTOR,
].join(',');

/** True when `node` is, or sits inside, something Movar inserted. Text counts by
 *  the element holding it: the live region speaks by replacing its own. */
export function isMovarOwnedNode(node: Node): boolean {
  const el = node instanceof Element ? node : node.parentElement;
  return el !== null && el.closest(MOVAR_OWNED_SELECTOR) !== null;
}

/**
 * True when a MutationObserver batch consists *only* of Movar's own insertions
 * — i.e. no record adds a node the page itself introduced.
 *
 * Such batches are the feedback from our own conceal pass: each pass appends
 * curtain/tooltip hosts into the observed `document.body` subtree, which the
 * observer would otherwise read as "the page changed" and schedule yet another
 * full re-walk — a self-perpetuating cadence on busy pages.
 *
 * What the site adds inside a card Movar has stamped is NOT ours: an answer
 * streaming into a block Movar already looked at is exactly what the next pass
 * is for. A pass over an unchanged card is cheap (see `judgmentKey` in
 * content-conceal).
 *
 * Keyed on ADDED nodes only. Hiding an element in place is an attribute
 * mutation, which the observer is not configured to watch, and a record with no
 * added nodes (a pure removal) adds nothing to filter. Rewriting the text of a
 * site element (a trimmed label, a marked `<option>`) does add a text node to
 * it and costs one more pass, which finds nothing left to do.
 */
export function isMovarOwnedMutation(records: readonly MutationRecord[]): boolean {
  return records.every((record) => [...record.addedNodes].every(isMovarOwnedNode));
}
