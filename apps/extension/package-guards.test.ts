import { describe, expect, it } from 'vitest';
import {
  findEgress,
  findUninstallHooks,
  manifestAccessProblems,
  unpublishableBuild,
} from './package-guards';

describe('findEgress', () => {
  it.each([
    'fetch("https://example.test")',
    'let e=fetch;e(u)',
    'globalThis["fetch"](u)',
    'let{fetch:e}=globalThis',
    'new(0,self.WebSocket)(u)',
    'navigator.sendBeacon.call(navigator,u)',
    'let e=XMLHttpRequest',
    'new EventSource(u)',
    'new WebTransport(u)',
    'new webkitRTCPeerConnection(c)',
    'importScripts(u)',
    'new Image',
  ])('reports %s', (source) => {
    expect(findEgress(source)).toHaveLength(1);
  });

  it('passes the words React and the bundler emit', () => {
    expect(findEgress('L("dns-prefetch",l);a.fetchPriority="high";r.prefetch()')).toEqual([]);
  });
});

describe('findUninstallHooks', () => {
  it('counts a use, not the check that the browser has the API', () => {
    const own =
      'if(typeof r.runtime.setUninstallURL=="function")try{await r.runtime.setUninstallURL(u(a))}';
    expect(findUninstallHooks(own)).toHaveLength(1);
    expect(findUninstallHooks(`${own};let s=b.runtime.setUninstallURL;s(x)`)).toHaveLength(2);
  });
});

describe('manifestAccessProblems', () => {
  const store = { requiresHostAccess: false, nativeMessaging: false };
  const safari = { requiresHostAccess: true, nativeMessaging: true };
  const permissions = ['storage', 'declarativeNetRequest', 'alarms'];
  const documented = { permissions, optional_host_permissions: ['<all_urls>'] };

  it('passes what each store build asks for', () => {
    expect(manifestAccessProblems(documented, store)).toEqual([]);
    expect(
      manifestAccessProblems(
        { permissions: [...permissions, 'nativeMessaging'], host_permissions: ['<all_urls>'] },
        safari,
      ),
    ).toEqual([]);
  });

  it.each([
    ['one more permission', { ...documented, permissions: [...permissions, 'tabs'] }],
    ['an optional permission', { ...documented, optional_permissions: ['history'] }],
    ['a second host pattern', { ...documented, host_permissions: ['https://example.test/*'] }],
    ['access to every site at install', { permissions, host_permissions: ['<all_urls>'] }],
    ['a dropped permission', { ...documented, permissions: ['storage'] }],
  ])('reports %s', (_label, manifest) => {
    expect(manifestAccessProblems(manifest, store)).not.toEqual([]);
  });
});

describe('unpublishableBuild', () => {
  it('refuses the preview and the e2e build, and only those', () => {
    expect(unpublishableBuild({ MOVAR_PREVIEW: '1' })).toContain('MOVAR_PREVIEW=1');
    expect(unpublishableBuild({ MOVAR_E2E: '1' })).toContain('MOVAR_E2E=1');
    expect(unpublishableBuild({})).toBeUndefined();
    expect(unpublishableBuild({ MOVAR_E2E: '0' })).toBeUndefined();
  });
});
