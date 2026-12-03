import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing';

import { canRequestSiteAccess, readSiteAccess, requestSiteAccess } from './site-access';

/** fakeBrowser's `permissions.*` throw "not implemented"; each test installs the
 *  answer it needs. */
type PermissionsFn = (p: { origins: string[] }) => Promise<boolean>;
const permissions = browser.permissions as unknown as {
  contains: PermissionsFn | undefined;
  request: PermissionsFn | undefined;
};
let original: { contains: PermissionsFn | undefined; request: PermissionsFn | undefined };

beforeEach(() => {
  fakeBrowser.reset();
  original = { contains: permissions.contains, request: permissions.request };
});

afterEach(() => {
  permissions.contains = original.contains;
  permissions.request = original.request;
  vi.unstubAllEnvs();
});

describe('readSiteAccess', () => {
  it('asks about the tab origin when its URL is readable', async () => {
    const contains = vi.fn<PermissionsFn>().mockResolvedValue(true);
    permissions.contains = contains;

    await expect(readSiteAccess('https://prom.ua/ua/search?q=1')).resolves.toBe('granted');
    expect(contains).toHaveBeenCalledWith({ origins: ['https://prom.ua/*'] });
  });

  it('asks about every site when the URL is unreadable', async () => {
    vi.stubEnv('BROWSER', 'firefox');
    const contains = vi.fn<PermissionsFn>().mockResolvedValue(false);
    permissions.contains = contains;

    await expect(readSiteAccess(null)).resolves.toBe('missing');
    expect(contains).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
  });

  it('is unknown for an unreadable URL on Chromium, where no grant can help', async () => {
    vi.stubEnv('BROWSER', 'chrome');
    const contains = vi.fn<PermissionsFn>().mockResolvedValue(false);
    permissions.contains = contains;

    await expect(readSiteAccess(null)).resolves.toBe('unknown');
    expect(contains).not.toHaveBeenCalled();
  });

  it('is unknown when the check throws — inconclusive, never "missing"', async () => {
    permissions.contains = vi.fn<PermissionsFn>().mockRejectedValue(new Error('boom'));
    await expect(readSiteAccess('https://example.com/')).resolves.toBe('unknown');
  });

  it('is unknown when the API is absent (static preview)', async () => {
    permissions.contains = undefined;
    await expect(readSiteAccess('https://example.com/')).resolves.toBe('unknown');
  });
});

describe('requestSiteAccess', () => {
  it('requests every site and reports the grant', async () => {
    const request = vi.fn<PermissionsFn>().mockResolvedValue(true);
    permissions.request = request;

    await expect(requestSiteAccess()).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
  });

  it('reports false when the user declines or the call throws', async () => {
    permissions.request = vi.fn<PermissionsFn>().mockResolvedValue(false);
    await expect(requestSiteAccess()).resolves.toBe(false);

    permissions.request = vi.fn<PermissionsFn>().mockRejectedValue(new Error('no gesture'));
    await expect(requestSiteAccess()).resolves.toBe(false);
  });

  it('reports false when there is no request API', async () => {
    permissions.request = undefined;
    await expect(requestSiteAccess()).resolves.toBe(false);
  });
});

describe('canRequestSiteAccess', () => {
  it('is true where the browser exposes permissions.request', () => {
    permissions.request = vi.fn<PermissionsFn>();
    expect(canRequestSiteAccess()).toBe(true);
  });

  it('is false without permissions.request', () => {
    permissions.request = undefined;
    expect(canRequestSiteAccess()).toBe(false);
  });

  it('is false on the Safari build, which grants access only in Safari settings', () => {
    permissions.request = vi.fn<PermissionsFn>();
    vi.stubEnv('BROWSER', 'safari');
    expect(canRequestSiteAccess()).toBe(false);
  });
});
