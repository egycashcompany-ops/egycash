// «الأرقام» on the attendance views (the owner's answer B of 8 December 2026): every clock,
// duration, hour tick, count and share the views build by hand is in the reader's digits — Latin by
// default, exactly as before; Arabic-Indic for an Arabic reader who chose them, so a row reads in
// one system beside its day label; Latin in English whatever the reader chose.
import { afterEach, describe, expect, it } from 'vitest';
import { store } from '../../../../store';
import { setLocale } from '../../../../store/localeSlice';
import { withReaderDigits } from '../../../../shared/lib/reader-digits-fixture';
import { formatPercent } from '../../../../shared/lib/format';
import {
  clock,
  dayLabel,
  duration,
  hm,
  hourTick,
  num,
  numeral,
  percentText,
  readerDigits,
  shortDuration,
  timeSpan,
} from './view-format';

const inLanguage = <T>(locale: 'ar' | 'en', run: () => T): T => {
  const before = store.getState().locale.locale;
  store.dispatch(setLocale(locale));
  try {
    return run();
  } finally {
    store.dispatch(setLocale(before));
  }
};

const figures = (): string[] => [
  clock(17 * 60 + 5),
  timeSpan(9 * 60, 17 * 60),
  hourTick(9 * 60),
  duration(7 * 60 + 49),
  shortDuration(42),
  num(1204),
  numeral(1204),
  percentText(57),
  readerDigits('09:00'),
  hm(8 * 60 + 18, store.getState().locale.locale),
];

describe('attendance view figures — the reader’s digits', () => {
  afterEach(() => {
    store.dispatch(setLocale('ar'));
  });

  it('read as they always did by default, in Latin', () => {
    expect(inLanguage('ar', figures)).toEqual([
      '5:05 م',
      '9:00 ص – 5:00 م',
      '9 ص',
      '7:49',
      '0:42',
      '1,204',
      '1204',
      formatPercent(57, 'ar'),
      '09:00',
      '8 س 18 د',
    ]);
  });

  it('are Arabic-Indic for an Arabic reader who chose them — a count never grouped that was not', () => {
    const arab = withReaderDigits('arab', () => inLanguage('ar', figures));
    expect(arab).toEqual([
      '٥:٠٥ م',
      '٩:٠٠ ص – ٥:٠٠ م',
      '٩ ص',
      '٧:٤٩',
      '٠:٤٢',
      '١٬٢٠٤',
      '١٢٠٤',
      withReaderDigits('arab', () => formatPercent(57, 'ar')),
      '٠٩:٠٠',
      '٨ س ١٨ د',
    ]);
    // …in the same system as the day label beside them.
    expect(
      withReaderDigits('arab', () => inLanguage('ar', () => dayLabel('2026-11-16', 'ar'))),
    ).toMatch(/[٠-٩]/u);
  });

  it('are Latin in English whatever the reader chose', () => {
    const english = withReaderDigits('arab', () => inLanguage('en', figures));
    expect(english.join(' ')).not.toMatch(/[٠-٩]/u);
    expect(english[0]).toBe('5:05 PM');
    expect(english[5]).toBe('1,204');
  });
});
