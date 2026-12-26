import { describe, expect, it } from 'vitest';
import { MAX_QUOTED_CHARS, MAX_QUOTED_VALUES, quoted, quotedList } from './quote';

describe('quoted', () => {
  it('leaves a value of the allowed length alone and shortens a longer one', () => {
    const allowed = 'ї'.repeat(MAX_QUOTED_CHARS);

    expect(quoted(allowed)).toBe(allowed);
    expect(quoted(`${allowed}ї`)).toBe(`${allowed}…`);
  });

  it('does not cut a character in half', () => {
    expect(quoted('ab🙂', 3)).toBe('ab…');
  });
});

describe('quotedList', () => {
  it('names the first values and counts the rest', () => {
    const values = Array.from({ length: MAX_QUOTED_VALUES + 2 }, (_, index) => `v${index}`);

    expect(quotedList(values.slice(0, 2))).toBe('v0, v1');
    expect(quotedList(values)).toBe(`${values.slice(0, MAX_QUOTED_VALUES).join(', ')} and 2 more`);
  });
});
