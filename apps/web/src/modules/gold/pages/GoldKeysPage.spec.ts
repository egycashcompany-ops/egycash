// المفاتيح against gold's own Keys.jsx: the return and delete questions in gold's modal with
// «استرجاع» and a red «حذف» (Keys.jsx:55-56), the counters' «—» until the overview is known
// (:81-83), the «إدارة المفاتيح» title (:79), «تسليم مفتاح» right after the status select (:86), the row icons'
// hover names and blank actions header (:68-72), the pager only past one page (DataTable.jsx:73),
// and the dialog's placeholders, split footer and «تسليم المفتاح» (:97-113).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type GoldKeysOverviewDto, type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  keysDeleteQuestion,
  keysHasPager,
  keysOverviewItems,
  keysReturnQuestion,
} from './GoldKeysPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldKeysPage.tsx'), 'utf8');

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: 12,
  totalItems: totalPages * 12,
  totalPages,
});

describe('keys questions', () => {
  it('asks to take a key back with «استرجاع», not red', () => {
    const q = keysReturnQuestion(ar, { drawerNumber: 4, representativeName: 'أحمد' });
    expect(q.message).toBe('استرجاع مفتاح الدرج 4 من أحمد؟');
    expect(q.confirmLabel).toBe('استرجاع');
    expect(q.danger).toBeUndefined();
    expect(q.title).toBeUndefined();
  });

  it('asks to delete with a red «حذف»', () => {
    const q = keysDeleteQuestion(ar);
    expect(q.message).toBe('حذف هذا السجل نهائيًا؟');
    expect(q.confirmLabel).toBe('حذف');
    expect(q.danger).toBe(true);
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('keys counters', () => {
  it('show the muted dash, never an invented 0, while the overview is unknown', () => {
    const items = keysOverviewItems(ar, undefined);
    expect(items.map((i) => i.label)).toEqual([
      'مفاتيح مُسلّمة',
      'مفاتيح غير مُسلّمة',
      'إجمالي الأدراج (المفاتيح)',
    ]);
    for (const item of items) expect('value' in item).toBe(false);
  });

  it('show the real numbers, zero included, once it arrives', () => {
    const overview: GoldKeysOverviewDto = {
      handedOver: 0,
      notHandedOver: 1250,
      totalDrawers: 1250,
      byDrawer: {},
    };
    expect(keysOverviewItems(ar, overview).map((i) => i.value)).toEqual(['0', '1,250', '1,250']);
  });
});

describe('keys list', () => {
  it('is titled «إدارة المفاتيح»', () => {
    expect(ar('gold.keys.title')).toBe('إدارة المفاتيح');
    expect(pageSource).toMatch(/title=\{t\('gold\.keys\.title'\)\}/u);
  });

  it('puts «تسليم مفتاح» right after the status select, not the page header', () => {
    expect(pageSource).not.toMatch(/actions=\{/u);
    // Beside the select as a FilterBar child — `trailing` is `ms-auto` and would push it away.
    expect(pageSource).not.toMatch(/trailing=\{/u);
    expect(pageSource).toMatch(
      /<\/Select>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<Can permission="goldKey\.create">[\s\S]{0,300}gold\.keys\.new[\s\S]{0,120}<\/Can>\s*<\/FilterBar>/u,
    );
  });

  it('leaves the actions header blank and names each row icon on hover', () => {
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,120}header: '',/u);
    expect(pageSource).toMatch(/title=\{t\('gold\.keys\.printSlip'\)\}/u);
    expect(pageSource).toMatch(/title=\{t\('gold\.keys\.return'\)\}/u);
    expect(pageSource).toMatch(/title=\{t\('gold\.common\.delete'\)\}/u);
    expect(ar('gold.keys.printSlip')).toBe('طباعة الإيصال');
    expect(ar('gold.keys.return')).toBe('استرجاع المفتاح');
  });

  it('draws the pager only when there is a second page', () => {
    expect(keysHasPager(undefined)).toBe(false);
    expect(keysHasPager(meta(0))).toBe(false);
    expect(keysHasPager(meta(1))).toBe(false);
    expect(keysHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/keysHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });
});

describe('keys handover dialog', () => {
  it('uses gold words for its placeholders and its submit', () => {
    expect(ar('gold.keys.selectVault')).toBe('اختر الخزينة…');
    expect(ar('gold.keys.selectDrawer')).toBe('اختر الدرج…');
    expect(ar('gold.keys.submit')).toBe('تسليم المفتاح');
    expect(pageSource).toMatch(/\{t\('gold\.keys\.submit'\)\}/u);
  });

  it('keeps print apart from cancel and submit', () => {
    expect(pageSource).toMatch(
      /justify-between[\s\S]{0,400}gold\.keys\.printSlip[\s\S]{0,200}<span className="flex gap-2">[\s\S]{0,120}gold\.common\.cancel/u,
    );
  });
});
