// «عروض العمل» as one table (A28): «هنشيل الجزء اللي فوق دا خالص و هنخلي الجزء اللي تحت هو البيدج … اي حد
// يخلص كشف الطبي يظهر فيه الحاله ك جاهزون لعرض العمل»; and its filters, «واحده للاداره و واحده للوظيفه و
// واحده للفرع». Read from source where the screen needs a live client.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Locale, type OrgUnitOptionDto } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { SEARCH_FITS_TEXT, departmentChoices, departmentIdsOf } from './components/OfferFilters';
import { offerPlacement, placementName } from './components/OfferPlacement';
import { missingOf, placementOf, suitsDepartment } from './components/bulk-placement';
import { writeOfferPath } from './pages/JobOffersListPage';

const HERE = dirname(fileURLToPath(import.meta.url));
const strip = (src: string): string => src.replace(/^\s*\/\/.*$/gm, '');
const PAGE = strip(readFileSync(resolve(HERE, 'pages/JobOffersListPage.tsx'), 'utf8'));
const FILTERS = strip(readFileSync(resolve(HERE, 'components/OfferFilters.tsx'), 'utf8'));
const READY_PAGE = strip(
  readFileSync(resolve(HERE, '../../employee-management/employees/pages/EmployeesReadyPage.tsx'), 'utf8'),
);
const READY_FILTERS = strip(
  readFileSync(resolve(HERE, '../../employee-management/employees/components/EmployeesReadyFilters.tsx'), 'utf8'),
);

const unit = (id: string, ar: string, parentId: string | null, catalogId: string | null): OrgUnitOptionDto => ({
  id,
  code: id,
  name: { ar, en: ar },
  parentId,
  catalogId,
});
// «الأمن» in two branches (one catalog entry), «الخزينة» in one, and an old unlinked «الأمن».
const DEPARTMENTS = [
  unit('d1', 'الأمن', 'b1', 'c-security'),
  unit('d2', 'الأمن', 'b2', 'c-security'),
  unit('d3', 'الخزينة', 'b1', 'c-treasury'),
  unit('d4', 'الحركة', 'b2', null),
];

describe('«عروض العمل» — one table', () => {
  it('has no queue above the table any more', () => {
    expect(PAGE).not.toContain('AwaitingOfferQueue');
    expect(existsSync(resolve(HERE, 'components/AwaitingOfferQueue.tsx'))).toBe(false);
  });

  it('reads a `waiting` offer as «جاهز لعرض العمل», with «عرض» on its row', () => {
    expect(translate('ar', 'offers.awaiting.write')).toBe('عرض');
    expect(translate('ar', 'offers.status.waiting')).toBe('جاهز لعرض العمل');
    expect(PAGE).toContain("o.status === 'waiting' && canCreate");
    expect(PAGE).toContain("t('offers.awaiting.write')");
    expect(PAGE).toContain('e.stopPropagation()');
    expect(writeOfferPath('a1')).toBe('/job-offers/new?applicantId=a1&from=queue');
  });

  it('puts «قبول» and «رفض» after «عرض», on every offer still under way', () => {
    expect(translate('ar', 'offers.actions.accept')).toBe('قبول');
    expect(translate('ar', 'offers.actions.reject')).toBe('رفض');
    expect(PAGE).toContain("o.status === 'waiting' || o.status === 'draft' || o.status === 'sent'");
    expect(PAGE.indexOf("t('offers.awaiting.write')")).toBeLessThan(PAGE.indexOf("answer('accept')"));
    expect(PAGE.indexOf("answer('accept')")).toBeLessThan(PAGE.indexOf("answer('reject')"));
    expect(PAGE).toContain("canRespond && (o.status !== 'waiting' || canCreate)");
  });

  it('asks, on accepting an offer nobody wrote, only for what the candidate\'s data does not name', () => {
    const DIALOGS = strip(readFileSync(resolve(HERE, 'components/OfferDialogs.tsx'), 'utf8'));
    expect(PAGE).toContain('answering.offer.terms === null');
    expect(DIALOGS).toContain('job: known?.jobTitleId === null');
    expect(DIALOGS).toContain('branch: known?.branchId === null && known.departmentId === null');
    expect(DIALOGS).toContain('department: known?.departmentId === null');
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of ['offers.accept.unwritten', 'offers.accept.missing']) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
  });

  it('answers for everybody ticked, accepting only once each has a branch, a department and a job', () => {
    const BULK = strip(readFileSync(resolve(HERE, 'components/BulkOfferDialogs.tsx'), 'utf8'));
    for (const key of ['selectAll', 'acceptSelected', 'rejectSelected']) {
      expect(PAGE).toContain(`t('offers.actions.${key}')`);
      for (const locale of ['ar', 'en'] as Locale[]) {
        expect(translate(locale, `offers.actions.${key}`)).not.toBe(`offers.actions.${key}`);
      }
    }
    expect(BULK).toContain('disabled={!ready}');
    expect(BULK).toContain("disabled={reason.trim() === ''}");

    const nowhere = { branchId: null, departmentId: null, jobTitleId: 'j1' };
    expect(missingOf(nowhere)).toEqual({ job: false, branch: true, department: true });
    expect(placementOf(nowhere, { branchId: 'b1', departmentId: '' }, DEPARTMENTS)).toEqual({
      branchId: 'b1',
      departmentId: null,
      jobTitleId: 'j1',
    });
    // The record wins over what was picked, and a known department names its branch.
    const known = { branchId: null, departmentId: 'd2', jobTitleId: 'j1' };
    expect(missingOf(known)).toEqual({ job: false, branch: false, department: false });
    expect(placementOf(known, { branchId: 'b1' }, DEPARTMENTS).branchId).toBe('b2');
    // One picked for everyone goes only to those it fits: a department of their own branch.
    expect(suitsDepartment(missingOf(nowhere), 'b1', 'd1', DEPARTMENTS)).toBe(true);
    expect(suitsDepartment(missingOf(nowhere), 'b2', 'd1', DEPARTMENTS)).toBe(false);
    expect(suitsDepartment(missingOf(known), 'b2', 'd2', DEPARTMENTS)).toBe(false);
  });

  it('shows «—» for the number of an offer nobody has written yet', () => {
    expect(PAGE).toMatch(/o\.code === null \? <span className="text-slate-400">—<\/span>/);
  });
});

describe('«عروض العمل» filters — department, job, branch', () => {
  it('lists each company department once, by name', () => {
    expect(departmentChoices(DEPARTMENTS).map((d) => d.name.ar)).toEqual(['الأمن', 'الحركة', 'الخزينة']);
  });

  it('stands a department for every branch copy of it — in the chosen branches when any are', () => {
    const security = departmentChoices(DEPARTMENTS).find((d) => d.name.ar === 'الأمن')?.key ?? '';
    expect(departmentIdsOf([security], DEPARTMENTS, [])).toEqual(['d1', 'd2']);
    expect(departmentIdsOf([security], DEPARTMENTS, ['b2'])).toEqual(['d2']);
    expect(departmentIdsOf([], DEPARTMENTS, [])).toEqual([]);
  });

  it('puts the three beside the status, remembered as the others are, and sends them to the server', () => {
    expect(FILTERS).toContain("t('offers.filters.department')");
    expect(FILTERS).toContain("t('offers.filters.job')");
    expect(FILTERS).toContain('<BranchFilterSelect');
    for (const param of ["'branch'", "'department'", "'job'"]) expect(PAGE).toContain(param);
    expect(PAGE).toContain('branchId: filters.branch');
    expect(PAGE).toContain('jobTitleId: filters.job');
    // A department whose branch copies are not known yet matches nothing, never everything.
    expect(PAGE).toContain('[NO_MATCH]');
  });

  it('names the filters in both languages', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of ['offers.filters.department', 'offers.filters.job', 'recruitment.filters.branch']) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
    expect(translate('ar', 'offers.filters.department')).toBe('الإدارة');
    expect(translate('ar', 'offers.filters.job')).toBe('الوظيفة');
  });
});

// «هنحط الاداره و الوظيفه و الفرع في الجزء اللي تحت … جمب المتقدم و الحالة و الراتب … عشان لازقه في
// تاريخ الانشاء»; and on «جاهزون للتعيين», «الفلتر بتاع الاداره و الوظيفه … تحت جمب العرض و تاريخ القبول».
describe('where an offer places the person', () => {
  const terms = { branchId: 'b-terms', departmentId: 'd-terms', jobTitleId: 'j-terms' };
  const placement = { branchId: 'b-queue', departmentId: 'd-queue', jobTitleId: 'j-queue', sectionId: null };
  const row = (over: Record<string, unknown>) =>
    ({ acceptedSnapshot: null, terms: null, placement, branchId: null, departmentId: null, ...over }) as unknown as Parameters<
      typeof offerPlacement
    >[0];

  it('reads the accepted terms, else the written terms, else the placement it was queued with', () => {
    const accepted = { terms: { branchId: 'b-acc', departmentId: 'd-acc', jobTitleId: 'j-acc' } };
    expect(offerPlacement(row({ acceptedSnapshot: accepted, terms })).jobTitleId).toBe('j-acc');
    expect(offerPlacement(row({ terms })).departmentId).toBe('d-terms');
    expect(offerPlacement(row({})).branchId).toBe('b-queue');
  });

  /**
   * A candidate reassigned while «جاهز لعرض العمل»: the filter matches the branch and department
   * mirrored from the applicant (they follow the reassignment), so the row shows those — not the
   * snapshot taken when it was queued. The job filter reads the snapshot, so the job does too.
   */
  it('shows a waiting row where the candidate is now, as the filter matches it', () => {
    const moved = offerPlacement(row({ branchId: 'b-now', departmentId: 'd-now' }));
    expect(moved).toEqual({ branchId: 'b-now', departmentId: 'd-now', jobTitleId: 'j-queue' });
    // Written terms win over the mirror.
    expect(offerPlacement(row({ terms, branchId: 'b-now' })).branchId).toBe('b-terms');
  });

  it('names a unit, and says what it is when it cannot', () => {
    const list = [{ id: 'd1', name: { ar: 'الأمن', en: 'Security' } }];
    expect(placementName(list, 'd1', 'ar')).toBe('الأمن');
    expect(placementName(list, 'd1', 'en')).toBe('Security');
    expect(placementName(list, null, 'ar')).toBe('—');
    expect(placementName(undefined, 'd1', 'ar')).toBe('…');
    expect(placementName(list, '64a1f0c2e4b0a1b2c3d4e5f6', 'ar')).toBe('#d4e5f6');
    // A retired job title the queued placement captured by name reads as that name.
    expect(placementName(list, '64a1f0c2e4b0a1b2c3d4e5f6', 'ar', 'سائق نقل')).toBe('سائق نقل');
  });
});

describe('«عروض العمل» — the table', () => {
  const at = (k: string): number => PAGE.indexOf(`key: '${k}'`);

  it('shows the branch, department and job after the applicant, under the filters\' own names', () => {
    expect(at('applicant')).toBeGreaterThan(-1);
    expect(at('applicant')).toBeLessThan(at('branch'));
    expect(at('branch')).toBeLessThan(at('department'));
    expect(at('department')).toBeLessThan(at('job'));
    expect(at('job')).toBeLessThan(at('status'));
    expect(PAGE).toContain("header: t('recruitment.filters.branch')");
    expect(PAGE).toContain("header: t('offers.filters.department')");
    expect(PAGE).toContain("header: t('offers.filters.job')");
  });

  it('keeps the salary off the created date: last of the data, beside the row\'s action', () => {
    expect(at('createdAt')).toBeGreaterThan(-1);
    expect(at('createdAt')).toBeLessThan(at('salary'));
    expect(at('salary')).toBeLessThan(at('write'));
  });

  it('keeps every cell and header on one line', () => {
    expect(PAGE).toContain("className: c.className ?? 'whitespace-nowrap'");
    expect(PAGE).toContain("headerClassName: c.headerClassName ?? 'whitespace-nowrap'");
    expect(PAGE).toContain('columns={oneLineColumns}');
  });

  it('sizes the search box to its words', () => {
    expect(SEARCH_FITS_TEXT).toContain('[field-sizing:content]');
    expect(FILTERS).toContain('className={SEARCH_FITS_TEXT}');
    expect(FILTERS).not.toContain('sm:w-72');
  });
});

describe('«جاهزون للتعيين» — department and job', () => {
  it('filters by them as «عروض العمل» does, remembered, and sends them to the server', () => {
    expect(READY_FILTERS).toContain("t('offers.filters.department')");
    expect(READY_FILTERS).toContain("t('offers.filters.job')");
    expect(READY_FILTERS).toContain('departmentChoices(departments)');
    for (const param of ["'department'", "'job'"]) expect(READY_PAGE).toContain(param);
    expect(READY_PAGE).toContain('departmentIdsOf(filters.department, departmentOptions, filters.branchId)');
    expect(READY_PAGE).toContain('[NO_MATCH]');
    expect(READY_PAGE).toContain('jobTitleId: filters.job');
  });

  it('shows them after the offer and before the accepted date, one line each', () => {
    const at = (k: string): number => READY_PAGE.indexOf(`key: '${k}'`);
    expect(at('offer')).toBeLessThan(at('department'));
    expect(at('department')).toBeLessThan(at('job'));
    expect(at('job')).toBeLessThan(at('acceptedAt'));
    expect(READY_PAGE).toContain('columns={oneLineColumns}');
    expect(READY_FILTERS).toContain('className={SEARCH_FITS_TEXT}');
  });
});
