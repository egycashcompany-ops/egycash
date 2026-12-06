// عمليات الخروج against gold's own Delivery.jsx: the revert question in gold's modal with a red
// «تراجع» (Delivery.jsx:132), the status filter's «مسودة / مؤكد / مُلغى» (:18), the list's
// «رقم الأمر» / «طُبع» headers and blank actions header (:135,140,141), «خروج جديد» in the filter row
// (:152-156), the pager only past one page (DataTable.jsx:73), and the editor's «الكل», one-line
// «ملاحظات» and «· عيار 999» bar lines (:81,95,99).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { deliveryBarLine } from '../components/DeliveryEditorDialog';
import {
  deliveryHasPager,
  deliveryRevertQuestion,
  deliveryStatusOptions,
} from './GoldDeliveryPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldDeliveryPage.tsx'), 'utf8');
const editorSource = readFileSync(
  join(here, '..', 'components', 'DeliveryEditorDialog.tsx'),
  'utf8',
);

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: 12,
  totalItems: totalPages * 12,
  totalPages,
});

describe('delivery revert question', () => {
  it('asks with a red «تراجع», in gold words', () => {
    const q = deliveryRevertQuestion(ar);
    expect(q.message).toBe('سيُعاد السبائك إلى أماكنها قبل الخروج. متابعة؟');
    expect(q.confirmLabel).toBe('تراجع');
    expect(q.danger).toBe(true);
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('delivery list', () => {
  it('offers the status filter in gold words', () => {
    expect(deliveryStatusOptions(ar)).toEqual([
      { value: 'draft', label: 'مسودة' },
      { value: 'confirmed', label: 'مؤكد' },
      { value: 'reverted', label: 'مُلغى' },
    ]);
  });

  it('draws the pager only when there is a second page', () => {
    expect(deliveryHasPager(undefined)).toBe(false);
    expect(deliveryHasPager(meta(0))).toBe(false);
    expect(deliveryHasPager(meta(1))).toBe(false);
    expect(deliveryHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/deliveryHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });

  it('heads the columns as gold did, with a blank actions header', () => {
    expect(ar('gold.delivery.colNumber')).toBe('رقم الأمر');
    expect(ar('gold.receiving.colPrinted')).toBe('طُبع');
    expect(pageSource).toMatch(/header: t\('gold\.delivery\.colNumber'\)/u);
    expect(pageSource).toMatch(/header: t\('gold\.receiving\.colPrinted'\)/u);
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,80}header: '',/u);
  });

  it('puts «خروج جديد» in the filter row, not the page header', () => {
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldDelivery\.create">[\s\S]{0,300}gold\.delivery\.new/u,
    );
  });
});

describe('delivery editor words', () => {
  it('keeps «رقم أمر الخروج» on the editor field', () => {
    expect(ar('gold.delivery.number')).toBe('رقم أمر الخروج');
    expect(editorSource).toMatch(/label=\{t\('gold\.delivery\.number'\)\}/u);
  });

  it('opens the metal list with «الكل»', () => {
    expect(ar('common.filters.all')).toBe('الكل');
    expect(editorSource).toMatch(/<option value="">\{t\('common\.filters\.all'\)\}<\/option>/u);
  });

  it('keeps «ملاحظات» a one-line field in the grid, as gold did', () => {
    expect(editorSource).not.toMatch(/Textarea/u);
    expect(editorSource).toMatch(/label=\{t\('gold\.common\.notes'\)\}>\s*<Input/u);
  });

  it('writes an approved bar line as «SN · brand · عيار 999»', () => {
    expect(deliveryBarLine(ar, { serialNumber: 'AB1', brand: 'PAMP', purity: '999.9' })).toBe(
      'AB1 · PAMP · عيار 999.9',
    );
    expect(deliveryBarLine(ar, { serialNumber: 'AB1', brand: null, purity: '999' })).toBe(
      'AB1 · عيار 999',
    );
    expect(deliveryBarLine(ar, { serialNumber: 'AB1', brand: '', purity: null })).toBe('AB1');
  });

  it('has an English word for every key it added', () => {
    for (const key of ['gold.delivery.colNumber', 'gold.delivery.barPurity']) {
      expect(translate('en', key)).not.toBe(key);
    }
  });
});
