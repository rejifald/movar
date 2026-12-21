import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Switch } from './switch';

afterEach(cleanup);

describe('Switch', () => {
  it('is announced as a switch that reflects checked', () => {
    render(<Switch label="Notifications" checked onCheckedChange={() => {}} />);

    expect(screen.getByRole('switch', { name: 'Notifications', checked: true })).toBeTruthy();
  });

  it('marks itself invalid', () => {
    render(<Switch label="Notifications" invalid />);

    expect(screen.getByRole('switch').getAttribute('aria-invalid')).toBe('true');
  });
});
