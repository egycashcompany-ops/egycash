// الشركات والصناديق against gold's own Companies.jsx: the delete question in gold's modal with its
// default «تأكيد», not red (:58-60), the blank actions header and the column drawn only for a user
// who may manage owners (:70-77), «شركة جديدة» in the table's toolbar row beside «كل الأنواع»
// (:96-99), the type filter naming one pick and counting several (MultiSelect.jsx:11), the pager only past one page
// (DataTable.jsx:73), and the dialog's 5 MB logo guard (:45).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { LOGO_MAX_BYTES, logoTooLarge } from '../components/CompanyDialog';
import {
  companiesHasPager,
  companyActionsShown,
  companyDeleteQuestion,
  typeFilterNamesPick,
} from './GoldCompaniesPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldCompaniesPage.tsx'), 'utf8');
const dialogSource = readFileSync(join(here, '..', 'components', 'CompanyDialog.tsx'), 'utf8');

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: 12,
  totalItems: totalPages * 12,
  totalPages,
});

const holding =
  (...granted: string[]) =>
  (permission: string): boolean =>
    granted.includes(permission);

describe('companies delete question', () => {
  it("asks in gold's words, with the modal's default «تأكيد», not red", () => {
    const q = companyDeleteQuestion(ar, 'شركة النور');
    expect(q.message).toBe('حذف الشركة "شركة النور"؟');
    expect(q.confirmLabel).toBeUndefined();
    expect(q.danger).toBeUndefined();
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('companies list', () => {
  it('draws the pager only when there is a second page', () => {
    expect(companiesHasPager(undefined)).toBe(false);
    expect(companiesHasPager(meta(0))).toBe(false);
    expect(companiesHasPager(meta(1))).toBe(false);
    expect(companiesHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/companiesHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });

  it('builds the actions column only for a user who may edit or delete, with a blank header', () => {
    expect(companyActionsShown(holding())).toBe(false);
    expect(companyActionsShown(holding('goldCompany.view', 'goldCompany.create'))).toBe(false);
    expect(companyActionsShown(holding('goldCompany.edit'))).toBe(true);
    expect(companyActionsShown(holding('goldCompany.delete'))).toBe(true);
    expect(pageSource).toMatch(/if \(companyActionsShown\(can\)\) \{\s*columns\.push\(/u);
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,120}header: '',/u);
    expect(pageSource).not.toMatch(/gold\.common\.actions/u);
  });

  it('puts «شركة جديدة» in the filter row, not the page header', () => {
    expect(ar('gold.companies.new')).toBe('شركة جديدة');
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldCompany\.create">[\s\S]{0,300}gold\.companies\.new/u,
    );
  });

  it('names ONE picked type on the «كل الأنواع» filter and counts two or more', () => {
    expect(ar('gold.common.allTypes')).toBe('كل الأنواع');
    expect(typeFilterNamesPick([])).toBe(false);
    expect(typeFilterNamesPick(['company'])).toBe(true);
    // Gold wrote «2 محدد» here, never «شركة, صندوق استثماري».
    expect(typeFilterNamesPick(['company', 'fund'])).toBe(false);
    expect(typeFilterNamesPick(['company', 'fund', 'other'])).toBe(false);
    expect(pageSource).toMatch(
      /label=\{t\('gold\.common\.allTypes'\)\}[\s\S]{0,700}showSelectedValues=\{typeFilterNamesPick\(types\)\}/u,
    );
  });
});

describe('company logo', () => {
  it('refuses an image over 5 MB before uploading, in gold words', () => {
    expect(LOGO_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(logoTooLarge({ size: LOGO_MAX_BYTES })).toBe(false);
    expect(logoTooLarge({ size: LOGO_MAX_BYTES + 1 })).toBe(true);
    expect(ar('gold.companies.logoTooLarge')).toBe('حجم الصورة كبير (الحد 5MB)');
    expect(translate('en', 'gold.companies.logoTooLarge')).not.toBe('gold.companies.logoTooLarge');
    // The guard runs before the request, not after the server refuses.
    expect(dialogSource).toMatch(
      /if \(logoTooLarge\(file\)\) \{[\s\S]{0,120}return;\s*\}\s*setUploading\(true\);/u,
    );
  });
});
