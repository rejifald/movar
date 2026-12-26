import { MAX_PICKER_DEPTH, SEED_SELECTORS, TEXT_DIVIDER_KIND } from './types';
import type { ClassifiedLink, Picker, PickerLayout } from './types';
import { classifyLanguageElement } from './classify';

/** Keep only outer elements when a classified element is nested inside another. */
export function dedupNested(items: ClassifiedLink[]): ClassifiedLink[] {
  const elements = new Set(items.map((item) => item.el));
  return items.filter((item) => {
    let p: HTMLElement | null = item.el.parentElement;
    while (p) {
      if (elements.has(p)) return false;
      p = p.parentElement;
    }
    return true;
  });
}

/** Keep only the first entry per language code. Picker UIs that ship multiple
 *  regional variants (en-US, en-GB, en-AU) collapse to a single EN entry —
 *  the user doesn't need to see "three Englishes" once region info is stripped. */
function dedupByLanguage(items: ClassifiedLink[]): ClassifiedLink[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.language)) return false;
    seen.add(item.language);
    return true;
  });
}

/** Classify the container's direct children, deduping against already-classified items. */
export function classifyContainerChildren(
  container: HTMLElement,
  preClassified: ClassifiedLink[],
): ClassifiedLink[] {
  return classifyChildren(
    container,
    preClassified.filter((c) => container.contains(c.el)),
  );
}

/** Every ancestor of each link → the links under it, in `links` order. Built
 *  once per page so a container's links are a lookup, not a scan of the page. */
function indexByAncestor(links: ClassifiedLink[]): Map<HTMLElement, ClassifiedLink[]> {
  const index = new Map<HTMLElement, ClassifiedLink[]>();
  for (const link of links) {
    for (let p = link.el.parentElement; p !== null; p = p.parentElement) {
      const under = index.get(p);
      if (under) under.push(link);
      else index.set(p, [link]);
    }
  }
  return index;
}

/** The known links and every element between one of them and the container: a
 *  child in this set is a classified item already, or wraps one. */
function linksAndWrappers(container: HTMLElement, known: ClassifiedLink[]): Set<HTMLElement> {
  const taken = new Set<HTMLElement>(known.map((c) => c.el));
  for (const { el } of known) {
    let p = el.parentElement;
    while (p !== null && p !== container && !taken.has(p)) {
      taken.add(p);
      p = p.parentElement;
    }
  }
  return taken;
}

/** Body of {@link classifyContainerChildren}, given the links already known to be
 *  inside `container`. */
function classifyChildren(container: HTMLElement, known: ClassifiedLink[]): ClassifiedLink[] {
  const inside = [...known];
  const taken = linksAndWrappers(container, known);
  for (const child of [...container.children] as HTMLElement[]) {
    if (taken.has(child)) continue;
    // Skip Movar-added marker elements (e.g., text-divider spans from
    // trimContainerTextSeparators). They're structural wrappers around
    // separator-bearing text nodes, not language entries — classifying
    // them would put a fake "link" into picker.links and subject the
    // wrapper to filter/hide logic that's meant for real switchers.
    if (child.dataset['movarKind'] === TEXT_DIVIDER_KIND) continue;
    const classified = classifyLanguageElement(child);
    if (classified) inside.push(classified);
  }
  return dedupNested(inside);
}

/** Walk the DOM (including open shadow roots) and return every element
 *  matching `selector`. Shadow-pierce is essential for component libraries
 *  that render the entire picker inside a custom element. */
export function deepQuerySelectorAll(root: ParentNode, selector: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  // Direct matches in this root.
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    out.push(el);
  }
  // Recurse into open shadow roots discovered under this root.
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (el.shadowRoot) {
      out.push(...deepQuerySelectorAll(el.shadowRoot, selector));
    }
  }
  return out;
}

/** `<html>`/`<body>` sometimes carry page-level locale metadata as a
 *  `data-lang`/`data-locale`/`lang` attribute — UMI.CMS stamps
 *  `data-lang="ru"` on `<html>`, for example — never as a picker item. If
 *  seeded, one of them would classify and, being the ancestor of literally
 *  every other classified element on the page, `dedupNested`'s "keep only
 *  outer elements" rule would discard every real picker candidate in favor of
 *  this single unusable entry — unusable because it has no parent to walk a
 *  container search from, so `findLanguagePickers` returns zero pickers even
 *  when a real, well-formed switcher is on the page.
 *
 *  Resolved through `el.ownerDocument`, never the global `document`. In the
 *  content script the two are the same object, but Movar Audit's WebView
 *  collector digests a document built by `DOMParser.parseFromString` while the
 *  global `document` is the host app's own UI — so a global comparison is
 *  always false there, and this guard would silently stop guarding. That
 *  failure is invisible: it costs zero pickers on exactly the `data-lang`-on-
 *  `<html>` sites this exists for, which reads downstream as "the site has no
 *  language picker" rather than as an error. */
function isPageRoot(el: HTMLElement): boolean {
  const doc = el.ownerDocument;
  return el === doc.documentElement || el === doc.body;
}

function classifyAll(elements: HTMLElement[]): ClassifiedLink[] {
  const out: ClassifiedLink[] = [];
  for (const el of elements) {
    if (isPageRoot(el)) continue;
    const c = classifyLanguageElement(el);
    if (c) out.push(c);
  }
  return out;
}

/** Walk ancestors of `link` until one is a multi-language container, or we
 *  exhaust MAX_PICKER_DEPTH. Returns the container + its classified children.
 *  `linksIn` is memoised by the caller: neighbouring links share ancestors, and
 *  re-reading one for each link made the cost grow with the cube of their number. */
function findPickerContainer(
  link: ClassifiedLink,
  linksIn: (container: HTMLElement) => ClassifiedLink[],
): { container: HTMLElement; links: ClassifiedLink[] } | null {
  let parent: HTMLElement | null = link.el.parentElement;
  for (let depth = 0; parent !== null && depth < MAX_PICKER_DEPTH; depth++) {
    const insideLinks = linksIn(parent);
    // A picker offers a CHOICE between languages — a cluster of links that
    // all classify as the same language (e.g., Google SERPs propagate
    // ?hl=uk into every internal link, marking them all as "uk") is not a
    // picker. Require ≥2 distinct languages, not just ≥2 anchors.
    const distinctLangs = new Set(insideLinks.map((l) => l.language));
    if (distinctLangs.size >= 2) {
      return { container: parent, links: insideLinks };
    }
    parent = parent.parentElement;
  }
  return null;
}

/** Discard outer containers that subsume an inner one. When a same-language
 *  cluster (e.g., result block with ?hl=uk anchors) and a real picker live
 *  under the same wide ancestor, that ancestor will accumulate enough
 *  distinct languages to look like a picker — but the real picker is the
 *  inner one. Keep only leaf-most containers. */
export function pruneOuterContainers(containers: HTMLElement[]): HTMLElement[] {
  const outer = new Set<HTMLElement>();
  for (const container of containers) {
    let p = container.parentElement;
    while (p !== null && !outer.has(p)) {
      outer.add(p);
      p = p.parentElement;
    }
  }
  return containers.filter((c) => !outer.has(c));
}

/**
 * Decide a picker's {@link PickerLayout} from its ARIA roles alone.
 *
 * Roles, not tags or classes, because they are the only signal that survives a
 * redesign AND separates the two shapes. `<ul>` fails on both counts: a header
 * strip is just as likely to be a `<ul>` laid out with `display: flex` (see the
 * `picker-survivor-uk` e2e fixture) as a dropdown is, so reading the tag would
 * misclassify the common case. Explicit `role="listbox"` / `role="menu"` (or the
 * matching per-row roles) is a deliberate authoring act that says "this is a
 * stacked menu of options" — which is exactly the distinction that matters here.
 *
 * Anything inside a native `<select>` short-circuits to `native` whatever role it
 * claims: the browser draws its popup outside the document, so neither a marker
 * inserted among its `<option>`s nor one anchored to them is ever reachable.
 * Tested with `closest`, not on the container's own tag — a grouped select's
 * container is the `<optgroup>`, since that already holds two languages and
 * `findPickerContainer` stops at the first ancestor that does.
 *
 * `role="menubar"` is the one menu role that means a ROW of items, so it is
 * pinned to `inline` before the per-row roles are consulted; its children
 * legitimately carry `role="menuitem"` and would otherwise read as a stacked
 * list and be handed a full-width band.
 *
 * Row roles are matched with `closest` (bounded to the container) rather than
 * `matches`, because `classifyContainerChildren` prefers the innermost
 * classified descendant: in the overwhelmingly common
 * `<li role="option"><a hreflang="ru">…</a></li>` the ClassifiedLink is the
 * `<a>`, which carries no role at all. Reading only the classified element made
 * every Bootstrap/HeadlessUI-shaped dropdown fall through to `inline` — i.e. to
 * the survivor-tooltip fan-out this whole layout split exists to avoid.
 */
export function pickerLayout(container: HTMLElement, links: ClassifiedLink[]): PickerLayout {
  if (container.closest('select') !== null) return 'native';
  if (container.matches('[role="menubar"]')) return 'inline';
  if (container.matches('[role="listbox"],[role="menu"]')) return 'list';
  // Prefix-matched: covers menuitem, menuitemradio and menuitemcheckbox in one,
  // and any future menuitem* role, in a fraction of the shipped bytes.
  const rowRoles = '[role="option"],[role^="menuitem"]';
  return links.some((link) => {
    const row = link.el.closest(rowRoles);
    return row !== null && container.contains(row);
  })
    ? 'list'
    : 'inline';
}

/**
 * Find language pickers on the page. Seeded broadly (anchors, data-lang, class
 * hints, hreflang); once at least two classified elements share a small common
 * ancestor, that ancestor becomes the picker. Direct children of the candidate
 * also get classified, so an active-language `<span>` pairs with a switch `<a>`.
 *
 * Site-agnostic: the rules database is consulted only when redirecting; picker
 * filtering relies purely on these heuristics.
 */
export function findLanguagePickers(root: ParentNode = document): Picker[] {
  // querySelectorAll already dedupes element identity across the comma-list.
  const classified = classifyAll(deepQuerySelectorAll(root, SEED_SELECTORS));
  // One-seed pickers are real: sites commonly render the active language as
  // a bare-text span ("UA | ") next to a single switch anchor — only the
  // anchor gets seeded, but its sibling classifies once we walk into the
  // container. The ≥2-distinct-languages guard in `findPickerContainer`
  // below is the actual safety net; a lone /uk/ anchor with no language
  // siblings still won't be picker-classified.
  if (classified.length === 0) return [];

  const deduped = dedupNested(classified);
  if (deduped.length === 0) return [];

  const underAncestor = indexByAncestor(deduped);
  const cache = new Map<HTMLElement, ClassifiedLink[]>();
  const linksIn = (container: HTMLElement): ClassifiedLink[] => {
    const cached = cache.get(container);
    if (cached) return cached;
    const links = classifyChildren(container, underAncestor.get(container) ?? []);
    cache.set(container, links);
    return links;
  };

  const byContainer = new Map<HTMLElement, ClassifiedLink[]>();
  for (const link of deduped) {
    const found = findPickerContainer(link, linksIn);
    if (found && !byContainer.has(found.container)) {
      byContainer.set(found.container, found.links);
    }
  }

  const minimal = pruneOuterContainers([...byContainer.keys()]);
  return minimal.map((container) => {
    const links = byContainer.get(container) ?? [];
    // `allLinks` keeps the full pre-dedup set so filterPickerLinks can hide
    // every regional-variant duplicate, not just the one dedup kept for
    // display in `links` (movar#293).
    return {
      container,
      links: dedupByLanguage(links),
      allLinks: links,
      layout: pickerLayout(container, links),
    };
  });
}
