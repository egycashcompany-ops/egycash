// عمليات الدخول against gold's own Receiving.jsx: the revert question in gold's modal with a red
// «تراجع» (Receiving.jsx:333), the status filter's «مسودة / مؤكد / مُلغى» (:19), the list's
// «الشركة» / «طُبع» headers and blank actions header (:338-344), «دخول جديد» in the filter row
// (:352-356), the pager only past one page (DataTable.jsx:73), and the editor's and printed
// receipt's words (:46,49,230,298).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  receivingHasPager,
  receivingRevertQuestion,
  receivingStatusOptions,
} from './GoldReceivingPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldReceivingPage.tsx'), 'utf8');
const editorSource = readFileSync(
  join(here, '..', 'components', 'ReceivingEditorDialog.tsx'),
  'utf8',
);

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: 12,
  totalItems: totalPages * 12,
  totalPages,
});

describe('receiving revert question', () => {
  it('asks with a red «تراجع», in gold words', () => {
    const q = receivingRevertQuestion(ar);
    expect(q.message).toBe('سيُحذف ما تم إدخاله في هذا الإيصال (طالما السبائك لم تتحرك). متابعة؟');
    expect(q.confirmLabel).toBe('تراجع');
    expect(q.danger).toBe(true);
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('receiving list', () => {
  it('offers the status filter in gold words', () => {
    expect(receivingStatusOptions(ar)).toEqual([
      { value: 'draft', label: 'مسودة' },
      { value: 'confirmed', label: 'مؤكد' },
      { value: 'reverted', label: 'مُلغى' },
    ]);
  });

  it('draws the pager only when there is a second page', () => {
    expect(receivingHasPager(undefined)).toBe(false);
    expect(receivingHasPager(meta(0))).toBe(false);
    expect(receivingHasPager(meta(1))).toBe(false);
    expect(receivingHasPager(meta(2))).toBe(true);
  });

  it('heads the columns as gold did, with a blank actions header', () => {
    expect(ar('gold.receiving.colCompany')).toBe('الشركة');
    expect(ar('gold.receiving.colPrinted')).toBe('طُبع');
    expect(pageSource).toMatch(/header: t\('gold\.receiving\.colCompany'\)/u);
    expect(pageSource).toMatch(/header: t\('gold\.receiving\.colPrinted'\)/u);
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,80}header: '',/u);
  });

  it('puts «دخول جديد» in the filter row, not the page header', () => {
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldReceiving\.create">[\s\S]{0,300}gold\.receiving\.new/u,
    );
  });
});

describe('receiving editor words', () => {
  it('labels a bar row and the total as gold did', () => {
    expect(ar('gold.receiving.serial')).toBe('سريال السبيكة');
    expect(ar('gold.receiving.metal')).toBe('النوع');
    expect(ar('gold.receiving.totalWeight')).toBe('الوزن الإجمالي');
    expect(editorSource).toMatch(/label=\{t\('gold\.receiving\.serial'\)\}/u);
    expect(editorSource).toMatch(/label=\{t\('gold\.receiving\.metal'\)\}/u);
    expect(editorSource).toMatch(/\{t\('gold\.receiving\.totalWeight'\)\}:/u);
  });

  it("prints gold's short column heads and company label", () => {
    const head = [
      'gold.receiving.printSerial',
      'gold.receiving.metal',
      'gold.common.purity',
      'gold.common.weight',
      'gold.receiving.printBefore',
      'gold.receiving.printAfter',
      'gold.common.vault',
    ];
    expect(head.map((key) => ar(key))).toEqual([
      'السيريال',
      'النوع',
      'العيار',
      'الوزن',
      'قبل',
      'بعد',
      'الخزينة',
    ]);
    const printed = head.map((key) => `t('${key}')`).join(',\\s*');
    expect(editorSource).toMatch(new RegExp(`'#',\\s*${printed.replace(/[().]/gu, '\\$&')}`, 'u'));
    expect(ar('gold.receiving.printCompany')).toBe('الشركة / مالك الشحنة');
  });

  it('has an English word for every key it added', () => {
    for (const key of [
      'gold.receiving.colCompany',
      'gold.receiving.colPrinted',
      'gold.receiving.serial',
      'gold.receiving.metal',
      'gold.receiving.totalWeight',
      'gold.receiving.printCompany',
      'gold.receiving.printSerial',
      'gold.receiving.printBefore',
      'gold.receiving.printAfter',
      'gold.receiving.filterConfirmed',
      'gold.receiving.filterReverted',
    ]) {
      expect(translate('en', key)).not.toBe(key);
    }
  });
});
