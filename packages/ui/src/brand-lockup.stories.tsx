import type { Meta, StoryObj } from '@storybook/react';

import { BrandLockup } from './brand-lockup';
import type { BrandLockupTone } from './brand-lockup';
import { cn } from './internal/cn';

const meta = {
  title: 'Primitives/BrandLockup',
  component: BrandLockup,
  tags: ['autodocs'],
  args: { size: 28 },
} satisfies Meta<typeof BrandLockup>;

export default meta;

type Story = StoryObj<typeof meta>;

const LOCKUP_SIZES = {
  popup: 20,
  host: 28,
  card: 64,
} as const;

function Sizes({
  surfaceClassName,
  tone,
}: Readonly<{ surfaceClassName: string; tone: BrandLockupTone }>) {
  return (
    <div className={cn(surfaceClassName, 'flex flex-col items-start gap-6 p-6')}>
      {Object.values(LOCKUP_SIZES).map((size) => (
        <BrandLockup key={size} size={size} tone={tone} />
      ))}
    </div>
  );
}

/** 20, 28 and 64 on the page background; the name follows the theme. */
export const OnBackground: Story = {
  render: () => <Sizes surfaceClassName="bg-bg" tone="auto" />,
};

/** On linen the name is pinned to umber. */
export const OnLinen: Story = {
  render: () => <Sizes surfaceClassName="bg-brand-linen" tone="on-light" />,
};

/** On umber the name is pinned to cream. */
export const OnUmber: Story = {
  render: () => <Sizes surfaceClassName="bg-brand-umber" tone="on-dark" />,
};
