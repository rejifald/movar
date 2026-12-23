import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Checkbox } from '../checkbox';
import { Switch } from '../switch';

afterEach(cleanup);

/** The element an `aria-describedby` on the control points at. */
function descriptionOf(control: HTMLElement): HTMLElement | null {
  return document.getElementById(control.getAttribute('aria-describedby') ?? '');
}

describe.each([
  ['Checkbox', Checkbox, 'checkbox'],
  ['Switch', Switch, 'switch'],
])('%s field', (_name, Field, role) => {
  const control = (): HTMLInputElement => screen.getByRole(role);

  it('toggles from its label and reports the new state', () => {
    const onCheckedChange = vi.fn();
    render(<Field label="Block" onCheckedChange={onCheckedChange} />);

    fireEvent.click(screen.getByText('Block'));

    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(control().checked).toBe(true);
  });

  it('starts from defaultChecked and can be unticked without a callback', () => {
    render(<Field label="Block" defaultChecked />);
    expect(control().checked).toBe(true);

    fireEvent.click(control());

    expect(control().checked).toBe(false);
  });

  it('names the control by its label and describes it by its description', () => {
    render(<Field label="Block" description="Hides cards" />);

    expect(screen.getByRole(role, { name: 'Block' })).toBe(control());
    expect(descriptionOf(control())?.textContent).toBe('Hides cards');
  });

  it('tints the description as the error when invalid', () => {
    render(<Field label="Block" description="Required" invalid />);

    expect(control().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Required').classList.contains('text-danger')).toBe(true);
  });

  it('shows a description without a label', () => {
    render(<Field aria-label="Block" description="Hides cards" />);

    expect(screen.getByRole(role, { name: 'Block' })).toBeTruthy();
    expect(descriptionOf(control())?.textContent).toBe('Hides cards');
  });

  it('can be named by aria-label alone', () => {
    const { container } = render(<Field aria-label="Block" />);

    expect(screen.getByRole(role, { name: 'Block' })).toBeTruthy();
    expect(container.textContent).toBe('');
  });

  it('lets the caller override the labelling and description ids', () => {
    render(
      <>
        <span id="outer-name">Outer name</span>
        <span id="outer-help">Outer help</span>
        <Field
          id="field"
          label="Block"
          aria-labelledby="outer-name"
          aria-describedby="outer-help"
        />
      </>,
    );

    expect(screen.getByRole(role, { name: 'Outer name' }).id).toBe('field');
    expect(descriptionOf(control())?.textContent).toBe('Outer help');
  });

  it('cannot be toggled while disabled', () => {
    const onCheckedChange = vi.fn();
    render(<Field label="Block" disabled onCheckedChange={onCheckedChange} />);

    fireEvent.click(screen.getByText('Block'));

    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(control().disabled).toBe(true);
  });

  it('carries name, value and required into the form', () => {
    render(<Field label="Block" name="block" value="ru" required />);

    expect(control().name).toBe('block');
    expect(control().value).toBe('ru');
    expect(control().required).toBe(true);
  });
});
