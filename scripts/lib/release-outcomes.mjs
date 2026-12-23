// scripts/lib/release-outcomes.mjs
//
// What reached each store, worked out from release.yml's `needs` context. A
// store job finishes green when it skips for missing credentials, so only
// positive evidence reads as "submitted": a store job succeeded AND says it
// submitted. Safari's evidence is per platform: submit-safari records each
// platform's result even when another one fails the job. Zero dependencies: a
// release job runs this under bare `node`.

/** Stores whose job both uploads and submits: the job id and the table label. */
export const STORES = [
  { job: 'release-firefox', label: 'Firefox (AMO)' },
  { job: 'release-chrome', label: 'Chrome Web Store' },
  { job: 'release-edge', label: 'Edge Add-ons' },
];

/** Safari uploads in one job and submits for review in the next. */
export const SAFARI = {
  upload: 'release-safari',
  submit: 'submit-safari',
  platforms: [
    { id: 'IOS', label: 'App Store (iOS)' },
    { id: 'MAC_OS', label: 'App Store (macOS)' },
  ],
};

const SUBMITTED = '✅ submitted';
const SKIPPED = '⚠️ SKIPPED, not submitted';
const FAILED = '❌ FAILED, not submitted';
const NOT_RUN = '➖ NOT RUN, not submitted';
const UNCONFIRMED = '❓ NOT CONFIRMED';

const row = (store, outcome, detail = '') => ({ store, outcome, detail });

/** The row for a job that did not succeed, or null if it did. */
function unfinished(store, id, job) {
  const result = job?.result;
  if (result === 'success') return null;
  if (result === 'failure' || result === 'cancelled') {
    return row(
      store,
      FAILED,
      `\`${id}\` ended in ${result}; check its log for anything sent before it stopped`,
    );
  }
  return row(store, NOT_RUN, `\`${id}\` did not run (dry run, or an earlier job did not pass)`);
}

function storeRow({ job: id, label }, job) {
  const early = unfinished(label, id, job);
  if (early) return early;
  const outputs = job.outputs ?? {};
  if (outputs.submitted === 'true') return row(label, SUBMITTED);
  if (outputs.skip_reason) return row(label, SKIPPED, outputs.skip_reason);
  return row(label, UNCONFIRMED, `\`${id}\` passed without saying it submitted`);
}

function parseResults(json) {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safariRow({ id, label }, upload, submit) {
  const early = unfinished(label, SAFARI.upload, upload);
  if (early) return early;
  const outputs = upload.outputs ?? {};
  if (outputs.skip_reason) return row(label, SKIPPED, outputs.skip_reason);
  if (outputs.uploaded !== 'true') {
    return row(label, UNCONFIRMED, `\`${SAFARI.upload}\` passed without saying it uploaded`);
  }
  if (!(outputs.platforms ?? '').split(',').includes(id)) {
    const reason = id === 'MAC_OS' ? outputs.macos_skip_reason : '';
    return row(label, SKIPPED, reason || 'no build was uploaded for this platform');
  }

  // The platform's own result outranks the job's: one failing platform fails
  // the job, and the other may already be submitted.
  const result = parseResults(submit?.outputs?.results).find((r) => r.platform === id);
  if (result?.submitted) return row(label, SUBMITTED);
  if (result?.error) return row(label, FAILED, `uploaded to App Store Connect; ${result.error}`);
  if (result?.skipped) return row(label, SKIPPED, `uploaded; not submitted now: ${result.skipped}`);

  const unsubmitted = unfinished(label, SAFARI.submit, submit);
  if (unsubmitted) {
    return { ...unsubmitted, detail: `uploaded to App Store Connect; ${unsubmitted.detail}` };
  }
  return row(label, UNCONFIRMED, `\`${SAFARI.submit}\` passed without saying it submitted`);
}

/** @param {Record<string, {result?: string, outputs?: Record<string, string>}>} needs */
export function storeOutcomes(needs) {
  return [
    ...STORES.map((store) => storeRow(store, needs[store.job])),
    ...SAFARI.platforms.map((platform) =>
      safariRow(platform, needs[SAFARI.upload], needs[SAFARI.submit]),
    ),
  ];
}

const cell = (text) => text.replaceAll('|', String.raw`\|`).replaceAll(/\s+/g, ' ');

export function renderSummary(needs) {
  const rows = storeOutcomes(needs);
  const submitted = rows.filter((r) => r.outcome === SUBMITTED).length;
  return [
    `## Store outcomes: ${submitted} of ${rows.length} submitted`,
    '',
    '| Store | Outcome | Detail |',
    '| --- | --- | --- |',
    ...rows.map((r) => `| ${r.store} | ${r.outcome} | ${cell(r.detail)} |`),
    '',
  ].join('\n');
}
