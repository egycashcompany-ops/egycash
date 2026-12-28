// The one judgement the licence sheets need and the workforce workbooks never did: telling an
// exemption from a missing date. `cell.spec.ts` already pins the day-first parsing this delegates to.
import { describe, expect, it } from 'vitest';
import { readDateCell } from './dates';

describe('readDateCell', () => {
  it('reads a date day-first, however the sheet padded it', () => {
    // The four spellings of one day that the owner's sheets actually contain. If any of these came
    // back as a different day, the register would print a different expiry from the paper.
    for (const written of ['9/9/2021', '09/09/2021', '9/09/2021', '09/9/2021']) {
      expect(readDateCell(written)).toEqual({ kind: 'date', ymd: '2021-09-09' });
    }
  });

  it('reads a day above twelve as the day, which is what proves the order', () => {
    expect(readDateCell('31/12/2027')).toEqual({ kind: 'date', ymd: '2027-12-31' });
    expect(readDateCell('17/9/2025')).toEqual({ kind: 'date', ymd: '2025-09-17' });
  });

  it('tells «إعفاء ق . م» from a missing date, in all three wordings the sheets use', () => {
    // 52 of the 251 weapon rows carry one of these where the expiry belongs. Answering `empty` for
    // them would tell the renewal queue «nobody wrote the date down» about a licence that does not
    // expire at all — the opposite of what the paper says.
    for (const wording of ['إعفاء ق . م', 'إعفاء ق م', 'إعفاء شرطة']) {
      expect(readDateCell(wording)).toEqual({ kind: 'exemption', wording });
    }
  });

  it('reads a blank, and «-», as nothing recorded', () => {
    expect(readDateCell('')).toEqual({ kind: 'empty' });
    expect(readDateCell('   ')).toEqual({ kind: 'empty' });
    expect(readDateCell(null)).toEqual({ kind: 'empty' });
    expect(readDateCell(undefined)).toEqual({ kind: 'empty' });
    // 16 cells across the practice sheets, written to make the column look filled.
    expect(readDateCell('-')).toEqual({ kind: 'empty' });
  });

  it('reports a cell it cannot read rather than guessing a day', () => {
    // A stray fragment is not a date at all, and a two-digit year could be 1925 or 2025. Both are
    // handed back for a person to look at: a guessed expiry is worse than an unread one.
    expect(readDateCell('اعتبارا من')).toEqual({ kind: 'unreadable', text: 'اعتبارا من' });
    expect(readDateCell('1/1/25')).toEqual({ kind: 'unreadable', text: '1/1/25' });
  });

  it('refuses a day that is not on the calendar', () => {
    // 31 February rolls into March if anybody builds a Date from it, and a rolled date is a wrong
    // date on a register whose whole purpose is saying when a licence lapses.
    expect(readDateCell('31/2/2025')).toEqual({ kind: 'unreadable', text: '31/2/2025' });
    expect(readDateCell('32/1/2025')).toEqual({ kind: 'unreadable', text: '32/1/2025' });
    expect(readDateCell('1/13/2025')).toEqual({ kind: 'unreadable', text: '1/13/2025' });
  });
});
