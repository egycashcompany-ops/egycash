// The boxes of a percentage and of a whole number, and the days: empty is nothing, and what does not fit
// is not quietly rounded.
import { describe, expect, it } from 'vitest';
import { MARKETING_AGREEMENT_ACTS, type MarketingApprovalRoundDto } from '@ecms/contracts';
import { dayProblemOf } from './agreement-form';
import {
  HEADER_ACTS,
  INCREASE_MAX,
  actWordKey,
  basisPointsOf,
  formatBasisPoints,
  formatDay,
  hasApproval,
  mainColumn,
  percentText,
  rejectedRound,
  wholeNumberOf,
} from './agreement-view';

describe('a percentage', () => {
  it('is read in hundredths of a percent, two decimals at most', () => {
    expect(['', '7.5', '14', '0.29'].map((typed) => basisPointsOf(typed, INCREASE_MAX))).toEqual([
      null,
      750,
      1400,
      29,
    ]);
    for (const wrong of ['7.555', '-1', 'x', '7,5', '1000.01']) {
      expect(basisPointsOf(wrong, INCREASE_MAX), wrong).toBeNaN();
    }
    expect(basisPointsOf('1000', INCREASE_MAX)).toBe(INCREASE_MAX);
  });

  it('is shown as it was typed', () => {
    expect([null, 750, 1400].map(percentText)).toEqual(['', '7.5', '14']);
    expect(formatBasisPoints(750, 'en')).toContain('7.5');
    expect(formatBasisPoints(null, 'en')).toBe('—');
  });
});

describe('a whole number', () => {
  it('is between its bounds, or no number at all', () => {
    expect(wholeNumberOf(' 12 ', 1, 600)).toBe(12);
    expect(wholeNumberOf('', 1, 600)).toBeNull();
    for (const wrong of ['0', '601', '1.5', '-1', '1e2']) {
      expect(wholeNumberOf(wrong, 1, 600), wrong).toBeNaN();
    }
  });
});

describe('a day', () => {
  it('is the day it is wherever the browser stands', () => {
    expect(formatDay('2027-12-31', 'en')).toContain('31');
    expect(formatDay(null, 'en')).toBe('—');
  });

  it('is told beside its own box alone', () => {
    const problem = { field: 'endsOn', problem: 'beforeStart' };
    expect(dayProblemOf('endsOn', problem)).toBe('marketing.agreements.days.endsOn.beforeStart');
    expect(dayProblemOf('startsOn', problem)).toBeUndefined();
    expect(dayProblemOf('endsOn', null)).toBeUndefined();
  });
});

describe('the acts', () => {
  it('all have a place in the header, but the decision', () => {
    expect([...HEADER_ACTS, 'decide'].sort()).toEqual([...MARKETING_AGREEMENT_ACTS].sort());
  });

  it('say what is registered, a contract or an annex, and are otherwise the same of both', () => {
    expect(actWordKey('register', 'contract')).toBe('marketing.agreements.acts.registerContract');
    expect(actWordKey('register', 'annex')).toBe('marketing.agreements.acts.registerAnnex');
    expect(actWordKey('sign', 'annex')).toBe(actWordKey('sign', 'contract'));
  });
});

describe("a page's columns", () => {
  const round: MarketingApprovalRoundDto = {
    round: 1,
    endedBy: 'withdrawn',
    at: '2026-01-05T08:00:00.000Z',
    steps: [],
  };

  it('say a draft came back rejected while its last round is the one that did', () => {
    const rejected: MarketingApprovalRoundDto = { ...round, round: 2, endedBy: 'rejected' };
    expect(rejectedRound({ status: 'draft', rounds: [round, rejected] })).toBe(rejected);
    expect(rejectedRound({ status: 'draft', rounds: [rejected, round] })).toBeNull();
    expect(rejectedRound({ status: 'underApproval', rounds: [rejected] })).toBeNull();
    expect(rejectedRound({ status: 'draft', rounds: [] })).toBeNull();
  });

  it('leave the approval its place only when there is one to show', () => {
    const never = { trail: null, rounds: [] };
    const returned = { trail: null, rounds: [{ ...round, steps: [] }] };
    expect([hasApproval(never), mainColumn(never)]).toEqual([false, 'lg:col-span-3']);
    expect([hasApproval(returned), mainColumn(returned)]).toEqual([true, 'lg:col-span-2']);
  });
});
