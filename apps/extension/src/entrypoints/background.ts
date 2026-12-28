import { browser } from 'wxt/browser';
import type { Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { buildDeclaredClassifier, classifyBySnippet, getProfiles } from '@movar/lang-detect';
import { francEngine, francRung3Resolver, warmFranc } from '@movar/lang-detect/franc';
import { contentStringsEn } from '../lib/i18n/content-strings-en';
import { contentStringsUk } from '../lib/i18n/content-strings-uk';
import type { ContentStrings } from '../lib/i18n/content-strings';
import { resolveLocale } from '@movar/i18n';
import type { ResolvedLocale } from '@movar/i18n';
import { uninstallUrl } from '@movar/brand';
import {
  clearGoogleRedirectSuspension,
  releaseGoogleSearchRedirectRule,
  suspendGoogleSearchRedirectRule,
  syncAcceptLanguageRule,
  syncGoogleSearchRedirectRule,
} from '../lib/dnr';
import {
  clearDisabledUntilUpdateHosts,
  RESUME_ALARM,
  resume,
  resumeIfExpired,
  SNOOZE_ALARM,
  storeSnooze,
  sweepExpiredSnoozes,
} from '../lib/pause';
import { excludedHosts, onStandDownChange, readStandDown, standDownFor } from '../lib/stand-down';
import { getSettings, isSettingsChange, onSettingsChange } from '../lib/settings';
import {
  initialiseSettings,
  syncFromNative,
  syncToNative,
  updateSettings,
} from '../lib/settings-bootstrap';
import {
  forgetTab,
  initBadgeStyle,
  refreshActiveTabs,
  refreshTabById,
  refreshTabIcon,
} from '../lib/toolbar-icon';
import { handleCommand } from '../lib/commands';
import { createSerialQueue } from '../lib/serial-queue';
import { appendCorrectionEventsSerialized } from '../lib/events';
import type { MovarMessage, WriteReply } from '../lib/messaging';

/** One-shot alarm that clears the empty-SERP-retry suspension flag and
 *  re-installs the Google /search redirect rule after the retry suspended it.
 *  The retry only needs the rule down for its single lr-less navigation; this
 *  restores it ~30s later even if the tab closed mid-recovery or the SW slept
 *  (chrome.alarms survives suspension; a setTimeout would not). Each new
 *  suspension pushes the restore out, so the rule stays down through a run of
 *  failing searches and returns once they succeed. The flag must be cleared
 *  before the resync, or syncGoogleSearchRedirectRule would honor the still-set
 *  suspension and leave the rule down (#301). */
const RESTORE_GOOGLE_REDIRECT_ALARM = 'movar:restore-google-redirect';

/** Open the first-run onboarding page in a new tab. Swallows failures — a
 *  refused tab create must not break the install-time settings seed. */
async function openOnboarding(): Promise<void> {
  try {
    // WXT's typed getURL rejects HTML-entrypoint paths here; cast to the plain
    // signature, mirroring src/lib/capability-loader.ts.
    const runtime = browser.runtime as unknown as { getURL(path: string): string };
    await browser.tabs.create({ url: runtime.getURL('/onboarding.html') });
  } catch {
    // Tab creation can be refused; onboarding stays reachable, just not popped.
  }
}

/** Point the browser's uninstall hook at the site's exit page, in the user's UI
 *  locale and stamped with the running version.
 *
 *  The symmetric twin of {@link openOnboarding}: the browser opens one page when
 *  Movar arrives and this one when it leaves. Movar cannot ask anything at
 *  uninstall time — by then it is gone — so what this opens is a plain `mailto:`
 *  handoff with no form and no analytics behind it, and the URL carries the
 *  version and nothing else (see `uninstallUrl` in @movar/brand).
 *
 *  Re-run on every worker wake AND on every settings change, because the UI
 *  locale is a setting: a URL frozen at install time would open the wrong
 *  language for anyone who switched afterwards.
 *
 *  Safari has no uninstall hook at all — the extension ships inside an App Store
 *  app, so removing it is removing the app — hence a capability check rather
 *  than a `BROWSER` check: the API is simply absent there (and in the test
 *  browser mock), and absent is the correct no-op. */
async function syncUninstallUrl(): Promise<void> {
  // Typed by WXT, but absent at runtime on Safari and in the test browser mock
  // — so this is a capability probe, not a type guard.
  if (typeof browser.runtime.setUninstallURL !== 'function') return;
  try {
    const { uiLanguage } = await getSettings();
    const locale = resolveLocale(uiLanguage, browser.i18n.getUILanguage());
    const version = browser.runtime.getManifest().version;
    await browser.runtime.setUninstallURL(uninstallUrl(locale, version));
  } catch {
    // A refused hook must not break the wake path. The page stays reachable at
    // movar.fyi/uninstall; it just won't open by itself.
  }
}

/** One queue for every writer of the dynamic rules: a sync reads the rules,
 *  compares and writes, so two that overlap both try to write the same id. */
const serialiseRuleWrites = createSerialQueue();

/**
 * Recompute the DNR rules from the current settings and every stored reason to
 * stand down — one run at a time. A single worker wake fires several triggers
 * at once (the wake chain, `onStartup`, `onInstalled`, a stand-down change), and
 * Safari's extension error list showed the overlap as "Rule 1 does not have a
 * unique ID". Queued, every run sees the previous run's result.
 */
async function resync(): Promise<void> {
  return serialiseRuleWrites(resyncNow);
}

/** The body of {@link resync}; only ever called through its queue. */
async function resyncNow(): Promise<void> {
  const state = await readStandDown();
  const isActive = standDownFor(state, null) === null;
  const excluded = excludedHosts(state);
  // Both rules read the same inputs so they always tell the same story about
  // whether Movar is active; sequential because each updateDynamicRules call
  // must replace its own rule id atomically, not race the other's sweep.
  await syncAcceptLanguageRule(state.settings, isActive, excluded);
  await syncGoogleSearchRedirectRule(state.settings, isActive, excluded);
}

/** Every locale's curtain strings live here, not in the always-on content
 *  bundle; the content fetches just its active locale via `movar:contentStrings`.
 *  English is also bundled content-side as the fallback. */
const CONTENT_STRINGS: Record<ResolvedLocale, ContentStrings> = {
  en: contentStringsEn,
  uk: contentStringsUk,
};

/** Whether a `movar:setSnooze` payload is usable: it arrives from another context,
 *  so its declared type is only a claim. */
function isSnoozeRequest(host: unknown, until: unknown): boolean {
  return typeof host === 'string' && host !== '' && (until === null || Number.isFinite(until));
}

/**
 * Per-type worker request handlers, keyed by message type — each returns its
 * response (a value or a promise). A dispatch map keeps the onMessage listener
 * flat (mirroring the content-script bridge) and every handler trivial; the mapped
 * type narrows each handler's `msg` to its own payload. The worker hosts the
 * DOM-free heavy/shared bits: franc detection, the content classifier, and the
 * per-locale curtain catalogues.
 */
const WORKER_REQUESTS: {
  [K in MovarMessage['type']]?: (
    msg: Extract<MovarMessage, { type: K }>,
    sender: Browser.runtime.MessageSender,
  ) => unknown;
} = {
  'movar:detectText': async (msg) => {
    const ctx = msg.maxChars == null ? {} : { maxChars: msg.maxChars };
    const detected = await francEngine.detect(msg.text, ctx);
    return detected;
  },
  'movar:classifySnippets': (msg) => {
    // Reconstruct the candidate profiles once, then classify each item.
    // Undeclared cards run the full text classifier (rungs 1–3, franc as the
    // rung-3 backstop). Declared cards — where the page labelled the node's
    // language — are fused: the declaration decides on weak/absent text, and a
    // confident text read overrides a mislabel. Profiles + franc live here, not
    // in the content bundle. One round-trip per content-filter tick.
    const profiles = getProfiles(msg.candidateCodes);
    const fuseDeclared = buildDeclaredClassifier(profiles);
    return msg.items.map((item) =>
      item.declared === undefined
        ? classifyBySnippet(item.text, profiles, francRung3Resolver)
        : fuseDeclared(item.text, item.declared),
    );
  },
  'movar:contentStrings': (msg) => CONTENT_STRINGS[msg.locale],
  'movar:warmFranc': async () => {
    await warmFranc();
  },
  'movar:suspendGoogleRedirect': async () => {
    // Queued with the resyncs: one already reading the rules would otherwise
    // re-install the redirect right after the suspension removed it.
    const hold = await serialiseRuleWrites(suspendGoogleSearchRedirectRule);
    // Self-healing restore. 0.5 min is Chrome's floor for a sub-minute alarm;
    // re-creating the same-named alarm resets the timer, so back-to-back
    // recoveries keep the rule down until searches recover.
    await browser.alarms.create(RESTORE_GOOGLE_REDIRECT_ALARM, { delayInMinutes: 0.5 });
    return hold;
  },
  'movar:releaseGoogleRedirect': async (msg) => {
    if (await serialiseRuleWrites(async () => releaseGoogleSearchRedirectRule(msg.hold))) {
      await resync();
    }
  },
  'movar:logCorrections': async (msg, sender) => {
    // The page side already drops these; the worker is the only writer of the
    // log, so it refuses a private tab's hostname on its own evidence too.
    if (sender.tab?.incognito === true) return;
    // Single serialized writer for the shared correction log: every tab's append
    // funnels here so their read-modify-writes can't interleave and drop one
    // (#310). Swallow a failed write — it drops a stats sample, nothing
    // user-facing — so the response channel never rejects.
    try {
      await appendCorrectionEventsSerialized(msg.events);
    } catch {
      // Storage write failed; the on-device insights count is best-effort.
    }
  },
  // The two write requests below reply `ok: true` only once the change is
  // stored: the page reloads the tab on it, or writes the change itself without
  // it. A write that throws is answered by the dispatcher.
  'movar:updateSettings': async (msg): Promise<WriteReply> => {
    if (!isSettingsChange(msg.change)) return { ok: false };
    await updateSettings(msg.change);
    return { ok: true };
  },
  'movar:setSnooze': async (msg): Promise<WriteReply> => {
    if (!isSnoozeRequest(msg.host, msg.until)) return { ok: false };
    await storeSnooze(msg.host, msg.until);
    return { ok: true };
  },
};

/**
 * Serve the content script's worker requests (see WORKER_REQUESTS). Hosting the
 * heavy, DOM-free bits here keeps them off every page's content bundle — franc's
 * ~170 KB of trigram tables and the language profiles load once per session, not
 * per page, and inactive-locale curtain catalogues never ship to the content.
 */
function registerWorkerMessageHandler(): void {
  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const msg = raw as MovarMessage | undefined;
    if (!msg) return false;
    const handler = WORKER_REQUESTS[msg.type];
    if (!handler) return false;
    // Normalise the handler's sync-or-async result and respond once it settles;
    // keep the channel open (return true). A handler that throws is answered with
    // `null` ("no result" to every caller): with no answer at all, the sender
    // would wait until the browser tears the channel down.
    const run = async (): Promise<unknown> => {
      const response = await (
        handler as (m: MovarMessage, s: Browser.runtime.MessageSender) => unknown
      )(msg, sender);
      return response;
    };
    void run()
      .catch(() => null)
      .then(sendResponse);
    return true;
  });
}

/** The tab's content script pushed a concealment change (`movar:hiddenChanged`):
 *  repaint that tab's toolbar icon straight from the pushed summary
 *  — no round-trip back. A separate listener from the worker-request dispatch
 *  above because this one needs `sender.tab`, and it never responds. */
function registerHiddenPushHandler(): void {
  browser.runtime.onMessage.addListener((raw, sender) => {
    const msg = raw as MovarMessage | undefined;
    if (msg?.type === 'movar:hiddenChanged') {
      const tabId = sender.tab?.id;
      // The push carries a real summary (the content script is alive), so this
      // never resolves to `attention`. It paints the real state and cancels the
      // re-check an unanswered pull may have scheduled; the `loading` flag is
      // passed through only for consistency with the tab-event refreshes.
      if (tabId != null)
        void refreshTabIcon(tabId, sender.tab?.url, msg.summary, sender.tab?.status === 'loading');
    }
    // Fire-and-forget: no response, and we don't hold the channel open.
  });
}

// `type: 'module'` is required for Chrome stable from late 2025 onward —
// without it the SW console emits "Missing field moduleType" and the
// background never registers, which cascades into the popup never
// initialising. WXT (≤ 0.20.26) doesn't auto-emit this on the manifest's
// background entry; declaring it here makes WXT bundle the SW as ESM
// and write `"type": "module"` to `background.service_worker`.
export default defineBackground({
  type: 'module',
  main() {
    // Stand up the worker request host first: register the handler and warm the
    // trigram tables now so the first tier-7 request after the worker wakes
    // doesn't pay the parse on the content script's critical path.
    registerWorkerMessageHandler();
    // Toolbar-icon plumbing: the content-script concealment push and the
    // one-time badge colour now; the tab + stand-down listeners that keep each
    // tab's icon in sync are registered below.
    registerHiddenPushHandler();
    void initBadgeStyle();
    void warmFranc();
    // Re-pointed on every worker wake rather than once at install, so a locale
    // switch or an update is picked up. Deliberately its OWN statement and not
    // a step in the wake chain below: it shares no state with the pause / DNR /
    // icon work, so sequencing it behind those would only let one of their
    // failures silently leave the uninstall hook unset.
    void syncUninstallUrl();

    // On every worker wake (not just browser onStartup), self-heal a timed pause
    // whose window elapsed while the SW slept — if the resume alarm was dropped,
    // nothing else would clear it and the DNR rule would stay off past expiry.
    // Then resync the rule (MV3 dynamic rules can be wiped between sessions).
    void (async () => {
      await resumeIfExpired();
      await resync();
      // Self-heal expired per-site snoozes whose sweep alarm was dropped while
      // the SW slept (same hazard as resumeIfExpired for the global pause). Runs
      // AFTER resync — resync already excludes only LIVE snoozes (expired ones
      // are dropped on read), so the sweep is pure storage/alarm cleanup.
      await sweepExpiredSnoozes();
      // Safari only: fold any host-app settings change (made while the worker
      // slept) in from the shared App Group, or seed it on first run. Queued
      // with onInstalled's first-run init so the two never interleave.
      await syncFromNative();
      // Paint the active tab's icon on wake — the SW may have slept through the
      // tab activation that would otherwise have set it.
      await refreshActiveTabs();
    })();

    browser.runtime.onInstalled.addListener((details) => {
      void (async () => {
        // Adopts the host app's settings first (Safari), then fills any gap
        // with the defaults — serialised with the wake reconcile above, so the
        // defaults can never land over (or be pushed over) a host-app choice.
        await initialiseSettings();
        // A site turned off from the crash screen recovers when MOVAR ITSELF
        // updates — the crash it was working around is presumably fixed in
        // whatever just shipped. Scoped to 'update' only: a bare browser
        // update ('chrome_update'/'browser_update') ships no Movar fix, so
        // clearing there would be premature. Cleared before resync() so the
        // freshly-synced rules already reflect the resumed hosts.
        if (details.reason === 'update') await clearDisabledUntilUpdateHosts();
        await resync();
        // First run only (not an update / browser update): open the onboarding
        // page that walks the visitor through pinning Movar and — the step this
        // page exists for — granting host access to every site. Chromium +
        // Firefox only; on Safari the first-run flow is the container host app
        // (apps/safari-host-app), so a browser-tab pop here would double up.
        if (details.reason === 'install' && import.meta.env['BROWSER'] !== 'safari') {
          await openOnboarding();
        }
      })();
    });

    browser.runtime.onStartup.addListener(() => {
      // Indefinite pauses survive restarts by design — only an explicit resume
      // clears them. We still resync because the DNR rule lives in MV3 dynamic
      // rules that may have been wiped between sessions.
      void resync();
      void syncFromNative();
    });

    // Any settings change included: the rules carry the language order too.
    onStandDownChange(() => {
      void resync();
      void refreshActiveTabs();
    });
    onSettingsChange(() => {
      // Mirror the change out to the host app's App Group (Safari).
      void syncToNative();
      // The UI language is a setting, and it picks the uninstall page's locale.
      void syncUninstallUrl();
    });

    // Per-tab toolbar icon: repaint on tab switch, and when a page finishes
    // loading or navigates (SPA / same-tab). The content-script push
    // (`movar:hiddenChanged`) covers concealment that settles after load; these
    // cover the tab/navigation transitions the push can't observe.
    browser.tabs.onActivated.addListener(({ tabId }) => {
      void refreshTabById(tabId);
    });
    // A closed tab's id can be handed to a new tab: drop what its page reported.
    browser.tabs.onRemoved.addListener((tabId) => {
      void forgetTab(tabId);
    });
    browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === 'complete' || changeInfo.url != null) {
        // `tab.status === 'loading'` on the navigation-commit event (the early
        // `changeInfo.url` tick): the new document's content script hasn't run
        // yet, so refreshTabIcon holds the icon rather than flashing `attention`
        // red. On `complete` the script may still be starting, so an unanswered
        // pull is held for a grace period too; the script's push or the re-check
        // paints the settled state.
        void refreshTabIcon(tabId, tab.url, undefined, tab.status === 'loading');
      }
    });

    // Keyboard shortcuts (manifest `commands`): toggle global pause, reveal-all
    // on the active tab. No-op on a browser that didn't bind a key — the
    // listener simply never fires.
    browser.commands.onCommand.addListener((command) => {
      void handleCommand(command);
    });

    // Timed-expiry alarms: a global pause ending (RESUME_ALARM) resumes + resyncs;
    // the per-site snooze sweep (SNOOZE_ALARM) prunes expired hosts + resyncs;
    // the empty-results retry's restore (RESTORE_GOOGLE_REDIRECT_ALARM) clears
    // the suspension flag and re-installs the Google redirect rule the retry
    // suspended.
    browser.alarms.onAlarm.addListener((alarm) => {
      switch (alarm.name) {
        case RESUME_ALARM: {
          void (async () => {
            await resume();
            await resync();
          })();
          break;
        }
        case SNOOZE_ALARM: {
          void (async () => {
            await sweepExpiredSnoozes();
            await resync();
          })();
          break;
        }
        case RESTORE_GOOGLE_REDIRECT_ALARM: {
          // Clear the empty-SERP-retry suspension BEFORE resyncing: this alarm
          // is the authority that the retry window is over, and resync's
          // syncGoogleSearchRedirectRule otherwise treats an active suspension
          // as a no-op state and would leave rule 2 down (#301).
          void (async () => {
            await serialiseRuleWrites(clearGoogleRedirectSuspension);
            await resync();
          })();
          break;
        }
      }
    });
  },
});
