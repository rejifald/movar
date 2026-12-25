/**
 * Whether the collector kept only part of a page's list, which a rule must ask
 * before it concludes anything from an entry's **absence**.
 */

import type { CappedList, PageEvidence } from './evidence';
import type { InventorySource } from './inventory';

export function listWasCut(page: PageEvidence, list: CappedList): boolean {
  return page.document.listSampling?.[list] !== undefined;
}

const LIST_NAMES: Readonly<Record<CappedList, string>> = {
  links: 'links',
  langAttributes: 'lang attributes',
  alternates: 'hreflang alternates',
  pickerOptions: 'language picker entries',
  headDeclarations: 'head language declarations',
  headTexts: 'head text fields',
};

/** Why a rule that found nothing checked too little to pass, or `null`. */
export function cutListReason(
  pages: readonly PageEvidence[],
  lists: readonly CappedList[],
): string | null {
  const cut = lists.filter((list) => pages.some((page) => listWasCut(page, list)));
  if (cut.length === 0) return null;
  const names = cut.map((list) => LIST_NAMES[list]).join(', ');
  return `the collector kept only part of the ${names}, so not every entry was checked`;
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

/** The lists the language inventory is built from. */
export const INVENTORY_LISTS: readonly CappedList[] = [
  'alternates',
  'pickerOptions',
  'headDeclarations',
];

/** Was any list the language inventory is built from kept only in part? */
export function inventoryWasCut(page: PageEvidence): boolean {
  return INVENTORY_LISTS.some((list) => listWasCut(page, list));
}
