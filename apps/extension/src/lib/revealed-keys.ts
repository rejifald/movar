/**
 * The posts the user chose to show, by `ContentNode.revealKey`, for a feed that
 * removes elements and builds new ones for the same content (X). Held in memory
 * for the life of the document: nothing is stored or sent.
 */
const shownKeys = new Set<string>();

/** The key each concealed element carries, for the "Show" click and the sweeps
 *  that only have the element. */
const keyOfElement = new WeakMap<Element, string>();

export function tagRevealKey(el: Element, key: string): void {
  keyOfElement.set(el, key);
}

/** The user showed `el`: remember its content, if it has a key. */
export function rememberShown(el: Element): void {
  const key = keyOfElement.get(el);
  if (key !== undefined) shownKeys.add(key);
}

export function wasShown(key: string): boolean {
  return shownKeys.has(key);
}

/** Forget every "Show" by key: the one place to clear them when "hide everything
 *  again" arrives (issue #700). */
export function forgetShownKeys(): void {
  shownKeys.clear();
}
