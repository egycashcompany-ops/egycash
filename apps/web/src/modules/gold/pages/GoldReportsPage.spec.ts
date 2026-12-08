// التقارير against gold's own Reports.jsx: the «فرع : …» line printed for the branch the reader is
// working in (:209,216 — `activeBranch !== 'all'`), the one-word «طباعة» on the report shell (:19),
// the captioned clients / funds boxes reading «كل العملاء» / «كل الصناديق» while empty (:44,85 with
// MultiSelect.jsx:3,14-16), the balances loader taking the whole pane (:40), and the movement pane
// headed «… لصناديق الاستثمار» rather than the picker's «… لصناديق الذهب» (:122 vs :204), and
// the clients / funds boxes offering up to 500 owners (:210,212 — `limit: 500`).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type OrgUnitOptionDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { letterheadBranch, ownerPagesAfterFirst } from './GoldReportsPage';

const ar = (key: string): string => translate('ar', key);

const here = dirname(fileURLToPath(import.meta.url));
const pageSource = readFileSync(join(here, 'GoldReportsPage.tsx'), 'utf8');

const branches = [
  { id: 'b-cairo', name: { ar: 'القاهرة', en: 'Cairo' } },
  { id: 'b-alex', name: { ar: 'الإسكندرية', en: 'Alexandria' } },
] as unknown as OrgUnitOptionDto[];

const account = (
  over: Partial<{ branchId: string | null; branchIds: string[]; orgWide: boolean }> = {},
): { branchId: string | null; branchIds: string[]; permissions: Record<string, never> } => ({
  branchId: over.branchId === undefined ? 'b-cairo' : over.branchId,
  branchIds: over.branchIds ?? [],
  permissions: (over.orgWide === true
    ? { 'goldReport.view': 'organization' }
    : { 'goldReport.view': 'branch' }) as unknown as Record<string, never>,
});

describe('letterheadBranch — the «فرع : …» line', () => {
  it('prints the branch the switcher narrowed to, whatever the account', () => {
    expect(letterheadBranch({ active: 'b-alex', me: account({ orgWide: true }), branches })).toBe(
      'الإسكندرية',
    );
    expect(letterheadBranch({ active: 'b-cairo', me: null, branches })).toBe('القاهرة');
  });

  it('prints nothing for an organization-wide account looking at every branch (gold’s «all»)', () => {
    expect(letterheadBranch({ active: null, me: account({ orgWide: true }), branches })).toBe('');
  });

  it('prints nothing for a multi-branch account on «فروعي» — the statement sums several', () => {
    expect(
      letterheadBranch({
        active: null,
        me: account({ branchIds: ['b-cairo', 'b-alex'] }),
        branches,
      }),
    ).toBe('');
  });

  it('prints the own branch of an account confined to it, as gold did for every non-super-admin', () => {
    expect(letterheadBranch({ active: null, me: account(), branches })).toBe('القاهرة');
    expect(
      letterheadBranch({ active: null, me: account({ branchIds: ['b-cairo'] }), branches }),
    ).toBe('القاهرة');
  });

  it('is not tied to how many branches the company has', () => {
    // The port printed a branch only when the organization had exactly one — so every
    // multi-branch company lost the line. Two branches here, and the line is still printed.
    expect(branches).toHaveLength(2);
    expect(letterheadBranch({ active: 'b-cairo', me: null, branches })).toBe('القاهرة');
    expect(pageSource).not.toContain('items.length === 1');
  });

  it('prints nothing for an account with no branch, or a branch the list does not carry', () => {
    expect(letterheadBranch({ active: null, me: account({ branchId: null }), branches })).toBe('');
    expect(letterheadBranch({ active: null, me: null, branches })).toBe('');
    expect(letterheadBranch({ active: 'b-gone', me: null, branches })).toBe('');
  });
});

describe('the report pane', () => {
  it('labels the print button «طباعة», not the receipts’ «طباعة / عرض»', () => {
    expect(ar('common.print')).toBe('طباعة');
    expect(pageSource).toContain("t('common.print')");
    expect(pageSource).not.toContain("t('gold.common.print')");
  });

  it('captions the clients and funds boxes and says «كل …» while they are empty', () => {
    expect(ar('gold.common.allClients')).toBe('كل العملاء');
    expect(ar('gold.common.allFunds')).toBe('كل الصناديق');
    expect(pageSource).toMatch(
      /<Field label=\{t\('gold\.reports\.clients'\)\}[^>]*>\s*<MultiSelect[\s\S]*?placeholder=\{t\('gold\.common\.allClients'\)\}/u,
    );
    expect(pageSource).toMatch(
      /<Field label=\{t\('gold\.reports\.funds'\)\}[^>]*>\s*<MultiSelect[\s\S]*?placeholder=\{t\('gold\.common\.allFunds'\)\}/u,
    );
  });

  it('heads the movement pane «… لصناديق الاستثمار», keeping «… لصناديق الذهب» for the picker', () => {
    expect(ar('gold.reports.movementHeading')).toBe('معدل الحركة الشهري لصناديق الاستثمار');
    expect(translate('en', 'gold.reports.movementHeading')).not.toBe(
      'gold.reports.movementHeading',
    );
    expect(pageSource).toContain("title={t('gold.reports.movementHeading')}");
    expect(pageSource).toContain("label: t('gold.reports.movement')");
  });

  it('lets the balances loader take the whole pane, as gold’s did', () => {
    expect(pageSource).toContain('if (isFetching) return <LoadingState />;');
  });
});

describe('ownerPagesAfterFirst — the clients / funds boxes offer up to gold’s 500', () => {
  it('reads nothing more when the first page holds the whole list', () => {
    expect(ownerPagesAfterFirst(undefined)).toEqual([]);
    expect(ownerPagesAfterFirst(0)).toEqual([]);
    expect(ownerPagesAfterFirst(1)).toEqual([]);
  });

  it('reads the rest a page of 100 at a time, so the 101st owner can be picked', () => {
    expect(ownerPagesAfterFirst(2)).toEqual([2]);
    expect(ownerPagesAfterFirst(4)).toEqual([2, 3, 4]);
  });

  it('stops at 500, where gold’s `limit: 500` stopped', () => {
    expect(ownerPagesAfterFirst(5)).toEqual([2, 3, 4, 5]);
    expect(ownerPagesAfterFirst(12)).toEqual([2, 3, 4, 5]);
  });

  it('feeds both boxes from that list, not the 100-owner picker hook', () => {
    expect(pageSource).toContain('const clients = useReportOwnerOptions();');
    expect(pageSource).toContain("const fundOptions = useReportOwnerOptions('fund');");
    expect(pageSource).not.toContain('useGoldCompanyOptions(');
  });
});
