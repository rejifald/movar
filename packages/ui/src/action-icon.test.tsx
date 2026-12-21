import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ActionIcon } from './action-icon';
import type { ActionIconProps } from './action-icon';

afterEach(cleanup);

/** The SVG text the rendered image carries in its data URL. */
function pictureOf(state: ActionIconProps['state']): string {
  const { container } = render(<ActionIcon state={state} />);
  const source = container.querySelector('img')?.getAttribute('src') ?? '';
  cleanup();
  return decodeURIComponent(source.replace('data:image/svg+xml,', ''));
}

describe('ActionIcon', () => {
  it('gives the image the title as its accessible name', () => {
    render(<ActionIcon state="active" title="Movar is on" />);

    expect(screen.getByRole('img', { name: 'Movar is on' })).toBeTruthy();
  });

  it('is decorative without a title', () => {
    const { container } = render(<ActionIcon state="active" />);

    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it.each([
    [undefined, '48'],
    [16, '16'],
  ])('renders size %s as a %s px square', (size, expected) => {
    const { container } = render(
      <ActionIcon state="off" {...(size === undefined ? {} : { size })} />,
    );
    const image = container.querySelector('img');

    expect(image?.getAttribute('width')).toBe(expected);
    expect(image?.getAttribute('height')).toBe(expected);
  });

  it('shows the colour head before any state is resolved', () => {
    expect(pictureOf('default')).toContain('<svg');
    expect(pictureOf('default')).toBe(pictureOf('active'));
  });

  it('shows a different head when paused than when active', () => {
    expect(pictureOf('paused')).toContain('<svg');
    expect(pictureOf('paused')).not.toBe(pictureOf('active'));
  });
});
