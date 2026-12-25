/**
 * Whether the collector kept only part of a page's list, which a rule must ask
 * before it concludes anything from an entry's **absence**.
 */

import type { CappedList, PageEvidence } from './evidence';
import type { InventorySource } from './inventory';

export function listWasCut(page: PageEvidence, list: CappedList): boolean {
  return page.document.listSampling?.[list] !== undefined;
}

/** Which collected list each inventory source is read from. */
const LIST_OF_SOURCE: Readonly<Record<InventorySource, CappedList | null>> = {
  link: 'alternates',
  header: 'alternates',
  sitemap: null,
  picker: 'pickerOptions',
  'og-locale': 'headDeclarations',
};

export function sourceWasCut(page: PageEvidence, source: InventorySource): boolean {
  const list = LIST_OF_SOURCE[source];
  return list !== null && listWasCut(page, list);
}

/** Was any list the language inventory is built from kept only in part? */
export function inventoryWasCut(page: PageEvidence): boolean {
  return Object.values(LIST_OF_SOURCE).some((list) => list !== null && listWasCut(page, list));
}
