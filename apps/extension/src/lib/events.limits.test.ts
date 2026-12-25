import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import type { CorrectionEvent } from '@movar/events';
import {
  DOMAIN_SHARE,
  MAX_EVENTS,
  REPEAT_WINDOW_MS,
  appendCorrectionEventsSerialized,
  getCorrectionEvents,
} from './events';

const NOW = Date.now();

function event(patch: Partial<CorrectionEvent> = {}): CorrectionEvent {
  return {
    timestamp: NOW,
    domain: 'example.com',
    mechanism: 'redirect',
    fromLang: 'ru',
    toLang: 'uk',
    ...patch,
  };
}

beforeEach(() => {
  fakeBrowser.reset();
});

describe('a repeated correction', () => {
  it('is logged once within the repeat window, within a batch and across batches', async () => {
    await appendCorrectionEventsSerialized([event(), event({ timestamp: NOW + 1 })]);
    await appendCorrectionEventsSerialized([event({ timestamp: NOW + REPEAT_WINDOW_MS - 1 })]);
    expect(await getCorrectionEvents()).toEqual([event()]);
  });

  it('is logged again once the window has passed', async () => {
    await appendCorrectionEventsSerialized([event()]);
    await appendCorrectionEventsSerialized([event({ timestamp: NOW + REPEAT_WINDOW_MS })]);
    expect(await getCorrectionEvents()).toHaveLength(2);
  });

  it('is kept when the domain, mechanism or either language differs', async () => {
    await appendCorrectionEventsSerialized([
      event(),
      event({ domain: 'other.example' }),
      event({ mechanism: 'cookie' }),
      event({ fromLang: 'be' }),
      event({ toLang: 'en' }),
    ]);
    expect(await getCorrectionEvents()).toHaveLength(5);
  });

  it('is kept for each hidden item', async () => {
    await appendCorrectionEventsSerialized([
      event({ mechanism: 'dom' }),
      event({ mechanism: 'dom' }),
    ]);
    expect(await getCorrectionEvents()).toHaveLength(2);
  });
});

// `dom` entries are counted one by one, so these are not repeats of each other.
function entries(domain: string, count: number): CorrectionEvent[] {
  return Array.from({ length: count }, () => event({ domain, mechanism: 'dom' }));
}

async function held(domain: string): Promise<number> {
  const log = await getCorrectionEvents();
  return log.filter((entry) => entry.domain === domain).length;
}

describe('a full log', () => {
  it('gives one domain no more than its share of the others’ room', async () => {
    await appendCorrectionEventsSerialized(entries('quiet.example', MAX_EVENTS));
    await appendCorrectionEventsSerialized(entries('busy.example', DOMAIN_SHARE * 2));
    expect(await held('quiet.example')).toBe(MAX_EVENTS - DOMAIN_SHARE);
    expect(await held('busy.example')).toBe(DOMAIN_SHARE);
  });

  it('leaves a single busy domain the whole log', async () => {
    await appendCorrectionEventsSerialized(entries('busy.example', MAX_EVENTS + 1));
    expect(await held('busy.example')).toBe(MAX_EVENTS);
  });
});
