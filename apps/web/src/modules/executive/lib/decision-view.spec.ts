import { describe, expect, it } from 'vitest';
import { type ExecutiveDecisionDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { decisionMeta, decisionTitle, waitedFor } from './decision-view';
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

describe('a request awaiting a decision', () => {
  it('names a purchase request by how much it asks for — it carries no amount', () => {
    expect(decisionTitle(t, 'en', purchase)).toBe('Purchase request, items: 3');
    const meta = decisionMeta(t, 'en', purchase, 'Cairo');
    expect(meta).toMatch(/^PR-7 · Sami · Fleet · Cairo · needed by /);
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
