// The key-handover slip — a paper the browser makes, so Latin for everyone, whoever prints it (the
// owner's answer C of 8 December 2026); its date is the one figure the screen writes in the
// reader's digits, so it is written inside the wrap, from the record's own instant.
import { describe, expect, it, vi } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import {
  ARABIC_INDIC_FIGURE,
  builtForBothReaders,
  withReaderDigits,
} from '../../../shared/lib/reader-digits-fixture';
import { fmtDateTime } from './gold-format';
import { keySlipReceipt, printKeySlip, type KeySlipFacts } from './key-slip';

const { written } = vi.hoisted(() => ({ written: [] as string[] }));
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintDocument: (html: string) => {
    written.push(html);
    return {} as Window;
  },
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/** Invented values only. */
const slip: KeySlipFacts = {
  company: 'شركة تجريبية',
  holder: 'مندوب تجريبي',
  vault: 'خزينة تجريبية',
  drawer: t('gold.common.drawerNumber', { number: '12' }),
  handedBy: 'موظف تجريبي',
  at: '2026-11-07T10:30:00.000Z',
  notes: '',
};

describe('the key-handover slip', () => {
  it('names every fact, the date as the screen writes it for the default reader', () => {
    const receipt = keySlipReceipt(slip, t, 'ar');
    expect(receipt.title).toBe(t('gold.keys.printTitle'));
    expect(receipt.meta).toContainEqual([t('gold.common.date'), fmtDateTime(slip.at, 'ar')]);
    expect(receipt.meta).toContainEqual([t('gold.common.drawer'), 'درج 12']);
    expect(receipt.footer).toBe(t('gold.keys.printPledge'));
  });

  it('is the same paper, in Latin digits, for a reader who chose Arabic-Indic', () => {
    const { latin, arabic } = builtForBothReaders(() => keySlipReceipt(slip, t, 'ar'));
    expect(arabic).toEqual(latin);
    expect(JSON.stringify(arabic)).not.toMatch(ARABIC_INDIC_FIGURE);
    // …while the screen beside it writes the same date in the reader's digits.
    expect(withReaderDigits('arab', () => fmtDateTime(slip.at, 'ar'))).toMatch(ARABIC_INDIC_FIGURE);
  });

  it('prints that paper — Latin whoever prints it', () => {
    written.length = 0;
    expect(withReaderDigits('arab', () => printKeySlip(slip, t, 'ar'))).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain(fmtDateTime(slip.at, 'ar'));
    expect(written[0]).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});
