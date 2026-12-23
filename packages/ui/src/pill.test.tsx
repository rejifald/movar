import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Pill } from './pill';

afterEach(cleanup);

describe('Pill', () => {
  it('is passive text without onClick', () => {
    render(<Pill>Ukrainian</Pill>);

    expect(screen.getByText('Ukrainian').tagName).toBe('SPAN');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is a button that calls onClick when onClick is given', () => {
    const onClick = vi.fn();
    render(<Pill onClick={onClick}>Active</Pill>);

    fireEvent.click(screen.getByRole('button', { name: 'Active' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks while disabled', () => {
    const onClick = vi.fn();
    render(
      <Pill disabled onClick={onClick}>
        Off
      </Pill>,
    );

    fireEvent.click(screen.getByRole('button'));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('announces pressed state and the aria-label when used as a toggle', () => {
    render(
      <Pill aria-pressed aria-label="Movar status" onClick={vi.fn()} tone="accent" size="sm">
        Active
      </Pill>,
    );

    expect(screen.getByRole('button', { name: 'Movar status', pressed: true })).toBeTruthy();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('with dot=%s renders %i decorative dots', (dot, count) => {
    const { container } = render(
      <Pill dot={dot} tone="muted">
        Paused
      </Pill>,
    );

    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(count);
  });
});
