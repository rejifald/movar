import { describe, expect, it } from 'vitest';
import { browserFromEnv, resolveInstallTarget } from './downloads';
import type { BrowserEnv } from './downloads';

/*
 * The install CTA's user-agent table. Real UA strings, one per row, because
 * the bug this guards was a whole CLASS never handed to the module: a visitor
 * in Chrome on Android, or in the Threads in-app browser, was offered only
 * Firefox and concluded Movar supports nothing else. The rule under test is
 * capability, not identity: a browser with no extension runtime resolves to
 * `unsupported`, whatever it is called.
 */

const env = (userAgent: string, extra: Partial<BrowserEnv> = {}): BrowserEnv => ({
  userAgent,
  maxTouchPoints: 0,
  isBrave: false,
  ...extra,
});

const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidChromeTablet:
    'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  androidSamsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  androidEdge:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  androidOpera:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OPR/86.0.0.0',
  androidThreads:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 Barcelona 359.0.0.40.92 Android (34/14; 420dpi; 1080x2400; Google; Pixel 8; shiba; shiba; en_US; 668923044)',
  androidInstagram:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 Instagram 359.0.0.40.92 Android (34/14; 420dpi; 1080x2400; Google; Pixel 8; shiba; shiba; uk_UA; 668923044)',
  androidFacebook:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.40.108;]',
  androidTelegram:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 Telegram-Android/11.4.2 (Google Pixel 8; Android 14; SDK 34; AVERAGE)',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  androidFirefoxTablet: 'Mozilla/5.0 (Android 14; Tablet; rv:133.0) Gecko/133.0 Firefox/133.0',
  harmonyOs:
    'Mozilla/5.0 (Phone; OpenHarmony 4.1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile HuaweiBrowser/5.0.4.300',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 359.0.0.27.92 (iPhone15,2; iOS 18_1; uk_UA; uk; scale=3.00; 1179x2556; 668923044)',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  desktopEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  desktopOpera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0',
  desktopFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  unknown: 'curl/8.7.1',
} as const;

describe('resolveInstallTarget', () => {
  // The class the bug lived in: every mobile browser with no extension runtime,
  // in-app webviews included. None of them may resolve to a store.
  it.each([
    ['Chrome on Android', UA.androidChrome],
    ['Chrome on an Android tablet (no "Mobile" token)', UA.androidChromeTablet],
    ['Samsung Internet', UA.androidSamsung],
    ['Edge on Android', UA.androidEdge],
    ['Opera on Android', UA.androidOpera],
    ['Threads in-app browser on Android', UA.androidThreads],
    ['Instagram in-app browser on Android', UA.androidInstagram],
    ['Facebook in-app browser on Android', UA.androidFacebook],
    ['Telegram in-app browser on Android', UA.androidTelegram],
    ['a non-Apple, non-Android mobile OS', UA.harmonyOs],
  ])('%s is unsupported', (_name, ua) => {
    expect(resolveInstallTarget(env(ua))).toEqual({ kind: 'unsupported' });
  });

  it('Brave on Android is unsupported, though navigator.brave names it', () => {
    expect(resolveInstallTarget(env(UA.androidChrome, { isBrave: true }))).toEqual({
      kind: 'unsupported',
    });
  });

  it.each([
    ['Firefox on Android', UA.androidFirefox],
    ['Firefox on an Android tablet', UA.androidFirefoxTablet],
  ])('%s installs from AMO', (_name, ua) => {
    expect(resolveInstallTarget(env(ua))).toEqual({ kind: 'store', browser: 'firefox' });
  });

  // Every iOS browser and in-app webview installs the same App Store app.
  it.each([
    ['Safari on iPhone', UA.iphoneSafari],
    ['Chrome on iPhone', UA.iphoneChrome],
    ['Firefox on iPhone', UA.iphoneFirefox],
    ['Instagram in-app browser on iPhone', UA.iphoneInstagram],
  ])('%s installs from the App Store', (_name, ua) => {
    expect(resolveInstallTarget(env(ua))).toEqual({ kind: 'store', browser: 'safari-ios' });
  });

  it('iPadOS, which sends a desktop Mac UA, is told apart by touch', () => {
    expect(resolveInstallTarget(env(UA.macSafari, { maxTouchPoints: 5 }))).toEqual({
      kind: 'store',
      browser: 'safari-ios',
    });
    expect(resolveInstallTarget(env(UA.macSafari))).toEqual({ kind: 'store', browser: 'safari' });
  });

  it.each([
    [UA.desktopChrome, 'chrome'],
    [UA.desktopEdge, 'edge'],
    [UA.desktopOpera, 'opera'],
    [UA.desktopFirefox, 'firefox'],
  ] as const)('desktop %s resolves to its own store', (ua, browser) => {
    expect(resolveInstallTarget(env(ua))).toEqual({ kind: 'store', browser });
  });

  it('desktop Brave is matched by navigator.brave, not the UA', () => {
    expect(resolveInstallTarget(env(UA.desktopChrome, { isBrave: true }))).toEqual({
      kind: 'store',
      browser: 'brave',
    });
  });

  it('an unrecognised browser falls back to unknown', () => {
    expect(resolveInstallTarget(env(UA.unknown))).toEqual({ kind: 'unknown' });
  });
});

describe('browserFromEnv', () => {
  // Identity stays truthful on Android: the surface may still name the browser
  // ("This browser doesn't support extensions") without offering its store.
  it('still names Chrome on Android as Chrome', () => {
    expect(browserFromEnv(env(UA.androidChrome))).toBe('chrome');
  });
});
