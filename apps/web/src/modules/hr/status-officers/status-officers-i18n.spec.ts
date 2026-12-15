// Every counted phrase of «مسؤولو المواقف» has all five of its forms in BOTH catalogs.
//
// A missing key does not throw — `translate` falls back to the key itself — so without this test a
// reader would see `hr.statusOfficers.unsettledCount.many` on the group card at the first count of
// eleven. The list is written out rather than derived from the catalog, as the Operations catalog
// test does, so it proves the catalog holds what the screens ask for.
import { describe, expect, it } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { PLURAL_FORMS } from '../../../shared/lib/plural';

const LOCALES: Locale[] = ['en', 'ar'];

const COUNTED = [
  'hr.statusOfficers.card.members',
  'hr.statusOfficers.preview.count',
  'hr.statusOfficers.unsettledCount',
  'hr.statusOfficers.noWorkingHoursCount',
];

describe('status officer counted phrases', () => {
  it.each(LOCALES)('has all five forms of each in %s', (locale) => {
    for (const key of COUNTED) {
      for (const form of PLURAL_FORMS) {
        const full = `${key}.${form}`;
        expect(translate(locale, full), full).not.toBe(full);
      }
      // The flat key is gone: a caller left on it would show the key itself.
      expect(translate(locale, key), key).toBe(key);
    }
  });

  it('puts the number in every form but one and two', () => {
    for (const locale of LOCALES) {
      for (const key of COUNTED) {
        for (const form of ['few', 'many', 'other'] as const) {
          expect(
            translate(locale, `${key}.${form}`, { count: '7' }),
            `${locale} ${key}.${form}`,
          ).toContain('7');
        }
      }
    }
  });
});

// The officers picker's badges (design §4.9): plain keys, each asked for by the picker alone.
const BADGES = [
  'hr.statusOfficers.officers.accountActive',
  'hr.statusOfficers.officers.accountInactive',
  'hr.statusOfficers.officers.notServing',
];

describe('status officer picker badges', () => {
  it.each(LOCALES)('are worded in %s', (locale) => {
    for (const key of BADGES) expect(translate(locale, key), key).not.toBe(key);
  });
});
