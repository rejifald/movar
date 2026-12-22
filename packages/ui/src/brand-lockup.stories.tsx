import type { Meta, StoryObj } from '@storybook/react';

import { BrandLockup } from './brand-lockup';
import type { BrandLockupTone } from './brand-lockup';
import { cn } from './internal/cn';

const meta = {
  title: 'Primitives/BrandLockup',
  component: BrandLockup,
  tags: ['autodocs'],
  args: { size: 28, name: 'Movar' },
} satisfies Meta<typeof BrandLockup>;

export default meta;

type Story = StoryObj<typeof meta>;

const LOCKUP_SIZES = {
  popup: 20,
  host: 28,
  card: 64,
} as const;

/** The name in both languages. */
const NAMES = ['Movar', 'Мовар'] as const;

function Sizes({
  surfaceClassName,
  tone,
}: Readonly<{ surfaceClassName: string; tone: BrandLockupTone }>) {
  return (
    <div className={cn(surfaceClassName, 'flex flex-col items-start gap-6 p-6')}>
      {Object.values(LOCKUP_SIZES).map((size) => (
        <div key={size} className="flex flex-wrap gap-8">
          {NAMES.map((name) => (
            <BrandLockup key={name} size={size} name={name} tone={tone} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** 20, 28 and 64 on the page background; the name follows the theme. */
export const OnBackground: Story = {
  render: () => <Sizes surfaceClassName="bg-bg" tone="auto" />,
};

/** On linen the name is pinned to near black. */
export const OnLinen: Story = {
  render: () => <Sizes surfaceClassName="bg-brand-linen" tone="on-light" />,
};

/** On umber the name is pinned to near white. */
export const OnUmber: Story = {
  render: () => <Sizes surfaceClassName="bg-brand-umber" tone="on-dark" />,
};
