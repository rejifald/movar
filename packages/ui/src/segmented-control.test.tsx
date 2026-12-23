import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SegmentedControl } from './segmented-control';
import type { SegmentedControlProps } from './segmented-control';

const OPTIONS = [
  { value: 'curtain', label: 'Curtain' },
  { value: 'hide', label: 'Hide' },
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

function renderControl(props: Partial<SegmentedControlProps> = {}) {
  const onChange = vi.fn();
  render(
    <SegmentedControl
      legend="Conceal mode"
      value="curtain"
      options={OPTIONS}
      onChange={onChange}
      {...props}
    />,
  );
  return { onChange };
}

const radio = (name: string): HTMLInputElement => screen.getByRole('radio', { name });

describe('SegmentedControl', () => {
  it('names the radiogroup from the legend', () => {
    renderControl();

    expect(screen.getByRole('radiogroup', { name: 'Conceal mode' })).toBeTruthy();
    expect(warn).not.toHaveBeenCalled();
  });

  it('checks the radio matching value', () => {
    renderControl({ value: 'hide' });

    expect(radio('Hide').checked).toBe(true);
    expect(radio('Curtain').checked).toBe(false);
  });

  it('reports the value of the selected segment', () => {
    const { onChange } = renderControl();

    fireEvent.click(radio('Hide'));

    expect(onChange).toHaveBeenCalledWith('hide');
  });

  it('puts all radios in one group, named by the name prop', () => {
    renderControl({ name: 'conceal' });

    expect(radio('Curtain').name).toBe('conceal');
    expect(radio('Hide').name).toBe('conceal');
  });

  it('groups radios under one generated name by default', () => {
    renderControl();

    expect(radio('Curtain').name).not.toBe('');
    expect(radio('Curtain').name).toBe(radio('Hide').name);
  });

  it('disables every segment when the group is disabled', () => {
    renderControl({ disabled: true });

    expect(radio('Curtain').disabled).toBe(true);
    expect(radio('Hide').disabled).toBe(true);
  });

  it('disables only the option marked disabled', () => {
    renderControl({ options: [OPTIONS[0]!, { value: 'hide', label: 'Hide', disabled: true }] });

    expect(radio('Curtain').disabled).toBe(false);
    expect(radio('Hide').disabled).toBe(true);
  });

  it.each(['sm', 'md'] as const)(
    'keeps the %s description out of the name and links it as description',
    (size) => {
      renderControl({
        size,
        orientation: 'vertical',
        options: [{ value: 'curtain', label: 'Curtain', description: 'Cover the card' }],
      });

      const describedBy = radio('Curtain').getAttribute('aria-describedby') ?? '';

      expect(document.getElementById(describedBy)?.textContent).toBe('Cover the card');
    },
  );

  it('hides the preview and icon from the accessible name', () => {
    renderControl({
      options: [{ value: 'curtain', label: 'Curtain', preview: 'PREVIEW', icon: 'ICON' }],
    });

    expect(radio('Curtain')).toBeTruthy();
    expect(screen.getByText('PREVIEW').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText('ICON').closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('marks the group invalid', () => {
    renderControl({ invalid: true });

    expect(screen.getByRole('radiogroup').getAttribute('aria-invalid')).toBe('true');
  });

  it('takes its name from aria-label without a legend', () => {
    render(
      <SegmentedControl aria-label="View" value="curtain" options={OPTIONS} onChange={vi.fn()} />,
    );

    expect(screen.getByRole('radiogroup', { name: 'View' })).toBeTruthy();
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes its name from an external element via aria-labelledby', () => {
    render(
      <>
        <h2 id="heading">Density</h2>
        <SegmentedControl
          aria-labelledby="heading"
          value="curtain"
          options={OPTIONS}
          onChange={vi.fn()}
        />
      </>,
    );

    expect(screen.getByRole('radiogroup', { name: 'Density' })).toBeTruthy();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['test', 1],
    ['production', 0],
  ])('warns about a missing name under NODE_ENV=%s %i times', (env, times) => {
    vi.stubEnv('NODE_ENV', env);

    render(<SegmentedControl value="curtain" options={OPTIONS} onChange={vi.fn()} />);

    expect(warn).toHaveBeenCalledTimes(times);
  });
});
