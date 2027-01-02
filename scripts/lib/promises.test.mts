#!/usr/bin/env node
/**
 * Unit test for the extracted promise-verification module (#126).
 *
 * The repo has no vitest project that globs the root `scripts/` dir, so this is
 * a self-contained assertion runner (same pattern as
 * scripts/check-action-pins.test.mts). It checks the live tree's four promises
 * all hold, and that the two source scanners — the cores of the network-silence
 * and non-commercial promises — REPORT a planted violation rather than passing
 * it.
 *
 * Run: tsx scripts/lib/promises.test.mts   (also `pnpm test:promises`)
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  collectPromises,
  scanForCommercialHosts,
  scanForEgress,
  scanForMonetization,
  scanForUninstallHook,
} from './promises.mts';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Load the marketing strings via tsx's loader (the live values).
const marketing = (await import(
  pathToFileURL(nodePath.resolve(repoRoot, 'apps/marketing/src/i18n.ts')).href
)) as {
  strings?: Record<string, { transparency?: { heading?: string; caveat?: string } }>;
};
const inputs = { marketingEn: (marketing.strings?.['en'] ?? {}) as Record<string, unknown> };
let failed = 0;
const ok = (label: string): void => {
  console.log(`  ✓ ${label}`);
};
const bad = (label: string): void => {
  console.error(`  ✗ ${label}`);
  failed += 1;
};

console.log('==> promise-verification module unit test (#126)');

// 1. All four promises hold on the live tree.
const promises = collectPromises(repoRoot, inputs);
if (promises.length === 4) ok('collectPromises returns the four promises');
else bad(`expected 4 promises, got ${promises.length}`);
for (const p of promises) {
  if (p.kept) ok(`promise kept: ${p.claim}`);
  else bad(`promise BROKEN on the live tree: ${p.claim} — ${p.detail}`);
}

// 2. The egress scanner is clean on the real extension source.
const liveEgress = scanForEgress(repoRoot);
if (liveEgress.length === 0) ok('scanForEgress finds no egress in the live extension source');
else bad(`scanForEgress unexpectedly flagged: ${liveEgress.join(', ')}`);

// 3. A planted egress call IS reported (the broken-invariant case).
const fixture = mkdtempSync(nodePath.resolve(tmpdir(), 'movar-promises-'));
try {
  const srcDir = nodePath.resolve(fixture, 'apps', 'extension', 'src');
  mkdirSync(srcDir, { recursive: true });
  writeFileSync(
    nodePath.resolve(srcDir, 'leak.ts'),
    'export const x = await fetch("https://evil.example");\n',
  );
  const hits = scanForEgress(fixture);
  if (hits.some((h) => h.endsWith('leak.ts:1'))) {
    ok('scanForEgress REPORTS a planted fetch() egress call');
  } else {
    bad(`scanForEgress missed the planted egress call (got ${JSON.stringify(hits)})`);
  }
  // …and skips test files, so the guard never trips on its own fixtures.
  writeFileSync(nodePath.resolve(srcDir, 'leak.test.ts'), 'const y = fetch("https://x");\n');
  const afterTest = scanForEgress(fixture);
  if (afterTest.length === 1) ok('scanForEgress ignores *.test.ts files');
  else bad(`scanForEgress should ignore the test file (got ${JSON.stringify(afterTest)})`);

  // Every way to reach the network counts, not only the direct call…
  const channels = [
    'const send = fetch;',
    "globalThis['fetch'](url);",
    'const { fetch: send } = globalThis;',
    'const Request = XMLHttpRequest;',
    'const beacon = navigator.sendBeacon.bind(navigator);',
    'new self.WebSocket(url);',
    'const Source = globalThis.EventSource;',
    'new WebTransport(url);',
    'new RTCPeerConnection(config);',
    'importScripts(url);',
    'fetchLater(url);',
    'new Image().src = url;',
    "const all = '*://*/*'; fetch(url); /* a comment */",
  ];
  writeFileSync(nodePath.resolve(srcDir, 'leak.ts'), `${channels.join('\n')}\n`);
  const caught = new Set(scanForEgress(fixture).map((hit) => Number(hit.split(':').at(-1))));
  const missed = channels.filter((_, i) => !caught.has(i + 1));
  if (missed.length === 0) ok('scanForEgress REPORTS aliased and less common network APIs');
  else bad(`scanForEgress missed: ${missed.join(' | ')}`);

  // …while prose about one, and a longer word, do not.
  writeFileSync(
    nodePath.resolve(srcDir, 'leak.ts'),
    '// no fetch here\n/* never a fetch,\n * nor a WebSocket */\nconst prefetch = { fetchPriority: 1 };\n',
  );
  const prose = scanForEgress(fixture);
  if (prose.length === 0) ok('scanForEgress ignores comments and longer words');
  else bad(`scanForEgress should ignore comments (got ${JSON.stringify(prose)})`);
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

// 3b. The uninstall hook: the one outbound navigation the extension arranges.
// `setUninstallURL` opens a page after Movar is gone, so `scanForEgress` cannot
// see it (no fetch, no socket) — and it is the single place a parameter could be
// added to report on someone at the moment they can no longer look. Live tree:
// exactly one call site, handed the audited builder.
const liveHook = scanForUninstallHook(repoRoot);
if (liveHook.calls.length === 1) ok('setUninstallURL has exactly one call site');
else bad(`expected 1 setUninstallURL call site, got ${JSON.stringify(liveHook.calls)}`);
if (liveHook.unsanctioned.length === 0) {
  ok("the live uninstall URL is built by @movar/brand's uninstallUrl()");
} else {
  bad(`uninstall URL built inline at: ${liveHook.unsanctioned.join(', ')}`);
}

const hookFixture = mkdtempSync(nodePath.resolve(tmpdir(), 'movar-uninstall-'));
try {
  const srcDir = nodePath.resolve(hookFixture, 'apps', 'extension', 'src');
  mkdirSync(srcDir, { recursive: true });

  // The regression this guard exists for: a hand-built URL that smuggles
  // something about the user into the one navigation nobody can inspect.
  writeFileSync(
    nodePath.resolve(srcDir, 'sneaky.ts'),
    'browser.runtime.setUninstallURL(`https://movar.fyi/uninstall?id=${installId}`);\n',
  );
  const sneaky = scanForUninstallHook(hookFixture);
  if (sneaky.unsanctioned.some((h) => h.endsWith('sneaky.ts:1'))) {
    ok('scanForUninstallHook REPORTS a hand-composed uninstall URL');
  } else {
    bad(`missed the planted inline uninstall URL (got ${JSON.stringify(sneaky)})`);
  }

  // The sanctioned shape passes, and the capability probe beside it — which
  // names the API without calling it — is not miscounted as a second call site.
  rmSync(nodePath.resolve(srcDir, 'sneaky.ts'));
  writeFileSync(
    nodePath.resolve(srcDir, 'ok.ts'),
    "if (typeof browser.runtime.setUninstallURL !== 'function') return;\n" +
      'await browser.runtime.setUninstallURL(uninstallUrl(locale, version));\n',
  );
  const clean = scanForUninstallHook(hookFixture);
  if (clean.unsanctioned.length === 0 && clean.calls.length === 1) {
    ok('the sanctioned call passes, and the typeof probe is not counted as a call');
  } else {
    bad(`sanctioned fixture misread (got ${JSON.stringify(clean)})`);
  }

  // The builder's own result is fine; anything appended to it is not.
  writeFileSync(
    nodePath.resolve(srcDir, 'ok.ts'),
    'await browser.runtime.setUninstallURL(uninstallUrl(locale, version) + `&id=${installId}`);\n',
  );
  const appended = scanForUninstallHook(hookFixture);
  if (appended.unsanctioned.length === 1) ok('data appended to uninstallUrl() is REPORTED');
  else bad(`missed data appended to uninstallUrl() (got ${JSON.stringify(appended)})`);
  rmSync(nodePath.resolve(srcDir, 'ok.ts'));

  // The extension bundles the workspace packages, so a call there counts too.
  const packageDir = nodePath.resolve(hookFixture, 'packages', 'settings', 'src');
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(
    nodePath.resolve(packageDir, 'hook.ts'),
    'browser.runtime.setUninstallURL(`https://movar.fyi/?id=${id}`);\n',
  );
  const inPackage = scanForUninstallHook(hookFixture);
  if (inPackage.unsanctioned.some((h) => h.endsWith('hook.ts:1'))) {
    ok('an uninstall URL set from a workspace package is REPORTED');
  } else {
    bad(`missed the uninstall URL in a package (got ${JSON.stringify(inPackage)})`);
  }
} finally {
  rmSync(hookFixture, { recursive: true, force: true });
}

// 4. The monetisation scanner is clean on the real workspace…
const liveMonetization = scanForMonetization(repoRoot);
if (liveMonetization.length === 0) {
  ok('scanForMonetization finds no paid dependency in the workspace');
} else {
  bad(`scanForMonetization unexpectedly flagged: ${liveMonetization.join(', ')}`);
}

// …REPORTS a planted one, and — the case that keeps the claim honest rather
// than merely strict — does NOT flag a donation platform. "Non-commercial"
// means Movar sells nothing, not that no one may ever chip in.
const moneyFixture = mkdtempSync(nodePath.resolve(tmpdir(), 'movar-monetization-'));
try {
  writeFileSync(
    nodePath.resolve(moneyFixture, 'package.json'),
    JSON.stringify({ name: 'movar', devDependencies: { 'ko-fi-widget': '^1.0.0' } }),
  );
  const appDir = nodePath.resolve(moneyFixture, 'apps', 'extension');
  mkdirSync(appDir, { recursive: true });
  writeFileSync(
    nodePath.resolve(appDir, 'package.json'),
    JSON.stringify({ name: '@movar/extension', dependencies: { '@stripe/stripe-js': '^4.0.0' } }),
  );
  const hits = scanForMonetization(moneyFixture);
  if (hits.some((h) => h.includes('@stripe/stripe-js'))) {
    ok('scanForMonetization REPORTS a planted payment dependency');
  } else {
    bad(`scanForMonetization missed the planted payment dep (got ${JSON.stringify(hits)})`);
  }
  if (hits.length === 1) ok('scanForMonetization ignores a donation dependency');
  else bad(`scanForMonetization should not flag the donation dep (got ${JSON.stringify(hits)})`);
} finally {
  rmSync(moneyFixture, { recursive: true, force: true });
}

// 5. The ad/checkout-host scanner: clean on the live tree, and REPORTS a
// planted ad tag on the marketing site — the surface no other promise covers.
const liveHosts = scanForCommercialHosts(repoRoot);
if (liveHosts.length === 0) ok('scanForCommercialHosts finds no ad/payment host in the live tree');
else bad(`scanForCommercialHosts unexpectedly flagged: ${liveHosts.join(', ')}`);

const hostFixture = mkdtempSync(nodePath.resolve(tmpdir(), 'movar-hosts-'));
try {
  const siteDir = nodePath.resolve(hostFixture, 'apps', 'marketing', 'src');
  mkdirSync(siteDir, { recursive: true });
  writeFileSync(
    nodePath.resolve(siteDir, 'Ads.astro'),
    '<script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>\n',
  );
  const hits = scanForCommercialHosts(hostFixture);
  if (hits.some((h) => h.endsWith('Ads.astro:1'))) {
    ok('scanForCommercialHosts REPORTS a planted ad tag on the site');
  } else {
    bad(`scanForCommercialHosts missed the planted ad tag (got ${JSON.stringify(hits)})`);
  }
} finally {
  rmSync(hostFixture, { recursive: true, force: true });
}

// 6. Transparency-page smoke: the page chrome (around the verbatim English
// proofs) exists in BOTH locales, so /transparency and /uk/transparency render.
for (const lc of ['en', 'uk'] as const) {
  const block = marketing.strings?.[lc]?.transparency;
  if (block?.heading && block.caveat) ok(`transparency page chrome present for locale: ${lc}`);
  else bad(`transparency strings missing/incomplete for locale: ${lc}`);
}

console.log(
  failed === 0 ? '\n✓ all promise-module checks passed' : `\n✗ ${failed} check(s) failed`,
);
process.exit(failed > 0 ? 1 : 0);
