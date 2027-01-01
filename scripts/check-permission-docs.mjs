#!/usr/bin/env node
/**
 * The access a store package asks for must be the access that
 * `deployment-checklist.md` § Permission justifications explains: that text is
 * pasted into the stores' permission forms.
 *
 * Reads one package's manifest on stdin, so the caller hands over the manifest of
 * the very zip it will upload:
 *
 *   unzip -p <zip> manifest.json | node scripts/check-permission-docs.mjs "chrome zip"
 *   node scripts/check-permission-docs.mjs --self-test   (`pnpm test:permission-docs`)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

const checklistPath = nodePath.resolve(import.meta.dirname, '..', 'deployment-checklist.md');

/** The permissions the checklist justifies: the code span that opens each bullet. */
function justified(checklist) {
  const section = checklist.split(/^## /m).find((part) => part.startsWith('Permission justif'));
  return [...(section ?? '').matchAll(/^- \*\*`([^`]+)`/gm)].map(([, name]) => name);
}

/** Every difference between a store manifest and the checklist, as a sentence. */
function accessProblems(manifest, checklist) {
  const asked = new Set(
    [
      'permissions',
      'optional_permissions',
      'host_permissions',
      'optional_host_permissions',
    ].flatMap((field) => manifest[field] ?? []),
  );
  const documented = new Set(justified(checklist));
  return [
    ...[...asked.difference(documented)].map((name) => `\`${name}\` has no justification`),
    ...[...documented.difference(asked)].map(
      (name) => `\`${name}\` is justified but not asked for`,
    ),
    // The checklist promises a prompt at run time on Chrome, Edge and Firefox.
    ...(manifest.host_permissions ?? []).map(
      (host) => `\`${host}\` is required at install, but the checklist calls it optional`,
    ),
  ];
}

function selfTest() {
  const checklist = [
    '## Permission justifications',
    '- **`storage`** — keeps `settings`.',
    '- **`<all_urls>` (host permission)** — every site.',
    '## Later',
    '- **`tabs`** — not in the section.',
  ].join('\n');
  const good = { permissions: ['storage'], optional_host_permissions: ['<all_urls>'] };
  assert.deepEqual(accessProblems(good, checklist), []);
  const bad = {
    'an unexplained permission': { ...good, permissions: ['storage', 'tabs'] },
    'an unexplained optional permission': { ...good, optional_permissions: ['history'] },
    'host access at install': { permissions: ['storage'], host_permissions: ['<all_urls>'] },
    'a stale justification': { ...good, permissions: [] },
  };
  for (const [label, manifest] of Object.entries(bad)) {
    assert.equal(accessProblems(manifest, checklist).length, 1, label);
  }
  assert.ok(justified(readFileSync(checklistPath, 'utf8')).includes('storage'), 'live checklist');
  console.log('✓ permission-docs self-test passed');
}

if (process.argv[2] === '--self-test') {
  selfTest();
} else {
  const label = process.argv[2] ?? 'package';
  const manifest = JSON.parse(readFileSync(0, 'utf8'));
  const problems = accessProblems(manifest, readFileSync(checklistPath, 'utf8'));
  if (problems.length > 0) {
    console.error(
      `✗ ${label}: the manifest and deployment-checklist.md § Permission justifications differ:\n` +
        problems.map((problem) => `  - ${problem}`).join('\n'),
    );
    process.exit(1);
  }
  console.log(`✓ ${label}: every permission is justified in deployment-checklist.md`);
}
