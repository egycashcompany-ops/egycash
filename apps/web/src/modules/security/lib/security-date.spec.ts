// The one thing a security date has to do: read the same way everywhere.
//
// The bug this helper replaces was invisible in the source and invisible in a snapshot — the
// Arabic formatter's output LOOKED like `31/01/2027` in a terminal and rendered «312027/01/» in
// the browser, because the difference is three control characters nobody can see. So the first
// rule below is about a character count, not about a shape: a date that carries no bidi mark
// cannot be re-ordered by anything downstream, whatever direction the cell around it runs in.
import { describe, expect, it } from 'vitest';
import { securityDate, securityDateTime } from './security-date';

/** Right-to-left mark, left-to-right mark, Arabic letter mark — what `ar-EG` puts in a date. */
const BIDI = /[\u200e\u200f\u061c]/u;

describe('securityDate', () => {
  it('writes a stored date as 31/01/2027', () => {
    // «31/01/2027» — the owner's own answer of 2026-12-28, and the shape every date in his own
    // sheets is written in.
    expect(securityDate('2027-01-31')).toBe('31/01/2027');
    expect(securityDate('2026-11-02')).toBe('02/11/2026');
  });

  it('carries no direction mark, so nothing downstream can re-order it', () => {
    // This is the whole bug. `formatDate('2027-01-31', 'ar')` is `31\u200F/01\u200F/2027`, and
    // the `dir="ltr"` span every register wraps a date in renders that as «312027/01/».
    expect(BIDI.test(securityDate('2027-01-31'))).toBe(false);
    expect(BIDI.test(securityDateTime('2027-01-31T14:30:00Z'))).toBe(false);
  });

  it('re-orders a stored day rather than parsing it, so it cannot drift a day', () => {
    // `new Date('2027-01-31')` is midnight UTC; formatted in a timezone behind UTC that is the
    // 30th. A calendar date has no timezone, so its three parts are simply moved.
    expect(securityDate('2027-01-01')).toBe('01/01/2027');
    expect(securityDate('2027-12-31')).toBe('31/12/2027');
  });

  it('is the same date for every reader, whatever «الأرقام» they chose', () => {
    // The owner's instruction: «اي تواريخ مكتوبه هتبقا مكتوبه بال english». The shared
    // `formatDate` writes ٣١‏/٠١‏/٢٠٢٧ for a reader on Arabic-Indic digits; this never does.
    expect(securityDate('2027-01-31')).toMatch(/^[0-9/]+$/u);
  });

  it('reads an em-dash for a date that is not there', () => {
    expect(securityDate(null)).toBe('—');
    expect(securityDate(undefined)).toBe('—');
    expect(securityDate('not a date')).toBe('—');
  });
});

describe('securityDateTime', () => {
  it('writes a moment as the same day/month/year, then the hour', () => {
    // The SHAPE is what is pinned, not the hour: the helper writes in the reader's own timezone,
    // as the shared `formatDateTime` these call sites used has always done, and a spec that
    // asserted «14:30» would be asserting the timezone of whichever machine ran it.
    expect(securityDateTime('2027-01-31T14:30:00Z')).toMatch(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/u);
  });

  it('reads an em-dash for a moment that is not there', () => {
    expect(securityDateTime(null)).toBe('—');
    expect(securityDateTime(undefined)).toBe('—');
  });
});
