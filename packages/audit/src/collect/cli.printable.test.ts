import { describe, expect, it } from 'vitest';
import { formatReport, printable } from './cli';
import { evaluate } from '../evaluate';
import { CORE_RULESET } from '../ruleset';
import { makeDocument, makePage, networkEvidence } from '../../test/fixtures';

describe('printed report', () => {
  it('replaces every control character and line break', () => {
    expect(printable('a\u001B[2J\u009B1m\r\nb\u2028c\u007F')).toBe('a [2J 1m  b c ');
  });

  it('prints a value the site wrote without its control characters', () => {
    const lang = 'u\u001B[2J\nk';
    const report = evaluate(
      networkEvidence([makePage({ document: makeDocument({ htmlLang: lang }) })]),
      CORE_RULESET,
    );
    const printed = formatReport(report);

    expect(printed).toContain('u [2J k');
    expect(printed).not.toContain('\u001B');
  });
});
