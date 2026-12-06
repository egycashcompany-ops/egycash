// عمليات التحويل against gold's own Transfers.jsx: the revert question in gold's modal with a red
// «تراجع» (Transfers.jsx:155), the status filter's «مسودة / مؤكد / مُلغى» (:18), the blank actions
// header and the Undo2 arrow on «تراجع» (:163,166), «تحويل جديد» in the filter row (:174-177), the
// pager only past one page (DataTable.jsx:73), and the editor's «الكل», its grid order, the
// «· عيار 999» bar lines and the printed «سريال السبيكة» / «1000 جم» (:81,90-97,124).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { transferBarLine, transferPrintTable } from '../components/TransferEditorDialog';
import {
  transferRevertQuestion,
  transferStatusOptions,
  transfersHasPager,
} from './GoldTransfersPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldTransfersPage.tsx'), 'utf8');
const editorSource = readFileSync(
  join(here, '..', 'components', 'TransferEditorDialog.tsx'),
  'utf8',
);

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: 12,
  totalItems: totalPages * 12,
  totalPages,
});

describe('transfer revert question', () => {
  it('asks with a red «تراجع», in gold words', () => {
    const q = transferRevertQuestion(ar);
    expect(q.message).toBe('سيُعاد ملكية السبائك إلى المالك السابق. متابعة؟');
    expect(q.confirmLabel).toBe('تراجع');
    expect(q.danger).toBe(true);
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/await confirm\(transferRevertQuestion\(t\)\)/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('transfers list', () => {
  it('offers the status filter in gold words', () => {
    expect(transferStatusOptions(ar)).toEqual([
      { value: 'draft', label: 'مسودة' },
      { value: 'confirmed', label: 'مؤكد' },
      { value: 'reverted', label: 'مُلغى' },
    ]);
    expect(pageSource).toMatch(/options=\{transferStatusOptions\(t\)\}/u);
  });

  it('draws the pager only when there is a second page', () => {
    expect(transfersHasPager(undefined)).toBe(false);
    expect(transfersHasPager(meta(0))).toBe(false);
    expect(transfersHasPager(meta(1))).toBe(false);
    expect(transfersHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/transfersHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });

  it('leaves the actions header blank and reverts under gold’s undo arrow', () => {
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,80}header: '',/u);
    expect(pageSource).toMatch(/leftIcon=\{<UndoIcon /u);
    expect(pageSource).not.toMatch(/ResetIcon/u);
  });

  it('puts «تحويل جديد» in the filter row, not the page header', () => {
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldTransfer\.create">[\s\S]{0,300}gold\.transfers\.new/u,
    );
  });
});

describe('transfer editor', () => {
  it('opens the metal list with «الكل»', () => {
    expect(ar('common.filters.all')).toBe('الكل');
    expect(editorSource).toMatch(/<option value="">\{t\('common\.filters\.all'\)\}<\/option>/u);
  });

  it('keeps gold’s grid: metal beside the first custodian, the blank cell last', () => {
    const metal = editorSource.indexOf("label={t('gold.common.metalType')}");
    const sup1 = editorSource.indexOf("label={t('gold.common.supervisor1')}");
    const sup2 = editorSource.indexOf("label={t('gold.common.supervisor2')}");
    const blank = editorSource.indexOf('<div />', sup2);
    expect(metal).toBeGreaterThan(-1);
    expect(editorSource.slice(metal, sup1)).not.toMatch(/<div \/>/u);
    expect(sup2).toBeGreaterThan(sup1);
    expect(blank).toBeGreaterThan(sup2);
  });

  it('still gates «طباعة / عرض» on goldTransfer.print and keeps the notes box', () => {
    expect(editorSource).toMatch(/<Can permission="goldTransfer\.print">/u);
    expect(editorSource).toMatch(/label=\{t\('gold\.common\.notes'\)\}>\s*<Textarea/u);
  });

  it('writes an approved bar line as «SN · brand · عيار 999»', () => {
    expect(transferBarLine(ar, { serialNumber: 'AB1', brand: 'PAMP', purity: '999.9' })).toBe(
      'AB1 · PAMP · عيار 999.9',
    );
    expect(transferBarLine(ar, { serialNumber: 'AB1', brand: null, purity: '999' })).toBe(
      'AB1 · عيار 999',
    );
    expect(transferBarLine(ar, { serialNumber: 'AB1', brand: '', purity: null })).toBe('AB1');
    expect(editorSource).toMatch(/\{transferBarLine\(t, bar\)\}/u);
  });

  it('prints the bar table in gold words', () => {
    const table = transferPrintTable(ar, [
      { serialNumber: 'AB1', weight: 1000, brand: 'PAMP', purity: '999.9' },
      { serialNumber: 'AB2', weight: 12.5, brand: null, purity: null },
    ]);
    expect(table.head).toEqual(['#', 'سريال السبيكة', 'الوزن', 'الماركة', 'العيار']);
    expect(table.rows).toEqual([
      [1, 'AB1', '1000 جم', 'PAMP', '999.9'],
      [2, 'AB2', '12.5 جم', '', ''],
    ]);
    expect(editorSource).toMatch(/table: transferPrintTable\(t, chosen\)/u);
  });
});
