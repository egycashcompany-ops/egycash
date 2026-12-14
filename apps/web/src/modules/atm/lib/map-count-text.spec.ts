// Machine counts in words (spec §9.4, DM-21): the five forms by `n % 100`, in both locales.
import { describe, expect, it } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { machineCountForm, machineCountText, zoneLabelCountText } from './map-count-text';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

const text = (n: number, locale: Locale): string =>
  machineCountText(n, (key, params) => translate(locale, key, params), locale);

describe('machineCountText', () => {
  it('chooses the form by DM-21’s rule', () => {
    const forms = [0, 1, 2, 3, 10, 11, 100, 101, 102, 103, 111, 1003].map(machineCountForm);
    expect(forms).toEqual([
      'zero',
      'one',
      'two',
      'few',
      'few',
      'many',
      'many',
      'many',
      'many',
      'few',
      'many',
      'few',
    ]);
  });

  // «الأرقام»: as a reader who chose Arabic-Indic digits reads it; Latin, the default, just below.
  it('reads in Arabic, with Arabic-Indic digits', () => {
    expect(
      withReaderDigits('arab', () =>
        [0, 1, 2, 3, 10, 11, 100, 101, 102, 103, 111, 1003].map((n) => text(n, 'ar')),
      ),
    ).toEqual([
      'لا ماكينات',
      'ماكينة واحدة',
      'ماكينتان',
      '٣ ماكينات',
      '١٠ ماكينات',
      '١١ ماكينة',
      '١٠٠ ماكينة',
      '١٠١ ماكينة',
      '١٠٢ ماكينة',
      '١٠٣ ماكينات',
      '١١١ ماكينة',
      '١٬٠٠٣ ماكينات',
    ]);
  });

  it('reads in Arabic, with Latin digits by default', () => {
    expect([3, 11, 1003].map((n) => text(n, 'ar'))).toEqual([
      '3 ماكينات',
      '11 ماكينة',
      '1,003 ماكينات',
    ]);
  });

  it('reads in English', () => {
    expect([0, 1, 2, 3, 10, 11, 100, 101, 102, 103, 111, 1003].map((n) => text(n, 'en'))).toEqual([
      'No machines',
      '1 machine',
      '2 machines',
      '3 machines',
      '10 machines',
      '11 machines',
      '100 machines',
      '101 machines',
      '102 machines',
      '103 machines',
      '111 machines',
      '1,003 machines',
    ]);
  });
});

describe('zoneLabelCountText', () => {
  it('writes the label’s count in the UI’s digits, as the cluster bubbles beside it', () => {
    expect(zoneLabelCountText(37, 'ar')).toBe('37');
    expect(zoneLabelCountText(2595, 'ar')).toBe('2,595');
    // «الأرقام»: Arabic-Indic for a reader who chose them, as the bubbles beside it.
    expect(withReaderDigits('arab', () => zoneLabelCountText(37, 'ar'))).toBe('٣٧');
    expect(withReaderDigits('arab', () => zoneLabelCountText(2595, 'ar'))).toBe('٢٬٥٩٥');
    expect(zoneLabelCountText(37, 'en')).toBe('37');
  });
});
