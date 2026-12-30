// «الأرقام» — the reader's digits, as the shared formatters write them (the owner's decision of
// 8 December 2026).
//
//   • Latin (0-9) is the default for every reader: a fresh store, with nothing stored, reads Latin.
//   • A reader who chose Arabic-Indic (٠-٩) gets them in every date, time, count and relative time
//     the Arabic UI writes through these helpers.
//   • English is Latin either way, byte for byte the same under both choices.
//   • Money is Latin whatever the choice, and so is the Fleet module (its own helpers).
//
// The helpers read the choice from the app's store at call time; `withReaderDigits` sets it there.
import { describe, expect, it } from 'vitest';
import {
  currentDigits,
  formatAmount,
  formatArabicDate,
  formatBusinessDateTime,
  formatDate,
  formatDateTime,
  formatMoney,
  formatMoneyParts,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  readerDateTimeFormat,
  readerNumberFormat,
  toReaderDigits,
  toReaderNumeral,
  withLatinFigures,
} from './format';
import { relativeTimeText } from './relative-time';
import { withReaderDigits } from './reader-digits-fixture';
import { latinDate, latinDateTime, latinNumber } from '../../modules/fleet/lib/fleet-figures';

const ARABIC_INDIC = /[٠-٩]/u;
const LATIN = /[0-9]/u;
const AT = '2026-11-07T10:30:00.000Z';

/** Arabic-Indic digits to Latin, nothing else: what the same text reads in the other system. */
const foldDigits = (text: string): string =>
  text.replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660));

describe('the default', () => {
  it('is Latin for a reader with nothing stored', () => {
    expect(currentDigits()).toBe('latn');
  });

  it('writes Latin dates, times and counts in the Arabic UI', () => {
    for (const text of [
      formatDate(AT, 'ar'),
      formatDateTime(AT, 'ar'),
      formatBusinessDateTime(AT, 'ar'),
      formatNumber(1234.5, 'ar'),
      formatRelativeTime(-3, 'day', 'ar'),
    ]) {
      expect(text, text).toMatch(LATIN);
      expect(text, text).not.toMatch(ARABIC_INDIC);
    }
  });

  it('keeps the Arabic words and marks — only the digits are Latin', () => {
    expect(formatNumber(1234.5, 'ar')).toBe('1,234.5');
    expect(formatRelativeTime(-3, 'day', 'ar')).toBe('قبل 3 أيام');
    expect(formatRelativeTime(-1, 'day', 'ar')).toBe('أمس');
    expect(formatDate(AT, 'ar', { month: 'long', year: 'numeric', timeZone: 'UTC' })).toBe(
      'نوفمبر 2026',
    );
  });

  it('leaves a text with Latin digits as it is', () => {
    expect(toReaderDigits('داخل الخزينة 1', 'ar')).toBe('داخل الخزينة 1');
  });
});

describe('a reader who chose Arabic-Indic digits', () => {
  it('writes Arabic-Indic dates, times, counts and relative times in the Arabic UI', () => {
    withReaderDigits('arab', () => {
      expect(currentDigits()).toBe('arab');
      for (const text of [
        formatDate(AT, 'ar'),
        formatDateTime(AT, 'ar'),
        formatBusinessDateTime(AT, 'ar'),
        formatNumber(1234.5, 'ar'),
        formatRelativeTime(-3, 'day', 'ar'),
        relativeTimeText(Date.parse(AT) - 5 * 60_000, Date.parse(AT), 'ar'),
      ]) {
        expect(text, text).toMatch(ARABIC_INDIC);
        expect(text, text).not.toMatch(LATIN);
      }
      expect(formatNumber(1234.5, 'ar')).toBe('١٬٢٣٤٫٥');
      expect(formatRelativeTime(-3, 'day', 'ar')).toBe('قبل ٣ أيام');
      expect(formatDate(AT, 'ar', { month: 'long', year: 'numeric', timeZone: 'UTC' })).toBe(
        'نوفمبر ٢٠٢٦',
      );
    });
  });

  it('writes the same dates as the default, digit for digit', () => {
    const latin = [
      formatDate(AT, 'ar'),
      formatDateTime(AT, 'ar'),
      formatBusinessDateTime(AT, 'ar'),
    ];
    const arabic = withReaderDigits('arab', () => [
      formatDate(AT, 'ar'),
      formatDateTime(AT, 'ar'),
      formatBusinessDateTime(AT, 'ar'),
    ]);
    expect(arabic.map(foldDigits)).toEqual(latin);
  });

  it('honours the options a screen passes — a percent, a fixed decimal, a negative', () => {
    withReaderDigits('arab', () => {
      expect(formatNumber(0.57, 'ar', { style: 'percent' })).toMatch(/^[^0-9]*٥٧[^0-9]*$/u);
      expect(formatNumber(2.5, 'ar', { minimumFractionDigits: 1 })).toBe('٢٫٥');
      expect(formatNumber(-2, 'ar')).toMatch(/٢/u);
    });
    expect(formatNumber(0.57, 'ar', { style: 'percent' })).toMatch(/57/u);
    expect(formatNumber(0.57, 'ar', { style: 'percent' })).not.toMatch(ARABIC_INDIC);
  });

  it('writes a text that already carries Latin digits in Arabic-Indic', () => {
    withReaderDigits('arab', () => {
      expect(toReaderDigits('داخل الخزينة 1', 'ar')).toBe('داخل الخزينة ١');
      expect(toReaderDigits('0123456789', 'ar')).toBe('٠١٢٣٤٥٦٧٨٩');
    });
  });

  it('hands out formatters in the chosen digits for formatToParts callers', () => {
    withReaderDigits('arab', () => {
      const day = readerDateTimeFormat('ar', { day: '2-digit', timeZone: 'UTC' })
        .formatToParts(new Date(AT))
        .find((part) => part.type === 'day')?.value;
      expect(day).toBe('٠٧');
      expect(readerNumberFormat('ar').format(12)).toBe('١٢');
    });
    expect(readerNumberFormat('ar').format(12)).toBe('12');
  });
});

describe('an Arabic date beside Latin text', () => {
  const DAY = '2026-01-07T10:00:00.000Z';

  it('opens with a right-to-left mark, so its day never leaves the rest of it', () => {
    // Without it `contract.pdf · 07/01/2026` was drawn with the 07 beside the file's name.
    expect(formatDate(DAY, 'ar')).toBe('\u200F07\u200F/01\u200F/2026');
    expect(formatDateTime(DAY, 'ar')).toMatch(/^\u200F07\u200F\/01\u200F\/2026، /u);
    expect(formatBusinessDateTime(DAY, 'ar')).toBe('\u200F07\u200F/01\u200F/2026، 12:00 م');
    expect(formatDate(DAY, 'ar', { dateStyle: 'long' })).toBe('\u200F7 يناير 2026');
    // «الذهب» keeps its Arabic dates in the English interface, where the page itself is Latin.
    expect(formatArabicDate(DAY, 'en')).toBe('\u200F07\u200F/01\u200F/2026');
  });

  it('has none where it opens with a word, or holds numbers only', () => {
    expect(formatDate(DAY, 'ar', { month: 'long', year: 'numeric' })).toBe('يناير 2026');
    expect(formatDate(DAY, 'ar', { day: 'numeric' })).toBe('7');
    expect(
      formatDateTime(DAY, 'ar', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Africa/Cairo',
      }),
    ).toBe('12:00');
  });

  it('is the same text in Arabic-Indic digits, and English has no mark', () => {
    expect(formatDate(DAY, 'en')).toBe('7 Jan 2026');
    withReaderDigits('arab', () => {
      expect(formatDate(DAY, 'ar')).toBe('\u200F٠٧\u200F/٠١\u200F/٢٠٢٦');
      expect(formatDate(DAY, 'ar', { year: 'numeric' })).toBe('٢٠٢٦');
    });
  });
});

describe('a change of digits between two calls', () => {
  // The formatters are cached by TAG: a cache keyed by language alone would go on serving the
  // digits of whichever call came first.
  it('changes the very next figure, both ways', () => {
    const before = formatNumber(42, 'ar');
    const during = withReaderDigits('arab', () => formatNumber(42, 'ar'));
    const after = formatNumber(42, 'ar');
    expect([before, during, after]).toEqual(['42', '٤٢', '42']);

    const dateBefore = formatDateTime(AT, 'ar');
    const dateDuring = withReaderDigits('arab', () => formatDateTime(AT, 'ar'));
    expect(dateDuring).not.toBe(dateBefore);
    expect(formatDateTime(AT, 'ar')).toBe(dateBefore);
  });
});

describe('the English UI', () => {
  it('is Latin and the same byte for byte under both choices', () => {
    const write = (): string[] => [
      formatDate(AT, 'en'),
      formatDateTime(AT, 'en'),
      formatBusinessDateTime(AT, 'en'),
      formatNumber(1234.5, 'en'),
      formatNumber(0.57, 'en', { style: 'percent' }),
      formatRelativeTime(-3, 'day', 'en'),
      toReaderDigits('Camera 7', 'en'),
    ];
    const latin = write();
    const arabic = withReaderDigits('arab', write);
    expect(arabic).toEqual(latin);
    for (const text of latin) expect(text, text).not.toMatch(ARABIC_INDIC);
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
    expect(formatDate(AT, 'en')).toBe('7 Nov 2026');
    expect(formatRelativeTime(-3, 'day', 'en')).toBe('3 days ago');
  });
});

describe('what the choice never reaches', () => {
  // Decision 4: an amount is Latin for every reader.
  it('money is Latin and unchanged under the Arabic-Indic choice', () => {
    const write = (): unknown[] => [
      formatMoney(1250.5, 'EGP', 'ar'),
      formatMoneyParts(1250.5, 'EGP', 'ar'),
      formatAmount(1250.5, 'ar'),
      formatMoney(1250.5, 'EGP', 'en'),
      formatAmount(1250.5, 'en'),
    ];
    const latin = write();
    const arabic = withReaderDigits('arab', write);
    expect(arabic).toEqual(latin);
    expect(JSON.stringify(arabic)).not.toMatch(ARABIC_INDIC);
    expect(withReaderDigits('arab', () => formatAmount(1000, 'ar'))).toBe('1,000');
  });

  // Decision 4: the Fleet module writes its own Latin figures, whatever the reader chose.
  it('the Fleet figures are Latin under the Arabic-Indic choice', () => {
    const write = (): string[] => [latinNumber(1000), latinDate(AT, 'ar'), latinDateTime(AT, 'ar')];
    const latin = write();
    const arabic = withReaderDigits('arab', write);
    expect(arabic).toEqual(latin);
    for (const text of arabic) expect(text, text).not.toMatch(ARABIC_INDIC);
  });

  it('a missing or unreadable value is the placeholder under both choices', () => {
    for (const system of ['latn', 'arab'] as const) {
      withReaderDigits(system, () => {
        expect(formatDate(null, 'ar')).toBe('—');
        expect(formatDateTime('not a date', 'ar')).toBe('—');
        expect(formatBusinessDateTime(undefined, 'ar')).toBe('—');
        expect(formatNumber(null, 'ar')).toBe('—');
      });
    }
  });
});

// ── Round 2 (the owner's answers A–C of 8 December 2026) ─────────────────────────────────────────

/** The marks the two Arabic number formats write around a sign: LRM (Latin), ALM (Arabic-Indic). */
const LRM = '\u200E';
const ALM = '\u061C';

describe('a raw count in the reader’s digits — `toReaderNumeral`', () => {
  it('is the number as it is for the default reader and in English', () => {
    for (const value of [0, 7, 1671, 2.5, -3]) {
      expect(toReaderNumeral(value, 'ar')).toBe(String(value));
      expect(withReaderDigits('arab', () => toReaderNumeral(value, 'en'))).toBe(String(value));
    }
  });

  it('changes only the digits’ shape for a reader who chose Arabic-Indic — never groups', () => {
    withReaderDigits('arab', () => {
      expect(toReaderNumeral(1671, 'ar')).toBe('١٦٧١');
      expect(toReaderNumeral(0, 'ar')).toBe('٠');
      // The decimal mark and the minus are what `ar-EG` writes beside Arabic-Indic digits.
      expect(toReaderNumeral(2.5, 'ar')).toBe('٢٫٥');
      expect(toReaderNumeral(-3, 'ar')).toBe(`${ALM}-٣`);
      expect(toReaderNumeral(2.5, 'ar')).toBe(
        new Intl.NumberFormat('ar-EG', { useGrouping: false }).format(2.5),
      );
      expect(toReaderNumeral(-3, 'ar')).toBe(new Intl.NumberFormat('ar-EG').format(-3));
      // Shape only: where `formatNumber` groups, this keeps the count's own look.
      expect(formatNumber(1671, 'ar')).toBe('١٬٦٧١');
      expect(toReaderNumeral(1671, 'ar')).not.toContain('٬');
    });
  });

  it('takes an override — Latin inside Fleet’s scope, whatever the reader chose', () => {
    withReaderDigits('arab', () => {
      expect(toReaderNumeral(42, 'ar', 'latn')).toBe('42');
      expect(toReaderNumeral(42, 'ar', undefined)).toBe('٤٢');
    });
    expect(toReaderNumeral(42, 'ar', 'arab')).toBe('٤٢');
  });
});

describe('a percentage — `formatPercent`', () => {
  it('writes the percent sign of the reader’s number format, whole by default', () => {
    expect(formatPercent(57, 'ar')).toBe(`57${LRM}%${LRM}`);
    expect(withReaderDigits('arab', () => formatPercent(57, 'ar'))).toBe(`٥٧٪${ALM}`);
    expect(formatPercent(57, 'en')).toBe('57%');
    expect(withReaderDigits('arab', () => formatPercent(57, 'en'))).toBe('57%');
    expect(formatPercent(57.4, 'ar')).toBe(formatPercent(57, 'ar'));
    expect(formatPercent(100, 'ar')).toBe(formatNumber(1, 'ar', { style: 'percent' }));
  });

  it('keeps a fraction when asked, and is the placeholder for no value', () => {
    expect(formatPercent(12.5, 'en', { maximumFractionDigits: 2 })).toBe('12.5%');
    expect(
      withReaderDigits('arab', () => formatPercent(12.5, 'ar', { maximumFractionDigits: 2 })),
    ).toBe(`١٢٫٥٪${ALM}`);
    expect(formatPercent(null, 'ar')).toBe('—');
    expect(formatPercent(undefined, 'en')).toBe('—');
  });
});

describe('a file the browser makes — `withLatinFigures`', () => {
  const write = (): string[] => [
    formatDate(AT, 'ar'),
    formatDateTime(AT, 'ar'),
    formatBusinessDateTime(AT, 'ar'),
    formatNumber(1234.5, 'ar'),
    formatRelativeTime(-3, 'day', 'ar'),
    formatPercent(57, 'ar'),
    toReaderDigits('الخزينة 1', 'ar'),
    toReaderNumeral(1671, 'ar'),
    toReaderNumeral(42, 'ar', 'arab'),
  ];

  it('writes Latin for a reader who chose Arabic-Indic — the same file as the default', () => {
    const latin = write();
    const file = withReaderDigits('arab', () => withLatinFigures(write));
    expect(file).toEqual([...latin.slice(0, -1), '42']);
    expect(JSON.stringify(file)).not.toMatch(ARABIC_INDIC);
    expect(withReaderDigits('arab', () => withLatinFigures(currentDigits))).toBe('latn');
  });

  it('gives the screen its digits back afterwards, nested or not, however the build ends', () => {
    withReaderDigits('arab', () => {
      const inner = withLatinFigures(() => withLatinFigures(() => formatNumber(7, 'ar')));
      expect(inner).toBe('7');
      expect(withLatinFigures(() => [withLatinFigures(() => 1), formatNumber(8, 'ar')])).toEqual([
        1,
        '8',
      ]);
      expect(formatNumber(7, 'ar')).toBe('٧');
      expect(() =>
        withLatinFigures(() => {
          throw new Error('the build failed');
        }),
      ).toThrow('the build failed');
      expect(currentDigits()).toBe('arab');
      expect(formatNumber(9, 'ar')).toBe('٩');
    });
  });

  it('refuses a build that returns a promise — its later half would run outside the wrap', () => {
    const later = Promise.resolve('x');
    expect(() => withLatinFigures(() => later)).toThrow(/synchronous/u);
    expect(withReaderDigits('arab', () => currentDigits())).toBe('arab');
  });

  it('leaves money and English as they were', () => {
    withReaderDigits('arab', () => {
      expect(withLatinFigures(() => formatAmount(1000, 'ar'))).toBe(formatAmount(1000, 'ar'));
      expect(withLatinFigures(() => formatDate(AT, 'en'))).toBe(formatDate(AT, 'en'));
    });
  });
});
