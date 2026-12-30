import { isXHost } from '@movar/host-match';
import type { SiteModel } from '../types';

// Content model only: X has no redirect rule. Curtain-only, because collapsing a
// post makes the feed load more to replace it (matches the extractor's nodes).
export const xModel: SiteModel = {
  chunk: 'models/x.js',
  matches: isXHost,
  curtainOnly: true,
};
