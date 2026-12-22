// The register's CSV row: what people typed goes through the shared guard, then the escaping
// (`shared/utils/csv`), before it reaches a spreadsheet. The file around it is `atm-register.spec.ts`.
import { describe, expect, it } from 'vitest';
import { type AtmRegisterEntryDoc } from './register.model';
import { REGISTER_EXPORT_HEADERS, registerRowToCsv } from './register-export';

const row = (over: Partial<AtmRegisterEntryDoc>): string =>
  registerRowToCsv(
    {
      branchId: null,
      cassettes: {},
      status: 'open',
      dataIncomplete: false,
      ...over,
    } as AtmRegisterEntryDoc,
    new Map(),
  );

describe('a register row, written as CSV', () => {
  it('shows a cell a spreadsheet would run as text, quoted where it holds a comma', () => {
    const line = row({ name: '=SUM(A1,A2)', area: '-5' });
    expect(line).toContain(`,"'=SUM(A1,A2)",`);
    // A plain number is a value, not a formula.
    expect(line).toContain(',-5,');
  });

  it('writes one cell a header, the two flags last', () => {
    const cells = row({ dataIncomplete: true }).split(',');
    expect(cells).toHaveLength(REGISTER_EXPORT_HEADERS.length);
    expect(cells.slice(-2)).toEqual(['open', 'yes']);
  });
});
