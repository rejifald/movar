import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IconButton } from './icon-button';

afterEach(cleanup);

describe('IconButton', () => {
  it('is named by its label and calls onClick', () => {
    const onClick = vi.fn();
    render(
      <IconButton label="Remove site" onClick={onClick}>
        ×
      </IconButton>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove site' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks while disabled', () => {
    const onClick = vi.fn();
    render(
      <IconButton disabled label="Move up" onClick={onClick}>
        ↑
      </IconButton>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('forwards ref to the button so callers can focus it', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <IconButton label="Move down" onClick={vi.fn()} ref={ref}>
        ↓
      </IconButton>,
    );

    ref.current?.focus();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move down' }));
  });
});
