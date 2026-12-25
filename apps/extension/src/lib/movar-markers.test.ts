import { afterEach, describe, expect, it } from 'vitest';
import {
  CAPABILITY_GAP_ATTR,
  CONTENT_BLURRED_ATTR,
  CONTENT_CHECKED_ATTR,
  CURTAIN_HOST_ATTR,
  HIDDEN_ATTR,
  isMovarOwnedMutation,
  isMovarOwnedNode,
  LIVE_REGION_ATTR,
  REVEALED_ATTR,
  TOOLTIP_HOST_ATTR,
} from './movar-markers';

afterEach(() => {
  document.body.innerHTML = '';
});

/** A MutationRecord is structurally an object exposing `addedNodes`; the
 *  predicate only reads that, so a minimal stand-in is faithful and avoids
 *  the microtask timing of a real MutationObserver. */
function record(added: Node[]): MutationRecord {
  return { addedNodes: added as unknown as NodeList } as unknown as MutationRecord;
}

function el(attr?: string): HTMLElement {
  const node = document.createElement('div');
  if (attr !== undefined) node.setAttribute(attr, '');
  return node;
}

describe('isMovarOwnedNode', () => {
  it.each([
    ['curtain host', CURTAIN_HOST_ATTR],
    ['tooltip host', TOOLTIP_HOST_ATTR],
    ['live region', LIVE_REGION_ATTR],
  ])('treats a %s as Movar-owned', (_label, attr) => {
    expect(isMovarOwnedNode(el(attr))).toBe(true);
  });

  it.each([
    ['hard-hidden card', HIDDEN_ATTR],
    ['blurred card', CONTENT_BLURRED_ATTR],
    ['revealed node', REVEALED_ATTR],
    ['checked sentinel', CONTENT_CHECKED_ATTR],
    ['page with a capability gap', CAPABILITY_GAP_ATTR],
  ])("treats a %s as the site's: Movar only stamped it", (_label, attr) => {
    expect(isMovarOwnedNode(el(attr))).toBe(false);
  });

  it('treats a node nested inside a Movar element as owned', () => {
    const host = el(CURTAIN_HOST_ATTR);
    const inner = el();
    host.append(inner);
    expect(isMovarOwnedNode(inner)).toBe(true);
  });

  it('treats a plain page element as not owned', () => {
    expect(isMovarOwnedNode(el())).toBe(false);
  });

  it('treats a bare text node as not owned (a genuine page addition)', () => {
    expect(isMovarOwnedNode(document.createTextNode('hello'))).toBe(false);
  });
});

describe('isMovarOwnedMutation', () => {
  it.each([HIDDEN_ATTR, CONTENT_BLURRED_ATTR, REVEALED_ATTR, CONTENT_CHECKED_ATTR])(
    'is false for what the site adds inside an element stamped %s',
    (stamp) => {
      const card = el(stamp);
      const streamed = el();
      card.append(streamed);
      expect(isMovarOwnedMutation([record([streamed])])).toBe(false);
    },
  );

  it.each([HIDDEN_ATTR, CONTENT_BLURRED_ATTR, REVEALED_ATTR, CONTENT_CHECKED_ATTR])(
    'is false when the site puts an element stamped %s back on the page',
    (stamp) => {
      expect(isMovarOwnedMutation([record([el(stamp)])])).toBe(false);
    },
  );

  it('is true for the live region and the text it announces', () => {
    const region = el(LIVE_REGION_ATTR);
    region.textContent = 'Movar hid content';
    expect(isMovarOwnedMutation([record([region]), record([region.firstChild!])])).toBe(true);
  });

  it('is true for a separator span Movar put in place of a text node', () => {
    const span = el();
    span.dataset['movarKind'] = 'text-divider';
    expect(isMovarOwnedMutation([record([span])])).toBe(true);
  });

  it('is true when every added node is Movar-owned', () => {
    expect(isMovarOwnedMutation([record([el(CURTAIN_HOST_ATTR), el(TOOLTIP_HOST_ATTR)])])).toBe(
      true,
    );
  });

  it('is false when any record adds a genuine page node', () => {
    expect(isMovarOwnedMutation([record([el(CURTAIN_HOST_ATTR)]), record([el()])])).toBe(false);
  });

  it('is false for a single record mixing Movar and page nodes', () => {
    expect(isMovarOwnedMutation([record([el(TOOLTIP_HOST_ATTR), el()])])).toBe(false);
  });

  it('treats a pure removal (no added nodes) as not a page change', () => {
    // `[].every` is vacuously true: a record that only removes nodes doesn't
    // add blockable content, so it must not re-arm the apply loop.
    expect(isMovarOwnedMutation([record([])])).toBe(true);
  });
});
