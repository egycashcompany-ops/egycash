// The two steps a server CSV puts a cell through, tested where they live. The exports' own specs pin
// them through the files they write.
import { describe, expect, it } from 'vitest';
import { csvEscape, guardCsvFormula } from './csv';

describe('guardCsvFormula', () => {
  it.each(['=1+1', '+cmd', '-cmd', '@SUM(A1)', '\t=1', '\r=1', '\n=1', '=HYPERLINK("x")'])(
    'prefixes %j, which a spreadsheet would run',
    (value) => {
      expect(guardCsvFormula(value)).toBe(`'${value}`);
    },
  );

  it.each(['', '-', '-5', '+20', '-12.50', '1200.00', 'plain', 'عرض سعر', 'a=b', ' =1'])(
    'leaves %j as it is',
    (value) => {
      expect(guardCsvFormula(value)).toBe(value);
    },
  );

  it('takes a number with anything after it for a formula', () => {
    expect(guardCsvFormula('-5+3')).toBe("'-5+3");
    expect(guardCsvFormula('+1.')).toBe("'+1.");
  });
});

describe('csvEscape', () => {
  it('passes a plain value through, and an absent one as an empty field', () => {
    expect(csvEscape('hello')).toBe('hello');
    expect(csvEscape(42)).toBe('42');
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
  });

  it('quotes a comma, a quote and either line break, doubling the quotes', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('line1\rline2')).toBe('"line1\rline2"');
  });

  it('keeps a guarded formula guarded inside its quotes', () => {
    expect(csvEscape(guardCsvFormula('=SUM(A1,A2)'))).toBe(`"'=SUM(A1,A2)"`);
  });
});
