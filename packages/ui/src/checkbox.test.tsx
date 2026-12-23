import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Checkbox } from './checkbox';

afterEach(cleanup);

const box = (): HTMLInputElement => screen.getByRole('checkbox');

describe('Checkbox', () => {
  it('follows the indeterminate prop on every change', () => {
    const { rerender } = render(<Checkbox label="All sites" indeterminate />);
    expect(box().indeterminate).toBe(true);

    rerender(<Checkbox label="All sites" indeterminate={false} />);

    expect(box().indeterminate).toBe(false);
  });
});
