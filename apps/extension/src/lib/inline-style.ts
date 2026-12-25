/**
 * Read and put back one inline style property exactly: value, priority, and no
 * `style=""` left on an element that had no style attribute.
 */

/** The site's own inline value of one property; `value` is '' when it had none. */
export interface InlineValue {
  value: string;
  priority: string;
}

export function readInline(el: HTMLElement, property: string): InlineValue {
  return {
    value: el.style.getPropertyValue(property),
    priority: el.style.getPropertyPriority(property),
  };
}

export function restoreInline(el: HTMLElement, property: string, was: InlineValue): void {
  if (was.value === '') removeInline(el, property);
  else el.style.setProperty(property, was.value, was.priority);
}

export function removeInline(el: HTMLElement, property: string): void {
  el.style.removeProperty(property);
  // CSSOM leaves the emptied attribute behind, which the site did not write.
  if (el.getAttribute('style') === '') el.removeAttribute('style');
}
