import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import type { CorrectionEvent } from '@movar/events';
import {
  EVENT_TTL_MS,
  MAX_EVENTS,
  SITE_SHARE,
  appendCorrectionEventsSerialized,
  getCorrectionEvents,
} from './events';

const NOW = Date.now();

function entries(domain: string, count: number, timestamp = NOW): CorrectionEvent[] {
  return Array.from({ length: count }, () => ({
    timestamp,
    domain,
    mechanism: 'redirect',
    fromLang: 'ru',
    toLang: 'uk',
  }));
}

async function held(suffix: string): Promise<number> {
  const log = await getCorrectionEvents();
  return log.filter((entry) => entry.domain.endsWith(suffix)).length;
}

beforeEach(() => {
  fakeBrowser.reset();
});

describe('a full log', () => {
  it('gives one site no more than its share of the others’ room', async () => {
    await appendCorrectionEventsSerialized(entries('quiet.example', MAX_EVENTS));
    await appendCorrectionEventsSerialized(entries('busy.example', SITE_SHARE * 2));
    expect(await held('quiet.example')).toBe(MAX_EVENTS - SITE_SHARE);
    expect(await held('busy.example')).toBe(SITE_SHARE);
  });

  it('counts every subdomain of a site towards one share', async () => {
    await appendCorrectionEventsSerialized(entries('quiet.example', MAX_EVENTS));
    for (const host of ['a', 'b', 'c', 'd']) {
      await appendCorrectionEventsSerialized(entries(`${host}.busy.example`, SITE_SHARE));
    }
    expect(await held('busy.example')).toBe(SITE_SHARE);
    // The entries keep the full hostname.
    expect(await held('d.busy.example')).toBe(SITE_SHARE);
  });

  it('records identical corrections one by one', async () => {
    await appendCorrectionEventsSerialized(entries('shop.example', 8));
    expect(await held('shop.example')).toBe(8);
  });

  it('leaves a single busy site the whole log', async () => {
    await appendCorrectionEventsSerialized(entries('busy.example', MAX_EVENTS + 1));
    expect(await held('busy.example')).toBe(MAX_EVENTS);
  });

  it('does not count expired entries towards a full log', async () => {
    const expired = NOW - EVENT_TTL_MS - 1000;
    await fakeBrowser.storage.local.set({
      'movar:events': [
        ...entries('old.example', MAX_EVENTS - SITE_SHARE, expired),
        ...entries('busy.example', SITE_SHARE),
      ],
    });
    await appendCorrectionEventsSerialized(entries('busy.example', 10));
    expect(await held('busy.example')).toBe(SITE_SHARE + 10);
  });
});
