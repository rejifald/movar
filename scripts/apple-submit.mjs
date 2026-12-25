#!/usr/bin/env node
// scripts/apple-submit.mjs
//
// Drive an App Store version from "build uploaded" to "submitted for review"
// through the App Store Connect API, for both iOS and macOS. Zero npm
// dependencies; Node 22 built-ins only.
//
// WHAT THIS REPLACES
//
// `altool --upload-app` only delivers a build. Everything after it — creating
// the version, attaching the build once it finishes processing, filling in
// "What's New" for every localization, uploading the screenshots, answering
// export compliance, and actually submitting — used to be hand-work in the App
// Store Connect UI, and docs/safari-deploy.md described it as such. The App
// Store Connect API covers all of it, so the pipeline no longer stops half way.
//
// Screenshots come from the committed PNGs under
// apps/extension/store-assets/screenshots/app-store/<display>/<locale>/ (see the
// README there and lib/asc-screenshots.mjs). Each localization's set for each
// display folder present is replaced to match them exactly; a set that already
// matches is left alone, and a display folder that does not exist is skipped.
//
// SAFETY MODEL — three levels, because this is the most irreversible thing in
// the repo. It follows the same ordering rule as release.yml: every reversible
// step runs first, the irreversible one is last and separately opted into.
//
//   DRY_RUN=1   Reads only. Resolves the app, build, version, localizations
//               and existing submissions, and prints exactly what it would do.
//               Touches nothing.
//   (default)   Performs the REVERSIBLE writes: create/reuse the version,
//               attach the build, set the release notes, replace the
//               screenshot sets (unless SCREENSHOTS=0), set export
//               compliance. All of it is editable in App Store Connect
//               afterwards, and none of it reaches a reviewer. Screenshots
//               are only ever written on an EDITABLE version — the same gate
//               the notes sit behind — and never in RESUME mode.
//   SUBMIT=1    Additionally submits for review. This is the point of no
//               return: a submitted version can be cancelled, but it has been
//               seen, and repeated submit/cancel cycles are visible to Apple.
//
// It is idempotent at every level: an existing editable version is reused
// rather than duplicated, and a version already in review is reported and
// skipped rather than resubmitted.
//
// Required env:
//   APPLE_ASC_KEY_ID / APPLE_ASC_ISSUER_ID / APPLE_ASC_API_KEY_P8
//   VERSION            marketing version to submit, e.g. 1.6.2
//
// Optional env:
//   BUNDLE_ID          default fyi.movar.safari
//   BUILD_NUMBER       CFBundleVersion to attach; default = newest processed
//                      build for VERSION on that platform
//   PLATFORMS          comma-separated; default IOS,MAC_OS
//   RELEASE_NOTES_PATH     default apps/extension/store-assets/RELEASE-NOTES.md
//   BUILD_TIMEOUT_MIN  how long to wait for Apple to finish processing the
//                      upload; default 45
//   SCREENSHOTS        set to 0 to leave the App Store screenshots untouched
//   SCREENSHOTS_PATH   default apps/extension/store-assets/screenshots/app-store

import { appendFileSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientFromEnv, request, requireOk } from './lib/asc-api.mjs';
import { discoverScreenshots, localeFolder, replaceScreenshotSet } from './lib/asc-screenshots.mjs';
import {
  openSubmissionDecision,
  resumeDecision,
  stagedVersionIds,
  submitForReview,
} from './lib/review-resume.mjs';
import { parseReleaseNotes, noteForLocale, withChangelogLink } from './lib/release-notes.mjs';
import { versionsToAnnounce, composeNote } from './lib/release-span.mjs';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const env = (name, fallback = '') => (process.env[name] ?? '').trim() || fallback;

const DRY_RUN = env('DRY_RUN') === '1';
const SUBMIT = env('SUBMIT') === '1';
/** Resume mode: finish a submission that was staged but never submitted,
 *  because the final PATCH failed on Apple's side. See lib/review-resume.mjs
 *  for what that state is and why the normal path cannot get out of it. */
const RESUME = env('RESUME') === '1';
/** On by default; `SCREENSHOTS=0` leaves the listing's screenshots as they are. */
const SCREENSHOTS = env('SCREENSHOTS') !== '0';

/**
 * App Store version states that still accept edits. Anything else means the
 * version is with Apple (or already live) and must not be touched — trying to
 * would either error or, worse, silently pull a live listing back into review.
 */
const EDITABLE_STATES = new Set([
  'PREPARE_FOR_SUBMISSION',
  'DEVELOPER_REJECTED',
  'REJECTED',
  'METADATA_REJECTED',
  'INVALID_BINARY',
  'WAITING_FOR_EXPORT_COMPLIANCE',
]);

/** States meaning "already with Apple" — submitting again is wrong, not idempotent. */
const IN_FLIGHT_STATES = new Set([
  'WAITING_FOR_REVIEW',
  'IN_REVIEW',
  'PENDING_DEVELOPER_RELEASE',
  'PENDING_APPLE_RELEASE',
  'PROCESSING_FOR_APP_STORE',
  'READY_FOR_SALE',
]);

/** States meaning the version GOT to Apple, for deciding which notes this
 *  submission still has to carry. IN_FLIGHT_STATES plus the resting state an
 *  older version ends in once a newer one replaces it — a version that shipped
 *  and was superseded still reached its readers, so its notes are spent.
 *  Mirrors check-store-parity.mjs's REACHED_APPLE, copied rather than imported
 *  because that file runs `process.exit(await main())` at import. */
const REACHED_APPLE = new Set([...IN_FLIGHT_STATES, 'REPLACED_WITH_NEW_VERSION']);

/** Submission states worth looking at — anything not yet finished with. */
const OPEN_SUBMISSION_STATES = 'READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES';

const log = (msg) => console.log(msg);
const step = (msg) => console.log(`\n▸ ${msg}`);

/** A write that respects DRY_RUN. Returns null when skipped. */
async function write(token, description, path, options) {
  if (DRY_RUN) {
    log(`  [dry-run] would ${description}`);
    return null;
  }
  const body = await requireOk(token, path, options);
  log(`  ${description}`);
  return body;
}

/** The irreversible write, read back when Apple answers it with an error. */
async function submit(token, description, submissionId) {
  if (DRY_RUN) {
    log(`  [dry-run] would ${description}`);
    return;
  }
  const { recovered } = await submitForReview(
    (path, options) => request(token, path, options),
    submissionId,
  );
  if (recovered) log(`  ⚠ ${recovered}`);
  log(`  ${description}`);
}

/**
 * The I/O the screenshot sync needs: ASC reads with this token, raw uploads to
 * Apple's pre-signed blob URLs (which take no JWT), and the poll delay.
 */
const screenshotApi = (token) => ({
  request: (path, options) => request(token, path, options),
  upload: async (url, { method, headers, body }) => {
    try {
      const res = await fetch(url, { method, headers, body });
      return { status: res.status };
    } catch {
      return { status: 0 };
    }
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
});

/** Wait for Apple to finish processing an uploaded build. */
async function waitForBuild(token, appId, platform, version, buildNumber, timeoutMin) {
  const deadline = Date.now() + timeoutMin * 60_000;
  let reported = null;
  for (;;) {
    const query = new URLSearchParams({
      'filter[app]': appId,
      'filter[preReleaseVersion.platform]': platform,
      'filter[preReleaseVersion.version]': version,
      sort: '-uploadedDate',
      limit: '20',
      include: 'preReleaseVersion',
    });
    if (buildNumber) query.set('filter[version]', buildNumber);

    const res = await request(token, `/v1/builds?${query}`);
    if (res.status !== 200) {
      throw new Error(`listing builds failed: ${res.status} ${res.detail}`);
    }
    const builds = res.body?.data ?? [];
    const valid = builds.find((b) => b.attributes?.processingState === 'VALID');
    if (valid) return valid;

    const states = builds.map((b) => `${b.attributes?.version}:${b.attributes?.processingState}`);
    const summary = states.length > 0 ? states.join(', ') : 'no builds yet';
    if (summary !== reported) {
      log(`  waiting for processing — ${summary}`);
      reported = summary;
    }

    const failed = builds.find((b) => b.attributes?.processingState === 'FAILED');
    if (failed) {
      throw new Error(
        `build ${failed.attributes.version} FAILED processing at Apple — it cannot be submitted; check App Store Connect for the reason`,
      );
    }
    if (Date.now() > deadline) {
      throw new Error(
        `build did not finish processing within ${timeoutMin} min (last seen: ${summary}). Processing sometimes takes longer; re-run this step, the upload is already done.`,
      );
    }
    if (DRY_RUN) {
      log('  [dry-run] not waiting for processing');
      return null;
    }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

/**
 * Answer export compliance once, tolerating the fact that Apple refuses to let
 * it be answered twice.
 */
async function declareExportCompliance(token, build) {
  const current = build.attributes?.usesNonExemptEncryption;
  if (current === false || current === true) {
    log(`  export compliance already answered (usesNonExemptEncryption=${current})`);
    return;
  }
  if (DRY_RUN) {
    log('  [dry-run] would declare no non-exempt encryption');
    return;
  }
  const res = await request(token, `/v1/builds/${build.id}`, {
    method: 'PATCH',
    body: {
      data: { type: 'builds', id: build.id, attributes: { usesNonExemptEncryption: false } },
    },
  });
  if (res.status >= 200 && res.status < 300) {
    log('  declare no non-exempt encryption');
    return;
  }
  if (res.status === 409 && /already set/i.test(res.detail)) {
    log('  export compliance was already answered on this build');
    return;
  }
  throw new Error(`declaring export compliance failed: ${res.status} ${res.detail}`);
}

async function submitPlatform(
  token,
  { appId, platform, version, allNotes, buildNumber, timeoutMin, screenshots },
) {
  step(`${platform} — ${version}`);

  // --- the build -----------------------------------------------------------
  const build = await waitForBuild(token, appId, platform, version, buildNumber, timeoutMin);
  if (build) log(`  build ${build.attributes.version} is processed (VALID)`);
  else if (!DRY_RUN) throw new Error('no processed build');

  // --- the version ---------------------------------------------------------
  const existing = await requireOk(
    token,
    `/v1/apps/${appId}/appStoreVersions?${new URLSearchParams({
      'filter[platform]': platform,
      'filter[versionString]': version,
      limit: '10',
    })}`,
  );
  let versionRecord = (existing.data ?? [])[0];

  if (versionRecord) {
    const state = versionRecord.attributes?.appStoreState ?? versionRecord.attributes?.state;
    if (IN_FLIGHT_STATES.has(state)) {
      log(`  version ${version} is already ${state} — nothing to do, leaving it alone.`);
      return { platform, skipped: state };
    }
    if (state === 'READY_FOR_REVIEW') {
      // Staged but never submitted — the shape a failed final PATCH leaves.
      // Reported, not thrown: `apply` declares `needs: plan`, so a plan run
      // that died here would make `mode=resume` unreachable exactly when it is
      // the only thing that helps. Editing is still refused; resume submits.
      log(`  ${version} is staged but NOT submitted — run mode=resume to finish it.`);
      return { platform, skipped: 'staged, awaiting resume' };
    }
    if (!EDITABLE_STATES.has(state)) {
      throw new Error(`version ${version} is in state ${state}, which this script will not edit`);
    }
    log(`  reusing existing version record (${state})`);
  } else {
    const created = await write(token, `create version ${version}`, '/v1/appStoreVersions', {
      method: 'POST',
      body: {
        data: {
          type: 'appStoreVersions',
          attributes: { platform, versionString: version },
          relationships: { app: { data: { type: 'apps', id: appId } } },
        },
      },
    });
    versionRecord = created?.data;
    if (!versionRecord) return { platform, skipped: 'dry-run' };
  }

  // --- attach the build ----------------------------------------------------
  if (build) {
    await write(
      token,
      `attach build ${build.attributes.version}`,
      `/v1/appStoreVersions/${versionRecord.id}/relationships/build`,
      { method: 'PATCH', body: { data: { type: 'builds', id: build.id } } },
    );

    // Export compliance. Answering it is what stops the version sitting in
    // WAITING_FOR_EXPORT_COMPLIANCE forever. Movar ships no encryption of its
    // own beyond standard HTTPS, which is exempt.
    //
    // Apple treats this as write-once: re-sending it returns
    // `409 ENTITY_ERROR.ATTRIBUTE.INVALID: You cannot update when the value is
    // already set`. The value is often already there — the build carries
    // ITSAppUsesNonExemptEncryption from its Info.plist — so a rerun of this
    // otherwise-idempotent script would die on a build that is already fine.
    // Skip when it is set, and still tolerate the 409 in case the list
    // response omitted the attribute.
    await declareExportCompliance(token, build);
  }

  // --- which versions' notes this submission owes --------------------------
  // The App Store shows ONE version's "What's New", so a release that never
  // reached it takes its notes down with it — v1.7.0 and v1.9.0 both did. Ask
  // Apple what it actually has on THIS platform (iOS and macOS can disagree)
  // and carry every version since. See lib/release-span.mjs.
  const shipped = await request(
    token,
    `/v1/apps/${appId}/appStoreVersions?${new URLSearchParams({
      'filter[platform]': platform,
      limit: '50',
    })}`,
  );
  const reached =
    shipped.status === 200
      ? (shipped.body?.data ?? [])
          .filter((r) => REACHED_APPLE.has(r.attributes?.appStoreState ?? r.attributes?.state))
          .map((r) => r.attributes?.versionString)
          .filter(Boolean)
      : [];
  if (shipped.status !== 200) {
    // Not fatal: the span falls back to this version alone, which is what the
    // old behaviour was. Worth saying out loud, because a silent narrowing
    // here is a release its readers are never told about.
    log(
      `  ⚠ could not read this platform's version history (${shipped.status}) — announcing ${version} only`,
    );
  }
  const span = versionsToAnnounce(version, reached, [...allNotes.keys()]);
  log(
    span.length > 1
      ? `  announcing ${span.join(' + ')} — Apple never received ${span.slice(1).join(', ')}`
      : `  announcing ${version}`,
  );

  // --- release notes, per localization -------------------------------------
  const localizations = await requireOk(
    token,
    `/v1/appStoreVersions/${versionRecord.id}/appStoreVersionLocalizations?limit=50`,
  );
  const found = localizations.data ?? [];
  if (found.length === 0) log('  ⚠ version has no localizations yet');
  for (const localization of found) {
    const locale = localization.attributes?.locale;
    const note = noteForLocale(allNotes.get(version), locale);
    if (!note) {
      // Loud, because App Store Connect rejects a version whose localization
      // has no "What's New" — better to name the missing locale now than to
      // read it off a metadata rejection later.
      throw new Error(
        `no "What's New" written for locale ${locale}. Add a "### … (${locale.split('-')[0]})" block under "## ${version}" in RELEASE-NOTES.md.`,
      );
    }
    // Reserve the footer's own length before trimming: withChangelogLink
    // appends it AFTER this, so a composed note that exactly fills the cap
    // would overflow at Apple.
    const composed = composeNote(span, (v) => noteForLocale(allNotes.get(v), locale), {
      overhead: withChangelogLink('', locale, { format: 'text' }).length,
    });
    if (composed.dropped.length > 0) {
      log(
        `  ⚠ ${locale}: ${composed.dropped.join(', ')} dropped from the note — the field caps at 4000 characters`,
      );
    }
    // "What's New" is plain text — no markup, and the URL is not tappable on
    // the App Store — so the footer spells the address out in full.
    const whatsNew = withChangelogLink(composed.note, locale, { format: 'text' });
    await write(
      token,
      `set What's New for ${locale} (${composed.announced.join(' + ')})`,
      `/v1/appStoreVersionLocalizations/${localization.id}`,
      {
        method: 'PATCH',
        body: {
          data: {
            type: 'appStoreVersionLocalizations',
            id: localization.id,
            attributes: { whatsNew },
          },
        },
      },
    );

    // --- screenshots, same localization ------------------------------------
    // Only reached for an editable version (the gate above), so a live or
    // in-review listing is never touched.
    for (const display of screenshots.filter((d) => d.platform === platform)) {
      const files = display.locales.get(localeFolder(locale));
      if (!files) {
        log(
          `  ⚠ ${locale}: no ${display.folder} screenshots committed — leaving that set as it is`,
        );
        continue;
      }
      log(`  ${locale}: ${display.folder} (${files.length} screenshots)`);
      await replaceScreenshotSet({
        api: screenshotApi(token),
        write: (description, path, options) =>
          write(token, `${description} (${locale})`, path, options),
        log,
        localizationId: localization.id,
        displayType: display.displayType,
        files,
      });
    }
  }

  // ===== IRREVERSIBLE — kept last, and separately opted into ================
  if (!SUBMIT) {
    log('  ✔ prepared. Not submitted (set SUBMIT=1 to submit for review).');
    return { platform, prepared: true };
  }

  const open = await request(
    token,
    `/v1/reviewSubmissions?${new URLSearchParams({
      'filter[app]': appId,
      'filter[platform]': platform,
      'filter[state]': OPEN_SUBMISSION_STATES,
      limit: '10',
    })}`,
  );
  if (open.status < 200 || open.status >= 300) {
    throw new Error(`could not list review submissions: ${open.status} ${open.detail}`);
  }
  const openSubs = (open.body?.data ?? []).map((sub) => ({
    id: sub.id,
    state: sub.attributes?.state,
  }));
  const stagedBySubmission = new Map();
  for (const sub of openSubs.filter((x) => x.state === 'READY_FOR_REVIEW')) {
    const items = await request(token, `/v1/reviewSubmissions/${sub.id}/items?limit=50`);
    stagedBySubmission.set(
      sub.id,
      items.status >= 200 && items.status < 300 ? stagedVersionIds(items.body) : null,
    );
  }
  const plan = openSubmissionDecision({ submissions: openSubs, stagedBySubmission });
  if (plan.action === 'refuse') throw new Error(plan.reason);

  let submissionId;
  if (plan.action === 'reuse') {
    // An empty submission a previous run created before its item was rejected.
    log(`  reusing empty review submission ${plan.submissionId}`);
    submissionId = plan.submissionId;
  } else {
    const submission = await write(token, `create review submission`, '/v1/reviewSubmissions', {
      method: 'POST',
      body: {
        data: {
          type: 'reviewSubmissions',
          attributes: { platform },
          relationships: { app: { data: { type: 'apps', id: appId } } },
        },
      },
    });
    submissionId = submission?.data?.id;
  }
  if (DRY_RUN) return { platform, skipped: 'dry-run' };
  if (!submissionId) throw new Error('App Store Connect returned no review submission id');

  await write(token, 'add the version to the submission', '/v1/reviewSubmissionItems', {
    method: 'POST',
    body: {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: { data: { type: 'reviewSubmissions', id: submissionId } },
          appStoreVersion: { data: { type: 'appStoreVersions', id: versionRecord.id } },
        },
      },
    },
  });

  await submit(token, '🚀 SUBMIT FOR REVIEW', submissionId);

  return { platform, submitted: true };
}

/**
 * Finish a submission that was staged and never submitted.
 *
 * Only ever issues ONE write — the PATCH the failed run never landed. It does
 * not create a version, attach a build, touch "What's New", or create a
 * submission: all of that already succeeded, and redoing any of it is how a
 * recovery turns into a second incident. Every read feeds
 * {@link resumeDecision}, which fails closed on anything it cannot prove.
 */
async function resumePlatform(token, { appId, platform, version }) {
  step(`${platform} — resume ${version}`);

  const versions = await requireOk(
    token,
    `/v1/apps/${appId}/appStoreVersions?${new URLSearchParams({
      'filter[platform]': platform,
      'filter[versionString]': version,
      limit: '10',
    })}`,
  );
  const record = (versions.data ?? [])[0];
  if (!record) return { platform, error: `no version record for ${version} — nothing to resume` };
  const versionState = record.attributes?.appStoreState ?? record.attributes?.state ?? 'UNKNOWN';
  log(`  version ${version} is ${versionState}`);

  const open = await request(
    token,
    `/v1/reviewSubmissions?${new URLSearchParams({
      'filter[app]': appId,
      'filter[platform]': platform,
      'filter[state]': OPEN_SUBMISSION_STATES,
      limit: '10',
    })}`,
  );
  if (open.status < 200 || open.status >= 300) {
    return { platform, error: `could not list review submissions: ${open.status} ${open.detail}` };
  }
  const submissions = (open.body?.data ?? []).map((sub) => ({
    id: sub.id,
    state: sub.attributes?.state,
  }));
  for (const sub of submissions) log(`  submission ${sub.id} is ${sub.state}`);

  // Read what each unsubmitted submission stages, so the decision can prove the
  // one it picks holds THIS version. An unreadable response stays null and the
  // decision refuses — see stagedVersionIds.
  const stagedBySubmission = new Map();
  for (const sub of submissions.filter((x) => x.state === 'READY_FOR_REVIEW')) {
    const items = await request(token, `/v1/reviewSubmissions/${sub.id}/items?limit=50`);
    stagedBySubmission.set(
      sub.id,
      items.status >= 200 && items.status < 300 ? stagedVersionIds(items.body) : null,
    );
  }

  const decision = resumeDecision({
    versionState,
    versionId: record.id,
    submissions,
    stagedBySubmission,
  });
  if (decision.action === 'noop') {
    log(`  ${decision.reason}`);
    return { platform, skipped: decision.reason };
  }
  if (decision.action === 'refuse') return { platform, error: decision.reason };

  await submit(
    token,
    `🚀 SUBMIT FOR REVIEW (resumed submission ${decision.submissionId})`,
    decision.submissionId,
  );
  return DRY_RUN ? { platform, skipped: 'dry-run' } : { platform, submitted: true };
}

async function main() {
  const client = clientFromEnv();
  if (client.error) {
    console.error(`✗ App Store Connect credentials: ${client.error}`);
    process.exit(1);
  }
  const { token } = client;

  const version = env('VERSION');
  if (!version) {
    console.error('✗ VERSION is not set (the marketing version to submit, e.g. 1.6.2).');
    process.exit(1);
  }
  const bundleId = env('BUNDLE_ID', 'fyi.movar.safari');
  const platforms = env('PLATFORMS', 'IOS,MAC_OS')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const buildNumber = env('BUILD_NUMBER');
  const timeoutMin = Number(env('BUILD_TIMEOUT_MIN', '45'));
  const whatsNewPath = env('RELEASE_NOTES_PATH', 'apps/extension/store-assets/RELEASE-NOTES.md');

  log(
    `App Store submission — ${bundleId} ${version} [${platforms.join(', ')}]\n` +
      `mode: ${
        RESUME
          ? DRY_RUN
            ? 'RESUME (dry run — reads only)'
            : 'RESUME a staged submission (submits, prepares nothing)'
          : DRY_RUN
            ? 'DRY RUN (reads only)'
            : SUBMIT
              ? 'PREPARE + SUBMIT FOR REVIEW'
              : 'PREPARE ONLY (no submission)'
      }`,
  );

  const allNotes = parseReleaseNotes(
    readFileSync(nodePath.resolve(repoRoot, whatsNewPath), 'utf8'),
  );
  const targetNotes = allNotes.get(version);
  if (!targetNotes || targetNotes.size === 0) {
    console.error(
      `✗ No "## ${version}" block in ${whatsNewPath}. App Store Connect requires "What's New" for every localization on every version after the first.`,
    );
    process.exit(1);
  }
  log(`release notes: ${[...targetNotes.keys()].join(', ')}`);

  // Read and validate every screenshot before the first write, so a wrong-size
  // PNG fails the run up front instead of half way through a listing.
  let screenshots = [];
  if (SCREENSHOTS && !RESUME) {
    const screenshotsPath = env(
      'SCREENSHOTS_PATH',
      'apps/extension/store-assets/screenshots/app-store',
    );
    try {
      screenshots = discoverScreenshots(nodePath.resolve(repoRoot, screenshotsPath));
    } catch (error) {
      console.error(`✗ screenshots: ${error.message}`);
      process.exit(1);
    }
    log(
      screenshots.length > 0
        ? `screenshots: ${screenshots
            .map((d) => `${d.folder} [${[...d.locales.keys()].join(', ')}]`)
            .join('; ')}`
        : `screenshots: none committed under ${screenshotsPath} — sets left as they are`,
    );
  } else if (!RESUME) {
    log('screenshots: SCREENSHOTS=0 — sets left as they are');
  }

  const apps = await requireOk(
    token,
    `/v1/apps?${new URLSearchParams({ 'filter[bundleId]': bundleId, limit: '10' })}`,
  );
  const app = (apps.data ?? []).find((a) => a.attributes?.bundleId === bundleId);
  if (!app) {
    console.error(`✗ No app with bundle ID ${bundleId} is visible to this key.`);
    process.exit(1);
  }
  log(`app: ${app.attributes.name} (${app.id})`);

  // Platforms are isolated from one another. They fail for genuinely different
  // reasons — iOS's first-ever submission can lack listing metadata macOS has
  // had for releases — and letting the first failure abandon the rest would
  // mean an iOS metadata gap silently withholding a macOS release that was
  // ready. Collect every outcome, report them all, then fail if any did.
  const results = [];
  for (const platform of platforms) {
    try {
      results.push(
        RESUME
          ? await resumePlatform(token, { appId: app.id, platform, version })
          : await submitPlatform(token, {
              appId: app.id,
              platform,
              version,
              allNotes,
              buildNumber,
              timeoutMin,
              screenshots,
            }),
      );
    } catch (error) {
      console.error(`  ✗ ${platform}: ${error.message}`);
      results.push({ platform, error: error.message });
    }
  }

  step('Summary');
  for (const r of results) {
    const what = r.error
      ? `FAILED — ${r.error}`
      : r.submitted
        ? 'SUBMITTED FOR REVIEW'
        : r.prepared
          ? 'prepared, not submitted'
          : `skipped (${r.skipped})`;
    log(`  ${r.platform}: ${what}`);
  }

  // For release.yml's summary table: exit 0 alone does not mean "submitted".
  // Written before the failure exit below, so a partial run still reports.
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `results=${JSON.stringify(results)}\n`);
  }

  const failures = results.filter((r) => r.error);
  if (failures.length > 0) {
    console.error(
      `\n${failures.length} of ${results.length} platform(s) failed: ${failures.map((f) => f.platform).join(', ')}`,
    );
    process.exit(1);
  }
}

await main();
