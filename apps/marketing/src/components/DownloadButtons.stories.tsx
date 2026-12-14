import type { JSX } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Download } from 'lucide-react';

import { strings } from '../i18n';
import type { Locale } from '../i18n';

/**
 * React mock of `DownloadButtons.astro`. The button always reads "Install" with
 * a lucide Download icon; only its destination and accessible name change.
 * SSR renders it pointing at the /install guide (same tab); the inline script
 * then, for a detected browser, re-points it at the store and puts the
 * browser's name (`download.add[id]`) in the accessible name through an
 * sr-only span. The button is ALWAYS enabled; when the matched store isn't
 * live yet it becomes inert (no href) and shows a "Soon" chip.
 *
 * This mock skips the script and takes `browser` + `live` controls so each
 * state has its own story. `unsupported` (Android except Firefox, other mobile)
 * and `unknown` (unrecognised browser) both land on the guide, so neither is
 * ever Soon and `live` is ignored for them. See `resolveInstallTarget` in
 * ../lib/downloads.
 */
type Browser =
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'opera'
  | 'brave'
  | 'safari'
  | 'safari-ios'
  | 'unsupported'
  | 'unknown';

interface MockProps {
  lang?: Locale;
  browser?: Browser;
  /** Whether the matched store has `liveAt` set. Mocks the "Soon" -> live flip. */
  live?: boolean;
}

/** The CTA anchor on its own, shared by the single-state mock and the gallery. */
function CtaButton({
  lang = 'en',
  browser = 'unknown',
  live = false,
}: Readonly<MockProps>): JSX.Element {
  const t = strings[lang].download;
  const store = browser !== 'unsupported' && browser !== 'unknown';
  // A detected browser whose store isn't live yet -> inert + "Soon" chip.
  const soon = store && !live;
  // Detected browser: its name rides in an sr-only span, the visible label
  // stays "Install". Otherwise the accessible name is the visible label.
  const name = store ? t.add[browser] : undefined;

  return (
    <a
      {...(soon ? {} : { href: '#' })}
      className="group border-accent bg-accent text-accent-on inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-6 py-3 text-sm font-semibold shadow-sm transition hover:shadow-md"
    >
      <Download className="size-4 shrink-0" aria-hidden="true" />
      <span aria-hidden={name === undefined ? undefined : 'true'}>{t.install}</span>
      {name !== undefined && <span className="sr-only">{name}</span>}
      {soon && (
        <span className="text-accent-on text-ui-2xs rounded-md bg-black/25 px-2 py-1 font-medium tracking-wide uppercase">
          {t.soon}
        </span>
      )}
    </a>
  );
}

function DownloadButtonsMock(props: Readonly<MockProps>): JSX.Element {
  return (
    <div className="grid place-items-center px-6 py-20">
      <div id="download" className="flex flex-col items-center gap-4">
        <CtaButton {...props} />
      </div>
    </div>
  );
}

const meta = {
  title: 'Marketing/DownloadButtons',
  component: DownloadButtonsMock,
  argTypes: {
    lang: { control: { type: 'inline-radio' }, options: ['en', 'uk'] satisfies Locale[] },
    browser: {
      control: { type: 'inline-radio' },
      options: [
        'unknown',
        'chrome',
        'edge',
        'firefox',
        'opera',
        'brave',
        'safari',
        'safari-ios',
        'unsupported',
      ] satisfies Browser[],
    },
    live: { control: 'boolean' },
  },
} satisfies Meta<typeof DownloadButtonsMock>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Unknown: Story = {
  name: 'Unknown browser -> /install',
  args: { lang: 'en', browser: 'unknown', live: false },
};
export const Unsupported: Story = {
  name: 'Unsupported (Android, in-app) -> /install',
  args: { lang: 'en', browser: 'unsupported', live: false },
};
export const UnsupportedUkrainian: Story = {
  name: 'Unsupported · Ukrainian',
  args: { lang: 'uk', browser: 'unsupported', live: false },
};
export const SoonChrome: Story = {
  name: 'Store soon · Chrome',
  args: { lang: 'en', browser: 'chrome', live: false },
};
export const SoonUkrainian: Story = {
  name: 'Store soon · Chrome · Ukrainian',
  args: { lang: 'uk', browser: 'chrome', live: false },
};
export const LiveChrome: Story = {
  name: 'Store live · Chrome',
  args: { lang: 'en', browser: 'chrome', live: true },
};
export const LiveSafari: Story = {
  name: 'Store live · Safari (macOS)',
  args: { lang: 'en', browser: 'safari', live: true },
};
export const LiveSafariIos: Story = {
  name: 'Store live · Safari (iOS)',
  args: { lang: 'en', browser: 'safari-ios', live: true },
};
export const LiveFirefox: Story = {
  name: 'Store live · Firefox',
  args: { lang: 'en', browser: 'firefox', live: true },
};

/**
 * Every state on one screen: the button is identical in each row (only the
 * href and accessible name differ), which is the point of the gallery.
 */
const GALLERY_BROWSERS: Browser[] = [
  'chrome',
  'edge',
  'firefox',
  'opera',
  'brave',
  'safari',
  'safari-ios',
  'unsupported',
  'unknown',
];

export const AllBrowsers: Story = {
  name: 'Gallery · all browsers',
  parameters: { controls: { disable: true } },
  render: ({ lang = 'en' }) => (
    <div className="mx-auto grid max-w-md gap-4 px-6 py-12">
      {GALLERY_BROWSERS.map((browser) => (
        <div key={browser} className="flex items-center justify-between gap-6">
          <code className="text-ink-soft text-xs">{browser}</code>
          <CtaButton lang={lang} browser={browser} live />
        </div>
      ))}
    </div>
  ),
};
