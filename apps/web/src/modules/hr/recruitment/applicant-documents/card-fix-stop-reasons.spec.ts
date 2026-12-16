// «إصلاح صور البطاقات» says WHY a run stopped. On production after the merge the worker had no
// reader set up, and the window said «the reader stopped answering», which sends people to a
// reader that is fine (owner, 2026-12-16: «i tried the fix all button and it gives me this error»).
// Checked by source: each reason the server can give has its own words, in both languages.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const DIALOG = code(readFileSync(resolve(HERE, './components/CardAutoFixDialog.tsx'), 'utf8'));

describe('why a run stopped', () => {
  it.each([
    ['readerNotSetUp', 'hr.applicantDocuments.cardFix.readerNotSetUp'],
    ['readerDown', 'hr.applicantDocuments.cardFix.readerDown'],
  ])('a stop for %s shows its own words', (reason, key) => {
    expect(DIALOG).toContain(`run.stopReason === '${reason}'`);
    expect(DIALOG).toContain(`t('${key}')`);
  });

  it.each([
    'hr.applicantDocuments.cardFix.readerNotSetUp',
    'hr.applicantDocuments.cardFix.readerDown',
    'hr.applicantDocuments.cardFix.stoppedByUser',
  ])('%s exists in both languages', (key) => {
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, key), `${key} ${locale}`).not.toBe(key);
    }
  });

  it('names the setting the worker is missing, so whoever reads it knows what to set', () => {
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, 'hr.applicantDocuments.cardFix.readerNotSetUp')).toContain(
        'NATIONAL_ID_OCR_URL',
      );
    }
  });
});
