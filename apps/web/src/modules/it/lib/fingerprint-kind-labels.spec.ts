// «شبكة أجهزة البصمة»: the network's log and a machine's activity name each command by its kind,
// through `it.fp.kind.<kind>`. A kind without a label would show the raw key on screen, so every
// kind the API can make has one, in both languages.
import { describe, expect, it } from 'vitest';
import { IT_FP_COMMAND_KINDS } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';

describe('every fingerprint command kind has its label', () => {
  it.each(IT_FP_COMMAND_KINDS)('%s, in English and Arabic', (kind) => {
    const key = `it.fp.kind.${kind}`;
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, key), `${locale}: ${key}`).not.toBe(key);
    }
  });
});
