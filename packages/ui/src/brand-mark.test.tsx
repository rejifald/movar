import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BrandMark } from './brand-mark';

afterEach(cleanup);

describe('BrandMark', () => {
  it('renders the head as a 20 px image by default', () => {
    const { container } = render(<BrandMark />);
    const image = container.querySelector('img');

    expect(image).not.toBeNull();
    expect(image?.getAttribute('src')).toContain('head-free');
    expect(image?.getAttribute('width')).toBe('20');
    expect(image?.getAttribute('height')).toBe('20');
  });

  it('gives the image the title as its accessible name', () => {
    render(<BrandMark title="Movar" />);

    expect(screen.getByRole('img', { name: 'Movar' })).toBeTruthy();
  });

  it('hides the image from assistive technology without a title', () => {
    const { container } = render(<BrandMark />);
    const image = container.querySelector('img');

    expect(image?.getAttribute('alt')).toBe('');
    expect(image?.getAttribute('aria-hidden')).toBe('true');
  });

  it('sets width and height from size', () => {
    const { container } = render(<BrandMark size={48} />);
    const image = container.querySelector('img');

    expect(image?.getAttribute('width')).toBe('48');
    expect(image?.getAttribute('height')).toBe('48');
  });
});
