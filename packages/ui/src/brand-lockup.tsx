import type { CSSProperties, JSX } from 'react';

import { BrandMark } from './brand-mark';
import { cn } from './internal/cn';

/**
 * The brand's lockup rule: the name's size and the gap, as ratios of the head's height.
 * Weight and tracking come from classes below. The rule lives here and nowhere else.
 */
const NAME_SIZE_RATIO = 0.62;
const GAP_RATIO = 0.25;

export type BrandLockupTone = 'auto' | 'on-light' | 'on-dark';

const NAME_COLOR_CLASS: Record<BrandLockupTone, string> = {
  auto: 'text-brand-ink',
  'on-light': 'text-brand-black',
  'on-dark': 'text-brand-white',
};

export interface BrandLockupProps {
  /** The head's height in px. The smallest size is 20; below that use `BrandMark` alone. */
  size: number;
  /** The name in the surface's language: `BRAND_NAME[locale]` from `@movar/brand`. */
  name: string;
  /** `auto` follows the theme; the other two pin the name to the ground it sits on. */
  tone?: BrandLockupTone;
  className?: string;
}

/** The kestrel head and the name on one line, the name centred on the head. */
export function BrandLockup({
  size,
  name,
  tone = 'auto',
  className,
}: Readonly<BrandLockupProps>): JSX.Element {
  const style: CSSProperties = { gap: size * GAP_RATIO };
  return (
    <span className={cn('inline-flex items-center', className)} style={style}>
      <BrandMark size={size} />
      <span
        className={cn(
          'font-display tracking-display leading-none font-extrabold',
          NAME_COLOR_CLASS[tone],
        )}
        style={{ fontSize: size * NAME_SIZE_RATIO }}
      >
        {name}
      </span>
    </span>
  );
}
