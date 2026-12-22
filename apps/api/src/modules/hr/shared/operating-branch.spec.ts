// «فرع التشغيل»: which branch a person works at on a day, and what a move records.
//
// The rule is `departmentAt` applied to branch moves, so the cases here are the ones a secondment
// adds: a back-dated move, a move to where they already are, and a future-dated one that must not
// change today's answer.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { cairoToday, addDays } from './business-date';
import {
  currentOperatingBranch,
  isSeconded,
  moveOperatingBranch,
  operatingBranchOn,
  type OperatingBranchTarget,
} from './operating-branch';

const D = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const HQ = new Types.ObjectId();
const MAADI = new Types.ObjectId();
const GIZA = new Types.ObjectId();

const employee = (over: Partial<OperatingBranchTarget> = {}): OperatingBranchTarget => ({
  branchId: HQ,
  operatingBranchId: HQ,
  operatingBranchMoves: [],
  ...over,
});

describe('the operating branch', () => {
  it('is the appointment branch when none is stored (a row before the backfill)', () => {
    expect(currentOperatingBranch({ branchId: HQ })).toBe(String(HQ));
    expect(isSeconded({ branchId: HQ })).toBe(false);
  });

  it('is the seconded branch today, and the appointment branch before the move', () => {
    const e = employee();
    expect(moveOperatingBranch(e, String(MAADI), D('2026-01-10'))).toEqual({
      from: String(HQ),
      to: String(MAADI),
    });
    expect(currentOperatingBranch(e)).toBe(String(MAADI));
    expect(isSeconded(e)).toBe(true);
    expect(operatingBranchOn(e, D('2026-01-09'))).toBe(String(HQ));
    expect(operatingBranchOn(e, D('2026-01-10'))).toBe(String(MAADI));
  });

  it('records nothing for a move to where they already work on that date', () => {
    const e = employee();
    expect(moveOperatingBranch(e, String(HQ), D('2026-01-10'))).toBeNull();
    expect(e.operatingBranchMoves).toHaveLength(0);
  });

  it('places a back-dated move by its date and keeps today on the latest one', () => {
    const e = employee();
    moveOperatingBranch(e, String(MAADI), D('2026-03-01'));
    // Entered later, effective earlier: from HQ (in force on 1 Feb) to Giza.
    expect(moveOperatingBranch(e, String(GIZA), D('2026-02-01'))).toEqual({
      from: String(HQ),
      to: String(GIZA),
    });
    expect(operatingBranchOn(e, D('2026-02-15'))).toBe(String(GIZA));
    expect(currentOperatingBranch(e)).toBe(String(MAADI));
  });

  it('does not change today for a move that starts tomorrow', () => {
    const e = employee();
    const tomorrow = addDays(cairoToday(), 1);
    moveOperatingBranch(e, String(MAADI), tomorrow);
    expect(currentOperatingBranch(e)).toBe(String(HQ));
    expect(operatingBranchOn(e, tomorrow)).toBe(String(MAADI));
  });

  it('ends a secondment by moving back to the appointment branch', () => {
    const e = employee();
    moveOperatingBranch(e, String(MAADI), D('2026-01-10'));
    expect(moveOperatingBranch(e, String(HQ), D('2026-02-10'))).toEqual({
      from: String(MAADI),
      to: String(HQ),
    });
    expect(isSeconded(e)).toBe(false);
    expect(operatingBranchOn(e, D('2026-01-20'))).toBe(String(MAADI));
  });

  it('dates a move by the Cairo calendar, not by UTC', () => {
    const e = employee();
    // 2026-03-09 23:30 UTC is already 01:30 on 10 March in Cairo.
    moveOperatingBranch(e, String(MAADI), new Date('2026-03-09T23:30:00.000Z'));
    expect(e.operatingBranchMoves[0]?.effectiveDate.toISOString()).toBe('2026-03-10T00:00:00.000Z');
    expect(operatingBranchOn(e, D('2026-03-09'))).toBe(String(HQ));
    expect(operatingBranchOn(e, D('2026-03-10'))).toBe(String(MAADI));
  });
});
