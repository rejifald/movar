import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Select } from './select';

const OPTIONS = [
  { value: 'uk', label: 'Ukrainian' },
  { value: 'en', label: 'English' },
  { value: 'de', label: 'German', disabled: true },
];

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const combobox = (): HTMLSelectElement => screen.getByRole('combobox');

describe.each(['form', 'inline'] as const)('Select (%s variant)', (variant) => {
  it('shows the value and reports a new choice', () => {
    const onChange = vi.fn();
    render(
      <Select
        variant={variant}
        aria-label="Language"
        value="uk"
        options={OPTIONS}
        onChange={onChange}
      />,
    );
    expect(combobox().value).toBe('uk');

    fireEvent.change(combobox(), { target: { value: 'en' } });

    expect(onChange).toHaveBeenCalledWith('en');
  });

  it('marks itself invalid and disabled', () => {
    render(
      <Select
        variant={variant}
        invalid
        disabled
        aria-label="Language"
        value="uk"
        options={OPTIONS}
        onChange={vi.fn()}
      />,
    );

    expect(combobox().getAttribute('aria-invalid')).toBe('true');
    expect(combobox().disabled).toBe(true);
  });
});

describe('Select', () => {
  it('puts the placeholder first with an empty value', () => {
    render(
      <Select
        aria-label="Language"
        placeholder="Pick one"
        value=""
        options={OPTIONS}
        onChange={vi.fn()}
      />,
    );

    const first = screen.getAllByRole<HTMLOptionElement>('option')[0];
    expect(first?.textContent).toBe('Pick one');
    expect(first?.value).toBe('');
  });

  it('disables only the options marked disabled', () => {
    render(<Select aria-label="Language" value="uk" options={OPTIONS} onChange={vi.fn()} />);

    const disabled = screen.getAllByRole<HTMLOptionElement>('option').filter((o) => o.disabled);
    expect(disabled.map((o) => o.value)).toEqual(['de']);
  });

  it.each([
    ['aria-label', { 'aria-label': 'Language' }],
    ['aria-labelledby', { 'aria-labelledby': 'heading' }],
    ['id', { id: 'language' }],
  ])('does not warn when named through %s', (_channel, naming) => {
    render(<Select {...naming} value="uk" options={OPTIONS} onChange={vi.fn()} />);

    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['test', 1],
    ['production', 0],
  ])('warns about a missing name under NODE_ENV=%s %i times', (env, times) => {
    vi.stubEnv('NODE_ENV', env);

    render(<Select value="uk" options={OPTIONS} onChange={vi.fn()} />);

    expect(warn).toHaveBeenCalledTimes(times);
  });
});
