// Gold's dates and «الأرقام» (the owner's decision of 8 December 2026).
//
// Gold writes its dates with ARABIC month names in either interface language, as the gold system
// did. Their digits follow the reader's choice only where the choice applies — the Arabic
// interface (decision 3: «In English UI the digits are Latin anyway»). Before this, gold handed the
// shared formatter a fixed `'ar'`, so a reader who chose Arabic-Indic and switched to English read
// «٧ نوفمبر ٢٠٢٦» in an English table, where the dates had always been Latin.
import { describe, expect, it } from 'vitest';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import {
  fmtCount,
  fmtDate,
  fmtDateTime,
  fmtDecimal2,
  fmtNumber,
  fmtPercent,
  fmtWeightValue,
} from './gold-format';
import { withLatinFigures } from '../../../shared/lib/format';

const ISO = '2026-11-07T10:00:00.000Z';
const ARABIC_INDIC = /[٠-٩]/u;
const LATIN = /[0-9]/u;

/** What gold wrote before «الأرقام», in both languages: Arabic month names, Latin digits. */
const BEFORE_DATE = new Date(ISO).toLocaleDateString('ar-EG-u-nu-latn', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});
const BEFORE_DATE_TIME = new Date(ISO).toLocaleString('ar-EG-u-nu-latn', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** What opens an Arabic date, so it reads as one piece in the English interface too (`asOneDate`). */
const MARK = '\u200F';

describe('gold dates — Arabic month names, the reader’s digits in Arabic only', () => {
  it('reads as it always did by default, in either interface: Arabic month names, Latin digits', () => {
    for (const locale of ['ar', 'en'] as const) {
      expect(fmtDate(ISO, locale), locale).toBe(`${MARK}${BEFORE_DATE}`);
      expect(fmtDateTime(ISO, locale), locale).toBe(`${MARK}${BEFORE_DATE_TIME}`);
    }
    expect(BEFORE_DATE).toContain('نوفمبر');
    expect(BEFORE_DATE).not.toMatch(ARABIC_INDIC);
  });

  it('writes Arabic-Indic in the Arabic interface for a reader who chose them', () => {
    withReaderDigits('arab', () => {
      expect(fmtDate(ISO, 'ar')).toContain('نوفمبر');
      expect(fmtDate(ISO, 'ar')).toContain('٢٠٢٦');
      expect(fmtDate(ISO, 'ar')).not.toMatch(LATIN);
      expect(fmtDateTime(ISO, 'ar')).toMatch(ARABIC_INDIC);
      expect(fmtDateTime(ISO, 'ar')).not.toMatch(LATIN);
    });
  });

  it('stays Latin in the English interface whatever the reader chose', () => {
    withReaderDigits('arab', () => {
      expect(fmtDate(ISO, 'en')).toBe(`${MARK}${BEFORE_DATE}`);
      expect(fmtDateTime(ISO, 'en')).toBe(`${MARK}${BEFORE_DATE_TIME}`);
      expect(fmtDate(ISO, 'en')).not.toMatch(ARABIC_INDIC);
      expect(fmtDateTime(ISO, 'en')).not.toMatch(ARABIC_INDIC);
    });
  });

  it('writes a dash for no date, in either interface', () => {
    for (const locale of ['ar', 'en'] as const) {
      for (const none of [null, undefined, '']) {
        expect(fmtDate(none, locale)).toBe('—');
        expect(fmtDateTime(none, locale)).toBe('—');
      }
    }
  });
});

// Gold's weights and counts are quantities: they follow the reader too (the owner's answer B of
// 8 December 2026) — Latin by default, grouped as gold grouped them — and a paper, built inside
// `withLatinFigures`, is Latin for everyone.
describe('gold weights and counts — the reader’s digits on the screen, Latin on the paper', () => {
  it('reads as it always did by default', () => {
    expect(fmtNumber(1234)).toBe('1,234');
    expect(fmtWeightValue(1234.567)).toBe('1,234.57');
    expect(fmtDecimal2(1234.5)).toBe('1,234.50');
    expect(fmtCount(1234)).toBe('1234');
  });

  it('writes Arabic-Indic for a reader who chose them', () => {
    withReaderDigits('arab', () => {
      expect(fmtNumber(1234)).toBe('١٬٢٣٤');
      expect(fmtDecimal2(1234.5)).toBe('١٬٢٣٤٫٥٠');
      expect(fmtCount(1234)).toBe('١٢٣٤');
      expect(fmtPercent(57)).toContain('٥٧٪');
    });
  });

  it('is Latin on a paper whatever the reader chose', () => {
    withReaderDigits('arab', () => {
      expect(withLatinFigures(() => fmtDecimal2(1234.5))).toBe('1,234.50');
      expect(withLatinFigures(() => fmtCount(7))).toBe('7');
    });
  });
});
