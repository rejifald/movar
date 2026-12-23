import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BrandLockup } from './brand-lockup';

afterEach(cleanup);

describe('BrandLockup', () => {
  it.each([
    [20, '12.4px', '5px'],
    [64, '39.68px', '16px'],
  ])('sizes the name and the gap from a %i px head', (size, fontSize, gap) => {
    const { container } = render(<BrandLockup size={size} name="Movar" />);

    expect(screen.getByText('Movar').style.fontSize).toBe(fontSize);
    expect((container.firstElementChild as HTMLElement).style.gap).toBe(gap);
  });

  it.each([
    ['auto', 'text-brand-ink'],
    ['on-light', 'text-brand-black'],
    ['on-dark', 'text-brand-white'],
  ] as const)('colours the name for tone %s', (tone, className) => {
    render(<BrandLockup size={20} name="Movar" tone={tone} />);

    expect(screen.getByText('Movar').classList.contains(className)).toBe(true);
  });

  it('sets the name it is given', () => {
    const { rerender } = render(<BrandLockup size={20} name="Movar" />);
    expect(screen.getByText('Movar')).toBeTruthy();

    rerender(<BrandLockup size={20} name="Мовар" />);
    expect(screen.getByText('Мовар')).toBeTruthy();
  });

  it('hides the head from assistive technology and leaves the name as the text', () => {
    const { container } = render(<BrandLockup size={20} name="Movar" />);
    const head = container.querySelector('img');

    expect(head?.getAttribute('alt')).toBe('');
    expect(head?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toBe('Movar');
  });
});
