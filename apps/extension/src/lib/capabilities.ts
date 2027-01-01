import type { MovarSettings } from '@movar/settings';
import type { ModelChunk } from '../sites/types';
import { findSiteModel } from '../sites/registry';

export type ConcealFeatureChunk = 'features/conceal.js';
export type CurtainUiFeatureChunk = 'features/curtain-ui.js';
export type { ModelChunk } from '../sites/types';
export type CapabilityChunk = ConcealFeatureChunk | CurtainUiFeatureChunk | ModelChunk;

export interface CapabilityNeeds {
  conceal: ConcealFeatureChunk | null;
  model: ModelChunk | null;
  presenter: CurtainUiFeatureChunk | null;
}

const CONCEAL_CHUNK: ConcealFeatureChunk = 'features/conceal.js';
const CURTAIN_UI_CHUNK: CurtainUiFeatureChunk = 'features/curtain-ui.js';

/** Resolve the deferred chunks a (host, settings) pair needs. The host model
 *  comes from the eager site registry; conceal is a pure settings gate, and the
 *  curtain presenter is too except on a curtain-only site. */
export function resolveNeeds(host: string, settings: MovarSettings): CapabilityNeeds {
  if (!settings.contentModification) {
    return { conceal: null, model: null, presenter: null };
  }
  const site = findSiteModel(host);
  const curtain = settings.concealMode === 'curtain' || site?.curtainOnly === true;
  return {
    conceal: CONCEAL_CHUNK,
    model: site?.chunk ?? null,
    presenter: curtain ? CURTAIN_UI_CHUNK : null,
  };
}

export function needsChunks(needs: CapabilityNeeds): readonly CapabilityChunk[] {
  return [needs.conceal, needs.model, needs.presenter].filter(
    (chunk): chunk is CapabilityChunk => chunk !== null,
  );
}
