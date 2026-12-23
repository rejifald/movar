import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Text } from './text';

afterEach(cleanup);

describe('Text', () => {
  it('renders a body-role span by default', () => {
    render(<Text>Copy</Text>);
    const element = screen.getByText('Copy');

    expect(element.tagName).toBe('SPAN');
    expect(element.className).toBe('type-body');
  });

  it('renders the tag given by as, keeping native attributes', () => {
    render(
      <Text as="h3" id="blocked">
        Blocked sites
      </Text>,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Blocked sites' }).id).toBe('blocked');
  });

  it('combines the role, the tone colour and the caller class', () => {
    render(
      <Text variant="eyebrow" tone="faint" className="mine">
        Evidence
      </Text>,
    );

    expect(screen.getByText('Evidence').className).toBe('type-eyebrow text-ink-faint mine');
  });
});
