// One line of the module's CSV files (P3 plan §8.4; shared since P4.1): what a person typed that a
// spreadsheet would read as a date, a time or another number is kept as text, a plain number is left
// alone, and every cell passes the formula guard, then the escaping. The comparison's own export
// opens its file in a real reader (`rfq-export.spec.ts`).
import { describe, expect, it } from 'vitest';
import { csvLine, typedCell } from './csv-cells';

describe('a typed cell', () => {
  it.each(['1/2', '10:30', '50%', '0105', '(1)', '1E5', '١/٢', '1234567890123456', '3-4'])(
    'keeps %s as text',
    (text) => {
      expect(typedCell(text)).toBe(`'${text}`);
    },
  );

  it.each(['', '12', '12.5', '0', '٣', 'A4', 'قلم 0.7', '123456789012345'])(
    'leaves %s as it is',
    (text) => {
      expect(typedCell(text)).toBe(text);
    },
  );
});

describe('a line', () => {
  it('guards a formula, escapes a comma, a quote and a break, and ends the line', () => {
    expect(csvLine(['=1+1', 'a,b', 'say "x"', 'two\nlines', ''])).toBe(
      `'=1+1,"a,b","say ""x""","two\nlines",\n`,
    );
  });

  it('lets a negative number through', () => {
    expect(csvLine(['-5.00', '7'])).toBe('-5.00,7\n');
  });
});
