import type { Meta, StoryObj } from '@storybook/react';

import { BrandMark } from './brand-mark';
import { cn } from './internal/cn';

const meta = {
  title: 'Primitives/BrandMark',
  component: BrandMark,
  tags: ['autodocs'],
  argTypes: {
    size: { control: { type: 'number', min: 12, max: 128, step: 1 } },
  },
} satisfies Meta<typeof BrandMark>;

export default meta;

type Story = StoryObj<typeof meta>;

const HEAD_SIZES = {
  small: 20,
  medium: 48,
  large: 128,
} as const;

function SizeRow({
  surfaceClassName,
  title,
}: Readonly<{ surfaceClassName: string; title: string }>) {
  return (
    <div className={cn(surfaceClassName, 'flex items-end gap-6 p-6')}>
      {Object.values(HEAD_SIZES).map((size) => (
        <BrandMark key={size} size={size} title={title} />
      ))}
    </div>
  );
}

/** The head at 20, 48 and 128 on the page background. */
export const HeadOnBackground: Story = {
  render: () => <SizeRow surfaceClassName="bg-bg" title="Movar" />,
};

/** The head at the same sizes on a dark surface; it keeps its own colours. */
export const HeadOnDark: Story = {
  render: () => <SizeRow surfaceClassName="bg-neutral-900" title="Movar" />,
};

/** Decorative (no title): empty alt, hidden from assistive technology. */
export const Decorative: Story = {
  args: { size: 64 },
};
