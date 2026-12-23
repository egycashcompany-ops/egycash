// The two steps a server CSV puts a cell through, tested where they live. The exports' own specs pin
// them through the files they write.
import { describe, expect, it } from 'vitest';
import { csvEscape, guardCsvFormula } from './csv';

describe('guardCsvFormula', () => {
  it.each(['=1+1', '+cmd', '-cmd', '@SUM(A1)', '\tx', '\rx', '\nx', '=HYPERLINK("x")'])(
    'prefixes %j, which a spreadsheet would run',
    (value) => {
      expect(guardCsvFormula(value)).toBe(`'${value}`);
    },
  );

  // Where a spreadsheet splits on the semicolon, or on the tab, what follows one begins a cell; so
  // does what follows a line break, for the quotes around it are not seen there.
  it.each([
    ['x;=1+1;y', "x;'=1+1;y"],
    ['x\t@SUM(A1)', "x\t'@SUM(A1)"],
    ['x\n-1+1\ny', "x\n'-1+1\ny"],
    ['x\r\n+1+1', "x\r\n'+1+1"],
    ['x;"=1+1;y', `x;'"=1+1;y`],
    ['=1;=2', "'=1;'=2"],
    ['\t=1', "'\t'=1"],
    ['\r\n=1', "'\r\n'=1"],
  ])('guards what %j would begin another cell with', (value, guarded) => {
    expect(guardCsvFormula(value)).toBe(guarded);
  });

  it.each(['', '-', '-5', '+20', '-12.50', '1200.00', 'plain', 'عرض سعر', 'a=b', ' =1', 'a; b'])(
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

  it('quotes a separator, a quote and either line break, doubling the quotes', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    // Separators too, where a spreadsheet splits on them beside the comma.
    expect(csvEscape('a;b')).toBe('"a;b"');
    expect(csvEscape('a\tb')).toBe('"a\tb"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('line1\rline2')).toBe('"line1\rline2"');
  });

  it('keeps a guarded formula guarded inside its quotes', () => {
    expect(csvEscape(guardCsvFormula('=SUM(A1,A2)'))).toBe(`"'=SUM(A1,A2)"`);
  });
});
