// The shapes and the dates of contracts and annexes (marketing-module-design.md §5.5, §5.6, §7).
// Every party, term and day here is invented.
import { describe, expect, it } from 'vitest';
import {
  CreateMarketingAnnexSchema,
  CreateMarketingContractSchema,
  DecideMarketingAgreementSchema,
  MARKETING_ACT_FROM,
  MARKETING_AGREEMENT_ACTS,
  MARKETING_AGREEMENT_STATUSES,
  MARKETING_APPROVAL_STEPS,
  SignMarketingAgreementSchema,
  UpdateMarketingContractSchema,
  formatMarketingContractCode,
  marketingAnnexDateProblem,
  marketingContractDateProblem,
  marketingContractStanding,
  marketingCoversDay,
  marketingLastDay,
  marketingPeriodsMeet,
  marketingRenewalDraft,
  marketingTermEnd,
  marketingTermEndsOn,
  marketingTerminationProblem,
  parseMarketingContractCode,
  type MarketingContractDates,
} from './marketing-contracts.js';

const id = (n: number): string => n.toString(16).padStart(24, '0');

const dates = (over: Partial<MarketingContractDates> = {}): MarketingContractDates => ({
  startsOn: '2026-01-01',
  endsOn: '2026-12-31',
  termMonths: 12,
  renewalMode: 'none',
  annexEndsOn: null,
  terminatedOn: null,
  ...over,
});

describe('a contract’s code', () => {
  it('reads back what it writes, and nothing else', () => {
    expect(formatMarketingContractCode(7)).toBe('MC-00007');
    expect(parseMarketingContractCode('MC-00007')).toBe(7);
    expect(parseMarketingContractCode('MC-123456')).toBe(123456);
    for (const wrong of ['MC-7', 'MC-00000', 'MC-000007', 'CL-00007', 'mc-00007', '']) {
      expect(parseMarketingContractCode(wrong)).toBeNull();
    }
  });
});

describe('the life of a document', () => {
  it('starts every act from a state, and only a draft is edited, deleted or submitted', () => {
    expect(Object.keys(MARKETING_ACT_FROM).sort()).toEqual([...MARKETING_AGREEMENT_ACTS].sort());
    const from = (status: (typeof MARKETING_AGREEMENT_STATUSES)[number]) =>
      MARKETING_AGREEMENT_ACTS.filter((act) => MARKETING_ACT_FROM[act].includes(status));
    expect(from('draft')).toEqual(['edit', 'delete', 'submit', 'register']);
    expect(from('underApproval')).toEqual(['withdraw', 'decide']);
    expect(from('approved')).toEqual(['reopen', 'sign']);
    expect(from('active')).toEqual(['addAnnex', 'terminate']);
    expect(from('terminated')).toEqual(['addAnnex', 'terminate']);
  });

  it('is approved in two steps, each on a key of its own', () => {
    expect(MARKETING_APPROVAL_STEPS.map((step) => step.permissionKey)).toEqual([
      'marketingContract.approve',
      'marketingContract.approveFinal',
    ]);
    expect(MARKETING_APPROVAL_STEPS.every((step) => step.level === 'organization')).toBe(true);
  });
});

describe('the bodies', () => {
  const contract = {
    clientId: id(1),
    serviceIds: [id(2)],
    title: 'عقد تجريبي',
    startsOn: '2026-01-01',
    termMonths: 12,
    renewal: { mode: 'none', noticeDays: null, increaseBasisPoints: null, note: null },
  };

  it('a contract is saved with its client, title, services, start and renewal, the rest empty', () => {
    expect(CreateMarketingContractSchema.parse(contract)).toMatchObject({
      endsOn: null,
      vatBasisPoints: null,
      paymentTerms: null,
      clientSignatories: [],
    });
    for (const missing of ['clientId', 'serviceIds', 'title', 'startsOn', 'renewal'] as const) {
      const without = { ...contract, [missing]: undefined };
      expect(CreateMarketingContractSchema.safeParse(without).success).toBe(false);
    }
  });

  it('refuses a service named twice, a day that is not one, and a field it does not know', () => {
    const wrong = [
      { serviceIds: [id(10), id(10).toUpperCase()] },
      { startsOn: '2026-02-30' },
      { clientSignatories: [{ name: ' ', role: null }] },
      { status: 'active' },
    ];
    for (const over of wrong) {
      expect(CreateMarketingContractSchema.safeParse({ ...contract, ...over }).success).toBe(false);
    }
  });

  it('an update names only what it changes, under the version that was read', () => {
    expect(UpdateMarketingContractSchema.parse({ endsOn: null, version: 3 })).toEqual({
      endsOn: null,
      version: 3,
    });
    expect(UpdateMarketingContractSchema.safeParse({ title: 'عقد' }).success).toBe(false);
  });

  it('an annex is raised only when it has prices', () => {
    const annex = {
      kind: 'renewal',
      subject: 'تجديد',
      effectiveFrom: '2027-01-01',
      changesPrices: true,
      increaseBasisPoints: 1000,
    };
    expect(CreateMarketingAnnexSchema.safeParse(annex).success).toBe(true);
    expect(CreateMarketingAnnexSchema.safeParse({ ...annex, changesPrices: false }).success).toBe(
      false,
    );
  });

  it('a rejection says why; an approval need not', () => {
    const body = { decision: 'rejected', version: 1 };
    expect(DecideMarketingAgreementSchema.safeParse(body).success).toBe(false);
    expect(DecideMarketingAgreementSchema.safeParse({ ...body, comment: '  ' }).success).toBe(
      false,
    );
    expect(DecideMarketingAgreementSchema.safeParse({ ...body, comment: 'سبب' }).success).toBe(
      true,
    );
    expect(
      DecideMarketingAgreementSchema.safeParse({ decision: 'approved', version: 1 }).success,
    ).toBe(true);
  });

  it('a signing arrives beside a file, so its version is text', () => {
    expect(SignMarketingAgreementSchema.parse({ signedOn: '2026-01-05', version: '4' })).toEqual({
      signedOn: '2026-01-05',
      version: 4,
    });
  });
});

describe('the end of a term', () => {
  it('is the day before the same day, that many months later', () => {
    expect(marketingTermEnd('2026-01-01', 12)).toBe('2026-12-31');
    expect(marketingTermEnd('2026-03-15', 6)).toBe('2026-09-14');
    expect(marketingTermEnd('2026-12-01', 1)).toBe('2026-12-31');
    expect(marketingTermEnd('2026-02-01', 600)).toBe('2076-01-31');
  });

  it('is the month’s last day when it has no such day', () => {
    expect(marketingTermEnd('2026-01-31', 1)).toBe('2026-02-28');
    expect(marketingTermEnd('2027-01-31', 13)).toBe('2028-02-29');
    expect(marketingTermEnd('2028-02-29', 12)).toBe('2029-02-28');
    expect(marketingTermEnd('2026-01-31', 2)).toBe('2026-03-30');
  });
});

describe('the days a contract covers', () => {
  it('end with it, with the end an annex gives, or never when it renews by itself', () => {
    expect(marketingLastDay(dates())).toBe('2026-12-31');
    expect(marketingLastDay(dates({ annexEndsOn: '2027-06-30' }))).toBe('2027-06-30');
    expect(marketingLastDay(dates({ annexEndsOn: '2026-06-30' }))).toBe('2026-06-30');
    expect(marketingLastDay(dates({ renewalMode: 'automatic' }))).toBeNull();
  });

  it('end early when it was ended', () => {
    const terminatedOn = '2026-05-10';
    expect(marketingLastDay(dates({ terminatedOn }))).toBe(terminatedOn);
    expect(marketingLastDay(dates({ terminatedOn, renewalMode: 'automatic' }))).toBe(terminatedOn);
    // An annex may since have moved the end before the day it was ended on.
    expect(marketingLastDay(dates({ terminatedOn, annexEndsOn: '2026-03-31' }))).toBe('2026-03-31');
  });

  it('covers its first day and its last, and nothing outside them', () => {
    const covered = (on: string, contract = dates()) => marketingCoversDay(contract, on);
    expect(covered('2025-12-31')).toBe(false);
    expect(covered('2026-01-01')).toBe(true);
    expect(covered('2026-12-31')).toBe(true);
    expect(covered('2027-01-01')).toBe(false);
    expect(covered('2040-01-01', dates({ renewalMode: 'automatic' }))).toBe(true);
  });

  it('are shared by two contracts that have a day in common', () => {
    const next = dates({ startsOn: '2027-01-01', endsOn: '2027-12-31' });
    expect(marketingPeriodsMeet(dates(), next)).toBe(false);
    expect(marketingPeriodsMeet(dates({ annexEndsOn: '2027-01-01' }), next)).toBe(true);
    expect(marketingPeriodsMeet(dates({ renewalMode: 'automatic' }), next)).toBe(true);
    expect(marketingPeriodsMeet(next, dates({ renewalMode: 'automatic' }))).toBe(true);
    const ended = dates({ renewalMode: 'automatic', terminatedOn: '2026-12-31' });
    expect(marketingPeriodsMeet(ended, next)).toBe(false);
    expect(marketingPeriodsMeet(dates(), dates())).toBe(true);
  });
});

describe('the term today falls in', () => {
  const renewing = dates({ renewalMode: 'automatic' });

  it('is counted from the day after the contract’s end when it renews by itself', () => {
    expect(marketingTermEndsOn(renewing, '2026-06-01')).toBe('2026-12-31');
    expect(marketingTermEndsOn(renewing, '2026-12-31')).toBe('2026-12-31');
    expect(marketingTermEndsOn(renewing, '2027-01-01')).toBe('2027-12-31');
    expect(marketingTermEndsOn(renewing, '2029-07-01')).toBe('2029-12-31');
    // Counted from the first day each time, so a short month does not shorten the ones after it.
    const monthly = dates({ endsOn: '2026-01-30', termMonths: 1, renewalMode: 'automatic' });
    expect(marketingTermEndsOn(monthly, '2026-02-10')).toBe('2026-02-28');
    expect(marketingTermEndsOn(monthly, '2026-03-10')).toBe('2026-03-30');
  });

  it('is the last for any other contract, and for one that was ended', () => {
    expect(marketingTermEndsOn(dates(), '2029-01-01')).toBe('2026-12-31');
    expect(marketingTermEndsOn({ ...renewing, terminatedOn: '2028-02-03' }, '2027-06-01')).toBe(
      '2028-02-03',
    );
  });
});

describe('where an active contract stands', () => {
  const at = (over: Partial<MarketingContractDates>, today: string, noticeDays: number | null) =>
    marketingContractStanding({ ...dates(over), status: 'active', noticeDays }, today, 30);

  it('is near its end from the lead days before the notice it asks for', () => {
    expect(at({}, '2026-10-01', 60)).toBeNull();
    expect(at({}, '2026-10-02', 60)).toBe('endingSoon');
    expect(at({}, '2026-12-31', 60)).toBe('endingSoon');
    expect(at({}, '2026-11-30', null)).toBeNull();
    expect(at({}, '2026-12-01', null)).toBe('endingSoon');
  });

  it('is past its end the day after, until its next term nears its own end', () => {
    expect(at({}, '2027-01-01', null)).toBe('pastEnd');
    expect(at({ renewalMode: 'automatic' }, '2027-01-01', null)).toBe('pastEnd');
    expect(at({ renewalMode: 'automatic' }, '2027-12-05', null)).toBe('endingSoon');
    expect(at({ annexEndsOn: '2027-12-31' }, '2027-01-01', null)).toBeNull();
  });

  it('is asked of an active contract only', () => {
    for (const status of MARKETING_AGREEMENT_STATUSES.filter((state) => state !== 'active')) {
      const contract = { ...dates(), status, noticeDays: null };
      expect(marketingContractStanding(contract, '2027-01-01', 30)).toBeNull();
    }
  });
});

describe('dates that break a rule', () => {
  it('a contract’s own', () => {
    const contract = {
      startsOn: '2026-01-01',
      endsOn: '2026-12-31' as string | null,
      termMonths: null as number | null,
      renewalMode: 'none' as const,
    };
    expect(marketingContractDateProblem(contract)).toBeNull();
    expect(marketingContractDateProblem({ ...contract, endsOn: null })).toEqual({
      field: 'endsOn',
      problem: 'required',
    });
    expect(marketingContractDateProblem({ ...contract, endsOn: '2025-12-31' })).toEqual({
      field: 'endsOn',
      problem: 'beforeStart',
    });
    expect(marketingContractDateProblem({ ...contract, renewalMode: 'automatic' })).toEqual({
      field: 'termMonths',
      problem: 'required',
    });
  });

  it('an annex’s, beside its contract’s', () => {
    const annex = {
      kind: 'amendment' as 'amendment' | 'renewal',
      effectiveFrom: '2026-06-01',
      newEndsOn: null as string | null,
    };
    const problem = (over: Partial<typeof annex>, contract: Partial<MarketingContractDates> = {}) =>
      marketingAnnexDateProblem({ ...annex, ...over }, dates(contract));
    expect(problem({})).toBeNull();
    expect(problem({ effectiveFrom: '2025-12-31' })?.problem).toBe('beforeContract');
    expect(problem({}, { terminatedOn: '2026-05-31' })?.problem).toBe('afterLastDay');
    expect(problem({}, { terminatedOn: '2026-06-01' })).toBeNull();
    // Past the end: only with an end of its own, or on a contract that goes on by itself.
    const late = { effectiveFrom: '2027-01-01' };
    expect(problem(late)?.problem).toBe('afterEnd');
    expect(problem(late, { renewalMode: 'automatic' })).toBeNull();
    expect(problem({ ...late, newEndsOn: '2027-12-31' })).toBeNull();
    expect(problem({ kind: 'renewal' })).toEqual({ field: 'newEndsOn', problem: 'required' });
    expect(problem({ newEndsOn: '2026-05-31' })).toEqual({
      field: 'newEndsOn',
      problem: 'beforeStart',
    });
  });

  it('the last day a termination gives', () => {
    expect(marketingTerminationProblem('2026-05-31', dates())).toBeNull();
    expect(marketingTerminationProblem('2025-12-31', dates())?.problem).toBe('beforeContract');
    expect(marketingTerminationProblem('2027-01-01', dates())?.problem).toBe('afterEnd');
    expect(
      marketingTerminationProblem('2027-01-01', dates({ renewalMode: 'automatic' })),
    ).toBeNull();
  });
});

describe('what a renewal starts from', () => {
  it('is the day after the end, one more term, and the contract’s increase', () => {
    expect(marketingRenewalDraft({ ...dates(), increaseBasisPoints: 1000 }, '2026-11-01')).toEqual({
      effectiveFrom: '2027-01-01',
      newEndsOn: '2027-12-31',
      increaseBasisPoints: 1000,
    });
    expect(
      marketingRenewalDraft(
        {
          ...dates({ termMonths: null, annexEndsOn: '2027-03-31' }),
          increaseBasisPoints: null,
        },
        '2026-11-01',
      ),
    ).toEqual({ effectiveFrom: '2027-04-01', newEndsOn: null, increaseBasisPoints: null });
  });

  it('is the day after the term that runs today, for a contract that renewed itself since its end', () => {
    const renewed = { ...dates({ renewalMode: 'automatic' }), increaseBasisPoints: null };
    expect(marketingRenewalDraft(renewed, '2029-06-01')).toMatchObject({
      effectiveFrom: '2030-01-01',
      newEndsOn: '2030-12-31',
    });
    expect(
      marketingRenewalDraft({ ...renewed, renewalMode: 'byAgreement' }, '2029-06-01'),
    ).toMatchObject({ effectiveFrom: '2027-01-01' });
  });
});
