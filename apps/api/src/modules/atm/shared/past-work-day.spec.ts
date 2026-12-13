// «تظهر النهارده» (the owner, 2026-12-09) pinned where it is decided: nothing is opened, moved or
// reopened onto a work day that has passed (06:00 → 06:00 Cairo), each refusal in its one wording,
// and a mail accepted on a later work day opens at the accept. Over real HTTP and a real mongod:
// tests/integration/atm-board-work-day.spec.ts.
import { describe, expect, it } from 'vitest';
import { ATM_PAST_WORK_DAY_MESSAGES } from '@ecms/contracts';
import { BusinessRuleError } from '../../../shared/errors';
import {
  mailAcceptOpenTime,
  refusePastWorkDayMove,
  refusePastWorkDayOpen,
  refusePastWorkDayReopen,
} from './past-work-day';

const at = (iso: string): Date => new Date(iso);
// December: Cairo is UTC+2, so 06:00 Cairo is 04:00Z.
const NIGHT = at('2026-12-10T00:00:00.000Z'); // 02:00 on the 10th — the work day of the 9th
const MORNING = at('2026-12-10T04:00:00.000Z'); // 06:00 on the 10th — the work day of the 10th
const EVENING_9TH = at('2026-12-09T18:00:00.000Z'); // 20:00 on the 9th
const EARLY_9TH = at('2026-12-09T03:59:00.000Z'); // 05:59 on the 9th — the work day of the 8th

const refusal = (fn: () => void): string | null => {
  try {
    fn();
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessRuleError);
    return (error as Error).message;
  }
};

describe('refusePastWorkDayOpen', () => {
  it('opens within the current work day and after it; refuses before its 06:00', () => {
    expect(refusal(() => refusePastWorkDayOpen(EVENING_9TH, NIGHT))).toBeNull();
    expect(refusal(() => refusePastWorkDayOpen(at('2026-12-09T04:00:00.000Z'), NIGHT))).toBeNull();
    expect(refusal(() => refusePastWorkDayOpen(at('2026-12-11T04:00:00.000Z'), NIGHT))).toBeNull();
    expect(refusal(() => refusePastWorkDayOpen(EARLY_9TH, NIGHT))).toBe(
      ATM_PAST_WORK_DAY_MESSAGES.open,
    );
    // At 06:00 the evening of the 9th has become a past work day.
    expect(refusal(() => refusePastWorkDayOpen(EVENING_9TH, MORNING))).toBe(
      ATM_PAST_WORK_DAY_MESSAGES.open,
    );
  });
});

describe('refusePastWorkDayMove', () => {
  const open = { openedAt: at('2026-12-10T08:00:00.000Z'), closedAt: null };

  it('refuses moving an open row onto a past work day, and nothing else', () => {
    expect(refusal(() => refusePastWorkDayMove(open, EVENING_9TH, MORNING))).toBe(
      ATM_PAST_WORK_DAY_MESSAGES.move,
    );
    // Within the current work day, or ahead: allowed.
    expect(refusal(() => refusePastWorkDayMove(open, MORNING, MORNING))).toBeNull();
    expect(
      refusal(() => refusePastWorkDayMove(open, at('2026-12-12T08:00:00.000Z'), MORNING)),
    ).toBeNull();
    // An edit that does not touch the open time.
    expect(refusal(() => refusePastWorkDayMove(open, undefined, MORNING))).toBeNull();
  });

  it('leaves an unchanged open time alone — a row hidden since 06:00 keeps its other edits', () => {
    const hidden = { openedAt: EVENING_9TH, closedAt: null };
    expect(
      refusal(() => refusePastWorkDayMove(hidden, at(EVENING_9TH.toISOString()), MORNING)),
    ).toBe(null);
  });

  it('reads unchanged to the minute — the dialog’s box holds no seconds; another minute is a move', () => {
    // Opened by the system at 20:00:17.250; the dialog sends back 20:00.
    const hidden = { openedAt: at('2026-12-09T18:00:17.250Z'), closedAt: null };
    expect(refusal(() => refusePastWorkDayMove(hidden, EVENING_9TH, MORNING))).toBeNull();
    expect(
      refusal(() => refusePastWorkDayMove(hidden, at('2026-12-09T18:01:00.000Z'), MORNING)),
    ).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
    expect(
      refusal(() => refusePastWorkDayMove(hidden, at('2026-12-09T17:59:00.000Z'), MORNING)),
    ).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
  });

  it('leaves a closed row alone — it is on no board either way', () => {
    const closed = { openedAt: open.openedAt, closedAt: MORNING };
    expect(refusal(() => refusePastWorkDayMove(closed, EVENING_9TH, MORNING))).toBeNull();
  });
});

describe('refusePastWorkDayReopen', () => {
  it('reopens a row of the current work day; refuses one whose work day has passed', () => {
    expect(refusal(() => refusePastWorkDayReopen(EVENING_9TH, NIGHT))).toBeNull();
    expect(refusal(() => refusePastWorkDayReopen(EVENING_9TH, MORNING))).toBe(
      ATM_PAST_WORK_DAY_MESSAGES.reopen,
    );
    expect(ATM_PAST_WORK_DAY_MESSAGES.reopen).toBe('لا يمكن إرجاع عملية من يوم سابق.');
  });
});

describe('mailAcceptOpenTime', () => {
  it('keeps the received time on the same work day — across midnight, until 06:00', () => {
    expect(mailAcceptOpenTime(EVENING_9TH, NIGHT)).toBe(EVENING_9TH);
    expect(mailAcceptOpenTime(EVENING_9TH, at('2026-12-10T03:59:59.999Z'))).toBe(EVENING_9TH);
  });

  it('opens at the accept on a later work day', () => {
    expect(mailAcceptOpenTime(EVENING_9TH, MORNING)).toBe(MORNING);
    expect(mailAcceptOpenTime(EARLY_9TH, EVENING_9TH)).toBe(EVENING_9TH);
  });

  it('opens at the accept for a received time on a later work day than the accept (a clock skew)', () => {
    expect(mailAcceptOpenTime(MORNING, NIGHT)).toBe(NIGHT);
  });
});
