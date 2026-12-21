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

  describe('glyph variant', () => {
    // jsdom drops `mask` declarations it does not know, so the cut is read from the
    // `style` attribute text, which keeps whatever React serialised.
    const renderGlyph = (props: { size?: number; title?: string }) =>
      render(<BrandMark variant="glyph" {...props} />).container.firstElementChild as HTMLElement;

    it.each([undefined, 16, 23])('with size %s takes the small cut', (size) => {
      const glyph = renderGlyph(size === undefined ? {} : { size });
      const maskText = `${glyph.getAttribute('style')} ${glyph.style.cssText}`;

      expect(maskText).toContain('glyph-small');
    });

    it.each([24, 32])('with size %i takes the large cut', (size) => {
      const maskText = `${renderGlyph({ size }).getAttribute('style')}`;

      expect(maskText).toContain('glyph.svg');
      expect(maskText).not.toContain('glyph-small');
    });

    it('sets no size of its own when size is omitted', () => {
      const glyph = renderGlyph({});

      expect(glyph.style.width).toBe('');
      expect(glyph.style.height).toBe('');
    });

    it('is that many px square when size is given', () => {
      const glyph = renderGlyph({ size: 32 });

      expect(glyph.style.width).toBe('32px');
      expect(glyph.style.height).toBe('32px');
    });

    it('is hidden without a title and named with one', () => {
      expect(renderGlyph({}).getAttribute('aria-hidden')).toBe('true');
      cleanup();

      renderGlyph({ title: 'Movar' });
      expect(screen.getByRole('img', { name: 'Movar' })).toBeTruthy();
    });
  });
});
