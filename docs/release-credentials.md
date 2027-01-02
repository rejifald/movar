# Release credentials

Where to get the GitHub Actions secrets that
[`.github/workflows/release.yml`](../.github/workflows/release.yml) consumes.

Every secret belongs to a GitHub **environment**, never to the repository: a repository
secret is readable by a workflow on any branch. Set one at **Repo Settings → Environments →
the environment → Add environment secret**, or with `gh secret set <NAME> --env <environment>`.

| Environment        | A job gets its secrets                                       | Secrets                                                                    |
| ------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `production`       | after an approval                                            | `AMO_*`, `CWS_*`, `EDGE_*`, `APPLE_*`                                      |
| `store-unattended` | without an approval, on `main` or an `extension-v*` tag only | `AMO_*`, `APPLE_ASC_KEY_ID`, `APPLE_ASC_ISSUER_ID`, `APPLE_ASC_API_KEY_P8` |
| `marketing-site`   | without an approval, on `main` only                          | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`                            |

`store-unattended` serves the jobs that must not wait for a person: `submit-safari` in
release.yml, and the read-only `plan` of `safari-submit.yml` and `amo-notes.yml`. Its
secrets are copies of `production`'s, so rotate both together.

The environments and the branches and tags they accept are in
[`.github/settings/environments.json`](../.github/settings/environments.json).
`pnpm check:release-governance` fails when a job reads a secret outside them. It cannot see
where a value is stored; `gh secret list` shows what is still at the repository level, and
that list should be empty.

The release workflow is gated per-store: each store job logs a warning and
skips if its secrets are missing, so you can wire one store at a time
without breaking the others.

## Firefox AMO — `AMO_JWT_ISSUER`, `AMO_JWT_SECRET`

1. Sign in at https://addons.mozilla.org/developers/.
2. Open https://addons.mozilla.org/developers/addon/api/key/ and click
   **Generate new credentials**.
3. Copy **JWT issuer** → `AMO_JWT_ISSUER`.
4. Copy **JWT secret** → `AMO_JWT_SECRET` (shown once — copy it now).

**Prerequisite:** the Movar listing must already exist on AMO. The first
submission (v1.0.0) has to go through the AMO web form because that's
when listing metadata (description, screenshots, support email, category)
gets attached to the add-on GUID. Subsequent versions use the API.

## Chrome Web Store — `CWS_*`

The release workflow's Chrome step talks to Google's Chrome Web Store API
**V2** directly via [`scripts/cws-publish.mjs`](../scripts/cws-publish.mjs)
— zero npm dependencies, so the service-account key never touches a
third-party package, even in CI. Auth is a **service account** (no user
OAuth, no browser consent, no expiring refresh token): the script signs a
JWT with the key and exchanges it for a 1-hour access token.

| Secret                    | Where to get it                                                    |
| ------------------------- | ------------------------------------------------------------------ |
| `CWS_EXTENSION_ID`        | Developer Dashboard → your item → URL contains the 32-char item ID |
| `CWS_PUBLISHER_ID`        | Developer Dashboard → Account → publisher ID                       |
| `CWS_SERVICE_ACCOUNT_KEY` | A service-account JSON key — full file contents (see below)        |

Service-account setup (one-time, ~5 min):

1. Enable the **Chrome Web Store API** at https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com.
2. Create a **service account** in the same project (Google Cloud Console →
   IAM & Admin → Service Accounts). It needs **no project roles** — access
   is granted by the dashboard step below, not by Cloud IAM.
3. Give it a **JSON key** (Keys → Add key → Create new key → JSON) and
   download the file. Store the whole file as `CWS_SERVICE_ACCOUNT_KEY`:

   ```sh
   gh secret set CWS_SERVICE_ACCOUNT_KEY --env production < service-account-key.json
   ```

4. In the **Chrome Web Store Developer Dashboard → Account**, add the
   service account's email address. Note: **only one service account per
   publisher** is allowed.

Item visibility (public vs trusted testers) and gradual rollout are set in
the dashboard — V2 has no `publishTarget` request field. To stage a release
instead of publishing immediately, set `PUBLISH_TYPE=STAGED_PUBLISH` (and
optionally `DEPLOY_PERCENTAGE`) in the workflow env for the Chrome step.

**Why V2 / service account:** the previous user-OAuth refresh token expired
every 7 days under a "Testing" consent screen (releases failed with
`invalid_grant`), and the v1.1 API is deprecated — Google sunsets it on
**15 October 2026**. A service account has no token to expire and runs
fully unattended.

**Prerequisite:** the Chrome listing must exist (paid: $5 one-time
developer fee). The first upload via the dashboard creates the item ID
you'll plug in as `CWS_EXTENSION_ID`.

## Edge Add-ons — `EDGE_*`

**Not set up yet:** the repo has no `EDGE_*` secret, so `release-edge` skips on a
green job and nothing has reached Edge from CI.

Edge Add-ons API v1.1 uses a static API-key flow: every request carries
`Authorization: ApiKey $EDGE_API_KEY` and `X-ClientID: $EDGE_CLIENT_ID`
headers. (v1 used a Microsoft Entra OAuth2 client-credentials flow with
a tenant ID and client secret; support for v1 ended on 2024-12-31, and
v1.1 is now the only supported version per
<https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/publish/api/using-addons-api>.)

| Secret            | Where to get it                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `EDGE_PRODUCT_ID` | Partner Center → your extension → Overview → "Product ID" (a UUID)                       |
| `EDGE_CLIENT_ID`  | Partner Center → your extension → Publish API → "Client ID" (issued with the API key)    |
| `EDGE_API_KEY`    | Same page → **Create API credentials** → "API key" (shown once — copy it before closing) |

Steps:

1. Open https://partner.microsoft.com/dashboard/microsoftedge.
2. Pick the Movar extension (or create it via the dashboard — first
   submission must be manual, like the others).
3. Left sidebar → **Publish API**.
4. If the page still shows the legacy v1 (OAuth2 / Azure AD) UI, click
   **Enable** next to "enable the new experience" to switch to v1.1.
5. Click **Create API credentials** to mint a Client ID and API key.
   Copy both: the API key is only shown once.
6. Copy each value into the matching `EDGE_*` secret of the `production` environment.

The API key has a finite lifetime (default 1–2 years). Renew it before
expiry; the workflow will start failing with a 401 the day after.
There is no tenant ID and no client secret in v1.1 — if you ever see a
`login.microsoftonline.com/.../oauth2/...` URL in Partner Center,
you're on the deprecated v1 UI and need to enable the new experience.

## Safari / App Store — `APPLE_*`

The [`release-safari`](../.github/workflows/release.yml) job (macOS runner)
uploads the iOS + macOS builds to App Store Connect and notarizes a Developer ID
`.dmg` for direct download. Full walkthrough — enrolment, App IDs, App Store
Connect app record, certs, and the API key — is in
[docs/safari-deploy.md](safari-deploy.md). The secrets it needs:

| Secret                               | Where to get it                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APPLE_TEAM_ID`                      | Apple Developer → Membership details → Team ID                                                                                                                                  |
| `APPLE_ASC_KEY_ID`                   | App Store Connect → Users and Access → Integrations → App Store Connect API → the key's **Key ID**                                                                              |
| `APPLE_ASC_ISSUER_ID`                | Same page → **Issuer ID** — a **UUID** at the top of the keys list. Not the Key ID and not the Team ID; pasting either 401s every call (this happened, and cost three releases) |
| `APPLE_ASC_API_KEY_P8`               | Same page → **Generate** → download the `.p8` (once), base64-encode it                                                                                                          |
| `APPLE_DIST_CERT_P12_BASE64`         | Apple **Distribution** cert exported from Keychain Access as `.p12`, base64-encoded                                                                                             |
| `APPLE_DIST_CERT_PASSWORD`           | password set when exporting that `.p12`                                                                                                                                         |
| `APPLE_DEVELOPER_ID_CERT_P12_BASE64` | **Developer ID Application** cert exported as `.p12`, base64-encoded                                                                                                            |
| `APPLE_DEVELOPER_ID_CERT_PASSWORD`   | password set when exporting that `.p12`                                                                                                                                         |
| `APPLE_INSTALLER_CERT_P12_BASE64`    | **Mac Installer Distribution** cert exported as `.p12`, base64-encoded — signs the macOS App Store `.pkg`, and is a _different_ certificate from Apple Distribution             |
| `APPLE_INSTALLER_CERT_PASSWORD`      | password set when exporting that `.p12`                                                                                                                                         |

**Prerequisite:** Apple Developer Program enrolment ($99/yr) and a hand-created
App Store Connect listing for `fyi.movar.safari` (iOS + macOS), same as the other
stores' first submission. Until the core secrets exist, the job skips with a
warning. Run
[safari-credentials-audit.yml](../.github/workflows/safari-credentials-audit.yml)
to check each one independently — it is read-only and reports a per-secret
verdict, which beats inferring a cause from a signing failure. To iterate locally,
use `pnpm --filter @movar/extension build:safari:app` (development-signed macOS
build — it needs a team, because the App Group entitlement is profile-restricted;
see [safari-deploy.md](./safari-deploy.md) § "Local build").

## Cutting a release

Versions and changelogs are managed by **Changesets**. Each behavior-changing PR
carries a changeset (`pnpm changeset`).

Cutting the release is one command plus one piece of writing, on a branch you
push and open a PR from yourself (no workflow opens it):

```sh
git checkout -b release/extension-v1.3.0
pnpm version:packages   # changeset version + scaffold release notes + format
```

That does three things:

1. bumps `apps/extension/package.json` and writes `CHANGELOG.md` — the
   **technical** record, developer voice, English only;
2. scaffolds an empty `## 1.3.0` block in
   [`apps/extension/store-assets/RELEASE-NOTES.md`](../apps/extension/store-assets/RELEASE-NOTES.md)
   with the new changelog section quoted inline;
3. reformats.

**Then write the release notes** — both locales, in the user's voice, distilled
from the quoted changelog. This is the one manual step, and it is not optional:
`pnpm check:release-notes` runs first in `verify:release` and fails the release
while either locale is empty. Those notes are what every human-facing surface
shows:

| Surface                 | Filled by                                           |
| ----------------------- | --------------------------------------------------- |
| App Store (iOS + macOS) | `release-safari` → `submit-safari`                  |
| Firefox listing         | `release-firefox` → `scripts/amo-release-notes.mjs` |
| movar.fyi/changelog     | built from the file at deploy time                  |
| GitHub Release body     | `prepare` fills it from the matching block          |

Chrome is the exception with nothing to fill: the Web Store exposes no
per-version release-notes field. Edge's submission `notes` is _reviewer_-facing
("Notes for certification"), so it gets the CHANGELOG section instead — the one
place developer voice is the right register.

The same PR also bumps Safari's `MARKETING_VERSION` in
`apps/extension/safari/Movar/Movar.xcodeproj` (see
[docs/safari-deploy.md](safari-deploy.md)). Merge it.

Then check that GitHub's settings still match the repo, above all the `production`
reviewers that gate every store job. Nothing else looks for drift: CI has no rights to
read these settings.

```sh
pnpm repo:settings check   # must exit 0; it prints each difference otherwise
```

Then tag and publish:

```sh
git tag extension-v1.3.0        # must equal apps/extension/package.json `version`
git push origin extension-v1.3.0
```

The `prepare` job hard-fails if `extension-v$VERSION` doesn't match the
`version` field in `apps/extension/package.json` — this prevents
publishing a build whose zip name disagrees with its manifest.

> **Update the roadmap as part of the cut.** A bare tag push does **not**
> submit to any store — only a _published_ GitHub Release on that tag does
> (`.github/workflows/release.yml` triggers on `release: [published]`). After
> the Release is published, update `docs/ROADMAP.md`'s "Last published" line and
> the "Where things stand" section to name the new version, so the roadmap never
> claims a store availability that has no published Release behind it. This is
> the step that drifted before: `package.json` was bumped to 1.1.0 without a
> matching tag/Release, while the roadmap already called v1.1.0 "published."

To test the workflow without publishing:

```
Actions → Release → Run workflow → dry_run: true
```

The `prepare` job runs (validate + build + artifact upload); the four
store jobs are skipped via the workflow's `if` guard.

### Safari (was local, now ships from CI)

Publishing the Release runs all four store jobs from CI (approve the
`production` gate below to let them submit).
**Safari was the exception, and no longer is.** Its `release-safari` job failed
at the archive step with a `401`, long recorded here as "headless provisioning
can't mint profiles". That was wrong: `APPLE_ASC_ISSUER_ID` simply wasn't a
UUID. Fixed 2026-08-11, together with manual signing, an Xcode floor, the
`Mac Installer Distribution` certificate and timestamp build numbers —
`safari-signing-rehearsal.yml` now passes `altool --validate-app` for **both**
the iOS `.ipa` and the macOS `.pkg`, so Safari ships from CI like every other
store.

The Xcode Organizer walkthrough in
[docs/safari-deploy.md § Local App Store submission](safari-deploy.md#local-app-store-submission-xcode-organizer)
is kept as a fallback for when CI is unavailable. Run the rehearsal before a
release whenever you have touched the wrapper, signing, provisioning, or
entitlements — it validates against App Store Connect without uploading.

## What a run sent to each store

A store job stays green when it skips for missing secrets. Read the store table in
the run's summary instead: the `release-summary` job lists each store as
submitted, or not and why, a macOS drop included.

## Required-approval gate: the `production` environment

Each of `release-firefox`, `release-chrome`, `release-edge`, and
`release-safari` declares `environment: production` in
[`.github/workflows/release.yml`](../.github/workflows/release.yml). This is
the active publish checkpoint: when a Release is published (or a dispatch runs
with `dry_run=false`), every store job parks as **Waiting** until a maintainer
approves the deployment. The `prepare` job is deliberately **not** in the
environment, so the build + validate + audit suite (and every dry-run) still
runs unattended — only the four submitting jobs pause. `release-assets`, which writes
the zips and the notes to the GitHub Release, does not pause either.

The manual **Safari signing rehearsal** and the **Store listing** workflow load the same
Apple keys, so their signing jobs wait for the same approval, and so does the **Safari
credentials audit**. Store listing also runs on
every published Release, so a release has one more approval to click: `build-mac`. No store
job waits for it. The run retakes the store screenshots and links a pull request with them,
which is too late for that release: `submit-safari` uploads the screenshots committed at
its tag. For new screenshots in the same release, run Store listing by hand on the
`release/**` branch and merge its pull request before you publish.

The protection only takes effect while the Environment has reviewers on GitHub. They
are recorded in
[`.github/settings/environments.json`](../.github/settings/environments.json), and the
owner applies that file with their own `gh` login:

```sh
pnpm repo:settings check         # does GitHub match the files?
pnpm repo:settings apply --yes   # make it match; creates the environment if it is missing
```

To add a reviewer, change the file in a PR and apply it after the merge, not in the
dashboard: the next `check` reports a dashboard edit as drift. How the files work:
[`.github/settings/README.md`](../.github/settings/README.md).

Tradeoff: every real release now needs a manual approval click per store. That
pause is intentional — it is the only point at which a human confirms "yes,
ship this" before AMO / CWS / Edge / the App Store see the upload. A solo
maintainer should expect it and not be surprised by the jobs sitting in
**Waiting**.
