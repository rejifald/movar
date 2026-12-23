import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button } from './button';

afterEach(cleanup);

describe('Button', () => {
  it('calls onClick when clicked', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Add</Button>);

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks while disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Add
      </Button>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'button'],
    ['submit' as const, 'submit'],
    ['reset' as const, 'reset'],
  ])('with type %s is a %s button', (type, expected) => {
    render(<Button {...(type ? { type } : {})}>Go</Button>);

    expect(screen.getByRole('button').getAttribute('type')).toBe(expected);
  });

  it('takes its accessible name from aria-label', () => {
    render(<Button aria-label="Resume Movar">▶</Button>);

    expect(screen.getByRole('button', { name: 'Resume Movar' })).toBeTruthy();
  });

  it('stretches to its container and keeps the caller class when fullWidth', () => {
    render(
      <Button fullWidth variant="secondary" size="sm" className="mine">
        Show all
      </Button>,
    );
    const classes = screen.getByRole('button').classList;

    expect(classes.contains('w-full')).toBe(true);
    expect(classes.contains('mine')).toBe(true);
  });
});
