import type { PageContentModel } from '@movar/page-content/types';
import { X_EXTRACTOR } from '@movar/page-content/x';

export function extract(root: ParentNode = document): PageContentModel {
  return X_EXTRACTOR.extract(root);
}
