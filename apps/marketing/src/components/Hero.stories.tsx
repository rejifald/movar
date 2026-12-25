import type { JSX } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { CodeXml, Download, ShieldCheck, Tag } from 'lucide-react';

import { strings } from '../i18n';
import type { Locale } from '../i18n';

/**
 * React mock of `Hero.astro`. Keep markup + className strings in lockstep
 * when either side changes. The inlined download button mirrors the
 * always-enabled SSR CTA from `DownloadButtons.astro` ("Install" + Download icon,
 * the same in every state); the per-browser states have their own story.
 */
function HeroMock({ lang = 'en' as Locale }): JSX.Element {
  const t = strings[lang].hero;
  const dl = strings[lang].download;
  const installLabel = strings[lang].installGuide.linkLabel;
  // Mirror of Hero.astro's claims chip — keep markup + classNames in step.
  const claims = [
    { label: t.badge.free, Icon: Tag },
    { label: t.badge.openSource, Icon: CodeXml },
    { label: t.badge.privacy, Icon: ShieldCheck },
  ];
  return (
    <section className="relative overflow-hidden px-6 pt-20 pb-16 sm:pt-28 sm:pb-24">
      <div className="hero-backdrop" aria-hidden="true">
        <span className="hero-backdrop__aurora hero-backdrop__aurora--1" />
        <span className="hero-backdrop__aurora hero-backdrop__aurora--2" />
        <span className="hero-backdrop__glow" />
        <span className="hero-backdrop__grid" />
      </div>

      <div className="relative z-10 mx-auto max-w-3xl text-center">
        <div className="border-border bg-surface text-ink-soft mb-6 inline-flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-full border px-4 py-2 text-xs font-medium shadow-sm">
          {claims.map(({ label, Icon }) => (
            <span key={label} className="inline-flex items-center gap-2 whitespace-nowrap">
              <Icon className="text-accent-text size-4 shrink-0" aria-hidden="true" />
              {label}
            </span>
          ))}
        </div>

        <h1 className="font-display text-ink-strong text-5xl font-extrabold tracking-tight sm:text-6xl">
          {t.headlineLine1}
          <span className="text-accent-text block">{t.headlineLine2}</span>
        </h1>

        <p className="text-ink-soft mx-auto mt-6 max-w-2xl text-lg sm:text-xl">{t.subhead}</p>

        <div className="mt-10">
          <div id="download" className="flex justify-center">
            <a
              href="#"
              className="group border-accent bg-accent text-accent-on inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-6 py-3 text-sm font-semibold shadow-sm transition hover:shadow-md"
            >
              <Download className="size-4 shrink-0" aria-hidden="true" />
              <span>{dl.install}</span>
            </a>
          </div>
        </div>

        <p className="text-ink-soft mt-4 text-sm">
          <a href="#" className="text-accent-text font-medium hover:underline">
            {installLabel} →
          </a>
        </p>
        <p className="text-ink-soft mt-4 text-sm">{t.phones}</p>
      </div>
    </section>
  );
}

const meta = {
  title: 'Marketing/Hero',
  component: HeroMock,
  argTypes: {
    lang: { control: { type: 'inline-radio' }, options: ['en', 'uk'] satisfies Locale[] },
  },
} satisfies Meta<typeof HeroMock>;
export default meta;

type Story = StoryObj<typeof meta>;

export const English: Story = { args: { lang: 'en' } };
export const Ukrainian: Story = { args: { lang: 'uk' } };
