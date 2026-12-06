// المندوبون against gold's own Representatives.jsx: the delete question in gold's modal with its
// default «تأكيد», not red (:49), the blank actions header and the column drawn only for a user who
// may manage delegates (:59-60), «مندوب جديد» in the table's toolbar row beside the search (:85),
// and the pager only past one page (DataTable.jsx:73).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  representativeActionsShown,
  representativeDeleteQuestion,
  representativesHasPager,
} from './GoldRepresentativesPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldRepresentativesPage.tsx'), 'utf8');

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

describe('representatives delete question', () => {
  it("asks in gold's words, with the modal's default «تأكيد», not red", () => {
    const q = representativeDeleteQuestion(ar, 'أحمد علي');
    expect(q.message).toBe('حذف المندوب "أحمد علي"؟');
    expect(q.confirmLabel).toBeUndefined();
    expect(q.danger).toBeUndefined();
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('representatives list', () => {
  it('draws the pager only when there is a second page', () => {
    expect(representativesHasPager(undefined)).toBe(false);
    expect(representativesHasPager(meta(0))).toBe(false);
    expect(representativesHasPager(meta(1))).toBe(false);
    expect(representativesHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/representativesHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });

  it('builds the actions column only for a user who may edit or delete, with a blank header', () => {
    expect(representativeActionsShown(holding())).toBe(false);
    expect(representativeActionsShown(holding('goldRepresentative.create'))).toBe(false);
    expect(representativeActionsShown(holding('goldRepresentative.edit'))).toBe(true);
    expect(representativeActionsShown(holding('goldRepresentative.delete'))).toBe(true);
    expect(pageSource).toMatch(/if \(representativeActionsShown\(can\)\) \{\s*columns\.push\(/u);
    expect(pageSource).toMatch(/key: 'actions',[\s\S]{0,120}header: '',/u);
    expect(pageSource).not.toMatch(/gold\.common\.actions/u);
  });

  it('puts «مندوب جديد» in the filter row beside the search, not the page header', () => {
    expect(ar('gold.representatives.new')).toBe('مندوب جديد');
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldRepresentative\.create">[\s\S]{0,300}gold\.representatives\.new/u,
    );
    expect(pageSource).toMatch(
      /placeholder=\{t\('gold\.representatives\.searchPlaceholder'\)\}\s*className="min-w-\[200px\] flex-1"/u,
    );
  });
});
