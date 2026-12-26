// مستخدمو بوابة العملاء against gold's own PortalUsers.jsx: the pencil on every row that opens the
// form on that login (:28, :55), the «الهاتف» column fourth in gold's order (:47-51), one
// «نشط / غير نشط» badge (:51), the red «حذف» question in gold's modal (:39), «مستخدم جديد» in the
// toolbar beside the search (:66-67), the whole list on one page (:64), and the form's own «الحالة»
// on an existing login (:77).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_PAGE_SIZE, type PageMeta } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  portalAccountDeleteQuestion,
  portalAccountStatusBadge,
  portalAccountsHasPager,
} from './GoldPortalAccountsPage';
import {
  portalAccountFormStatus,
  portalAccountNameChange,
  portalAccountStatusChange,
  savePortalAccountEdit,
  splitPortalAccountName,
} from '../components/PortalAccountDialog';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldPortalAccountsPage.tsx'), 'utf8');
const dialogSource = readFileSync(
  join(here, '..', 'components', 'PortalAccountDialog.tsx'),
  'utf8',
);

const meta = (totalPages: number): PageMeta => ({
  page: 1,
  pageSize: MAX_PAGE_SIZE,
  totalItems: totalPages * MAX_PAGE_SIZE,
  totalPages,
});

describe('portal users list', () => {
  it("reads gold's words: title, button, empty state, search", () => {
    expect(ar('gold.portalAccounts.title')).toBe('مستخدمو بوابة العملاء');
    expect(ar('gold.portalAccounts.new')).toBe('مستخدم جديد');
    expect(ar('gold.portalAccounts.empty')).toBe('لا يوجد مستخدمون');
    expect(ar('gold.portalAccounts.searchPlaceholder')).toBe('بحث بالاسم أو اسم المستخدم…');
    // The Inbox above the empty line, as gold's table drew it.
    expect(pageSource).toMatch(
      /empty=\{<EmptyState title=\{t\('gold\.portalAccounts\.empty'\)\} \/>\}/u,
    );
  });

  it("lays the columns out in gold's order, with «الهاتف» fourth", () => {
    const block = pageSource.slice(pageSource.indexOf('const columns: Column<'));
    const keys = [...block.matchAll(/^\s{4,6}\{?\s*key: '([a-zA-Z]+)',/gmu)].map((m) => m[1]);
    expect(keys.slice(0, 5)).toEqual(['name', 'username', 'company', 'phone', 'state']);
    expect(ar('gold.portalAccounts.name')).toBe('الاسم');
    expect(ar('gold.portalAccounts.username')).toBe('اسم المستخدم');
    expect(ar('gold.portalAccounts.company')).toBe('الجهة');
    expect(ar('gold.portalAccounts.phone')).toBe('الهاتف');
    expect(pageSource).toMatch(/key: 'phone',[\s\S]{0,80}render: \(r\) => r\.phone \?\? '—'/u);
  });

  it('draws the company with its logo beside the name, as every owner list does', () => {
    expect(pageSource).toMatch(
      /render: \(r\) => <OwnerName companyId=\{r\.companyId\} name=\{r\.companyName\} \/>/u,
    );
  });

  it('shows one «نشط / غير نشط» badge for the two states gold had', () => {
    const t = ar;
    expect(portalAccountStatusBadge(t, 'active')).toEqual({ tone: 'success', label: 'نشط' });
    expect(portalAccountStatusBadge(t, 'suspended')).toEqual({ tone: 'neutral', label: 'غير نشط' });
    expect(portalAccountStatusBadge(t, 'invited').label).toBe('مدعوّ');
  });

  it('puts the Power, pencil and bin on every row, in that order, under the same permissions', () => {
    const power = pageSource.indexOf('<PowerIcon');
    const pencil = pageSource.indexOf('<EditIcon');
    const bin = pageSource.indexOf('<TrashIcon');
    expect(power).toBeGreaterThan(0);
    expect(pencil).toBeGreaterThan(power);
    expect(bin).toBeGreaterThan(pencil);
    // The pencil opens the form ON THAT ROW — the edit gold had and the port had lost.
    expect(pageSource).toMatch(
      /<Can permission="goldPortalAccount\.edit">\s*<Button[\s\S]{0,300}setDialog\(\{ open: true, row: r \}\);[\s\S]{0,60}<EditIcon/u,
    );
    expect(pageSource).toMatch(
      /<Can permission="goldPortalAccount\.delete">\s*<Button[\s\S]{0,500}<TrashIcon/u,
    );
  });

  it('puts «مستخدم جديد» in the filter row beside the search, not the page header', () => {
    expect(pageSource).not.toMatch(/actions=\{/u);
    expect(pageSource).toMatch(
      /trailing=\{\s*<Can permission="goldPortalAccount\.create">[\s\S]{0,300}gold\.portalAccounts\.new/u,
    );
  });

  it('asks for the whole list at once and draws the pager only past it', () => {
    expect(pageSource).toMatch(/const PAGE_SIZE = MAX_PAGE_SIZE;/u);
    expect(portalAccountsHasPager(undefined)).toBe(false);
    expect(portalAccountsHasPager(meta(1))).toBe(false);
    expect(portalAccountsHasPager(meta(2))).toBe(true);
    expect(pageSource).toMatch(/portalAccountsHasPager\(data\.meta\) && \(\s*<Pagination/u);
  });
});

describe('portal users delete question', () => {
  it("asks in gold's words, red, with «حذف» on the button", () => {
    const q = portalAccountDeleteQuestion(ar, 'أحمد علي');
    expect(q.message).toBe('حذف مستخدم البوابة أحمد علي؟');
    expect(q.confirmLabel).toBe('حذف');
    expect(q.danger).toBe(true);
    expect(q.title).toBeUndefined();
  });

  it('no longer asks through the browser', () => {
    expect(pageSource).not.toMatch(/window\.confirm/u);
    expect(pageSource).toMatch(/\{confirmElement\}/u);
  });
});

describe('portal user form', () => {
  it("is titled and labelled in gold's words", () => {
    expect(ar('gold.portalAccounts.newTitle')).toBe('مستخدم بوابة جديد');
    expect(ar('gold.portalAccounts.editTitle')).toBe('تعديل مستخدم بوابة');
    expect(ar('gold.portalAccounts.companyField')).toBe('الجهة (شركة / صندوق)');
    expect(ar('gold.portalAccounts.pickCompany')).toBe('اختر الجهة…');
    expect(ar('gold.portalAccounts.saved')).toBe('تم حفظ المستخدم');
    expect(dialogSource).toMatch(/size="lg"/u);
  });

  it('lets the name of the login being edited be corrected, and shows its username read-only', () => {
    // Gold's «الاسم» was a live field on edit (PortalUsers.jsx:69); only the username is fixed.
    expect(dialogSource).not.toMatch(/account\.fullName\} disabled/u);
    expect(dialogSource).toMatch(
      /<Input value=\{firstNameAr\} onChange=\{\(e\) => setFirstNameAr\(e\.target\.value\)\} \/>/u,
    );
    expect(dialogSource).toMatch(/useState\(startName\.first\)/u);
    expect(dialogSource).toMatch(/useState\(startName\.last\)/u);
    expect(dialogSource).toMatch(
      /<Input value=\{account\.username \?\? '—'\} disabled readOnly \/>/u,
    );
    expect(dialogSource).toMatch(/\.\.\.nameChange,/u);
  });

  it('starts the name fields on the stored Arabic name, split at its first space', () => {
    expect(splitPortalAccountName('أحمد علي')).toEqual({ first: 'أحمد', last: 'علي' });
    expect(splitPortalAccountName('عبد الله محمد')).toEqual({ first: 'عبد', last: 'الله محمد' });
    expect(splitPortalAccountName('أحمد')).toEqual({ first: 'أحمد', last: '' });
  });

  it('sends the name only when it was corrected, English falling back to Arabic', () => {
    const untouched = { firstNameAr: 'أحمد', lastNameAr: 'علي', firstNameEn: '', lastNameEn: '' };
    expect(portalAccountNameChange('أحمد علي', untouched)).toEqual({});
    expect(portalAccountNameChange('أحمد علي', { ...untouched, lastNameAr: 'على' })).toEqual({
      firstName: { ar: 'أحمد', en: 'أحمد' },
      lastName: { ar: 'على', en: 'على' },
    });
    expect(portalAccountNameChange('أحمد علي', { ...untouched, firstNameEn: 'Ahmed' })).toEqual({
      firstName: { ar: 'أحمد', en: 'Ahmed' },
      lastName: { ar: 'علي', en: 'علي' },
    });
  });

  it('retries a failed status move on the version the profile save produced', async () => {
    let version = 3;
    const sent: string[] = [];
    let statusFails = true;
    const attempt = (): Promise<void> =>
      savePortalAccountEdit({
        version,
        update: (v) => {
          sent.push(`update@${v}`);
          return Promise.resolve({ version: v + 1 });
        },
        changeStatus: (v) => {
          sent.push(`status@${v}`);
          return statusFails ? Promise.reject(new Error('boom')) : Promise.resolve();
        },
        remember: (v) => {
          version = v;
        },
      });
    await expect(attempt()).rejects.toThrow('boom');
    statusFails = false;
    await attempt();
    expect(sent).toEqual(['update@3', 'status@4', 'update@4', 'status@5']);
  });

  it('offers «الحالة» as gold did: نشط / موقوف', () => {
    expect(ar('gold.activeStatus.active')).toBe('نشط');
    expect(ar('gold.portalAccounts.statusSuspended')).toBe('موقوف');
    expect(portalAccountFormStatus('active')).toBe('active');
    expect(portalAccountFormStatus('invited')).toBe('active');
    expect(portalAccountFormStatus('suspended')).toBe('suspended');
  });

  it('sends a status change only when the choice really moved', () => {
    expect(portalAccountStatusChange({ status: 'active' }, 'active')).toBeNull();
    // An invited login left on «نشط» must not try invited → active, which the platform refuses.
    expect(portalAccountStatusChange({ status: 'invited' }, 'active')).toBeNull();
    expect(portalAccountStatusChange({ status: 'invited' }, 'suspended')).toBe('suspended');
    expect(portalAccountStatusChange({ status: 'active' }, 'suspended')).toBe('suspended');
    expect(portalAccountStatusChange({ status: 'suspended' }, 'active')).toBe('active');
  });
});
