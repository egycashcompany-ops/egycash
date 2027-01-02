import { describe, expect, it } from 'vitest';
import { type ExecutiveDecisionDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { formatMoney } from '../../../shared/lib/format';
import {
  decisionInFull,
  decisionMeta,
  decisionName,
  decisionTitle,
  waitedFor,
} from './decision-view';
import { type Translate } from './figure-view';

const t: Translate = (key, params) => translate('en', key, params);

const purchase: ExecutiveDecisionDto = {
  requestType: 'administration.purchaseRequest',
  id: 'p1',
  number: 'PR-7',
  requesterName: 'Sami',
  departmentName: { ar: 'الحركة', en: 'Fleet' },
  branchId: 'cairo',
  detail: { kind: 'purchaseRequest', lineCount: 3, neededBy: '2026-12-30' },
  waitingSince: '2026-12-20T09:00:00.000Z',
  path: '/administration/purchase-requests/p1',
  mayDecide: true,
  version: 0,
  notes: [],
};
const leave: ExecutiveDecisionDto = {
  ...purchase,
  requestType: 'hr.leaveRequest',
  number: null,
  detail: {
    kind: 'leaveRequest',
    leaveType: { ar: 'اعتيادي', en: 'Annual' },
    startDate: '2026-12-27',
    endDate: '2026-12-29',
    days: 3,
  },
};

const order: ExecutiveDecisionDto = {
  ...purchase,
  requestType: 'administration.purchaseOrder',
  id: 'o1',
  number: 'PO-9',
  departmentName: null,
  detail: {
    kind: 'purchaseOrder',
    lineCount: 2,
    supplierName: { ar: 'النخيل للورق', en: 'Palm Paper' },
    finalTotal: 5700,
    currency: 'EGP',
  },
  path: '/administration/purchase-orders/o1',
};

const adjustment: ExecutiveDecisionDto = {
  ...purchase,
  requestType: 'administration.stockAdjustment',
  id: 's1',
  number: 'ADJ-4',
  departmentName: null,
  detail: {
    kind: 'stockAdjustment',
    lineCount: 2,
    warehouseName: { ar: 'مخزن المطبوعات', en: 'Stationery warehouse' },
  },
  path: '/administration/stock-adjustments/s1',
};

const material: ExecutiveDecisionDto = {
  ...purchase,
  requestType: 'administration.materialRequest',
  id: 'm1',
  number: 'MR-5',
  detail: {
    kind: 'materialRequest',
    lineCount: 4,
    warehouseName: { ar: 'مخزن المطبوعات', en: 'Stationery warehouse' },
  },
  path: '/administration/material-requests/m1',
};

describe('a request awaiting a decision', () => {
  it('names a purchase request by how much it asks for — it carries no amount', () => {
    expect(decisionTitle(t, 'en', purchase)).toBe('Purchase request, items: 3');
    const meta = decisionMeta(t, 'en', purchase, 'Cairo');
    expect(meta).toMatch(/^PR-7 · Sami · Fleet · Cairo · needed by /);
  });

  it('names a purchase order by its lines, then says its buyer, its supplier and its total', () => {
    expect(decisionTitle(t, 'en', order)).toBe('Purchase order, lines: 2');
    expect(decisionMeta(t, 'en', order, 'Cairo')).toBe(
      `PO-9 · Sami · Cairo · Palm Paper · ${formatMoney(5700, 'EGP', 'en')}`,
    );
  });

  it('says neither its supplier nor any amount to a reader who may not open it', () => {
    const { detail } = order;
    if (detail.kind !== 'purchaseOrder') throw new Error('not an order');
    const hidden = { ...order, detail: { ...detail, supplierName: null, finalTotal: null } };
    expect(decisionMeta(t, 'en', hidden, 'Cairo')).toBe('PO-9 · Sami · Cairo');
  });

  it('names a stock adjustment by its lines, then says who wrote it and the warehouse it puts right', () => {
    expect(decisionTitle(t, 'en', adjustment)).toBe('Stock adjustment, lines: 2');
    expect(decisionMeta(t, 'en', adjustment, 'Cairo')).toBe(
      'ADJ-4 · Sami · Cairo · Stationery warehouse',
    );
    expect(decisionInFull((key, params) => translate('ar', key, params), 'ar', adjustment)).toBe(
      'تسوية مخزنية، عدد البنود: 2 · ADJ-4 · Sami · مخزن المطبوعات',
    );
  });

  it('names a material request by its lines, then says who asked, for which department, and the warehouse it asks', () => {
    expect(decisionTitle(t, 'en', material)).toBe('Material request, lines: 4');
    expect(decisionMeta(t, 'en', material, 'Cairo')).toBe(
      'MR-5 · Sami · Fleet · Cairo · Stationery warehouse',
    );
    expect(decisionTitle((key, params) => translate('ar', key, params), 'ar', material)).toBe(
      'طلب صرف، عدد البنود: 4',
    );
  });

  it('names a leave by its type and its person, and says the person once', () => {
    expect(decisionTitle(t, 'en', leave)).toBe('Annual: Sami');
    const meta = decisionMeta(t, 'en', leave, null);
    expect(meta).not.toContain('Sami');
    expect(meta).toContain('days: 3');
  });

  it('notes a leave filed for a past period, as its own page does', () => {
    const past = { ...leave, waitingSince: '2026-12-28T09:00:00.000Z' };
    expect(decisionMeta(t, 'en', past, null)).toContain('Past period');
    expect(decisionMeta(t, 'en', leave, null)).not.toContain('Past period');
  });
});

describe('a contract awaiting a decision', () => {
  it('is named by its title and its client, and is no leave', () => {
    const contract: ExecutiveDecisionDto = {
      ...purchase,
      requestType: 'marketing.contract',
      number: 'MC-00007',
      departmentName: null,
      detail: {
        kind: 'marketingContract',
        title: 'Cash transport',
        clientName: { ar: 'بنك تجريبي', en: 'Sample Bank' },
      },
    };
    expect(decisionTitle(t, 'en', contract)).toBe('Contract: Cash transport');
    expect(decisionMeta(t, 'en', contract, null)).toBe('MC-00007 · Sami · Sample Bank');
    const annex = { ...contract, detail: { ...contract.detail, kind: 'marketingAnnex' } };
    expect(decisionTitle(t, 'en', annex as ExecutiveDecisionDto)).toBe('Annex: Cash transport');
  });
});

describe('a request away from its row', () => {
  it('is told apart by its number where another has the same title', () => {
    expect(decisionName(t, 'en', order)).toBe('Purchase order, lines: 2 · PO-9');
    expect(decisionName(t, 'en', { ...order, number: 'PO-10' })).toMatch(/PO-10$/);
    // A leave has no number: its title names its person.
    expect(decisionName(t, 'en', leave)).toBe('Annual: Sami');
  });

  it('is said whole where it is decided: which one, whose, from whom and for how much', () => {
    expect(decisionInFull(t, 'en', order)).toBe(
      `Purchase order, lines: 2 · PO-9 · Sami · Palm Paper · ${formatMoney(5700, 'EGP', 'en')}`,
    );
    expect(decisionInFull(t, 'en', leave)).toMatch(/^Annual: Sami · .*days: 3$/);
  });
});

describe('waitedFor', () => {
  const now = new Date('2026-12-23T12:00:00.000Z');
  it('counts minutes for the first hour, hours until a day has passed, then days', () => {
    expect(waitedFor('2026-12-23T11:40:00.000Z', now, 'en')).toBe('20 minutes ago');
    expect(waitedFor('2026-12-23T11:59:50.000Z', now, 'en')).toBe('1 minute ago');
    expect(waitedFor('2026-12-23T09:30:00.000Z', now, 'en')).toBe('2 hours ago');
    expect(waitedFor('2026-12-20T09:00:00.000Z', now, 'en')).toBe('3 days ago');
  });
  it('never reads a clock ahead of this one as the future', () => {
    expect(waitedFor('2026-12-23T12:05:00.000Z', now, 'en')).not.toMatch(/^in /);
  });
});
