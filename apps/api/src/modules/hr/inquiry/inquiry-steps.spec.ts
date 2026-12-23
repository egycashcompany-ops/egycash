// What each stage record says about its phase.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  evaluationDecision,
  interviewDecision,
  offerDecision,
  screeningDecision,
} from './inquiry-steps';

const at = new Date('2026-01-02T10:00:00.000Z');
const by = new Types.ObjectId();

describe('screening', () => {
  it('waits, passes, rejects, or closes without a decision', () => {
    expect(screeningDecision({ status: 'waiting' })).toEqual({
      result: 'open',
      at: null,
      by: null,
      reason: null,
    });
    expect(screeningDecision({ status: 'accepted', decidedAt: at, decidedBy: by })).toEqual({
      result: 'passed',
      at,
      by,
      reason: null,
    });
    expect(screeningDecision({ status: 'rejected', decisionReason: 'سبب' })).toMatchObject({
      result: 'rejected',
      reason: 'سبب',
    });
    expect(screeningDecision({ status: 'cancelled' }).result).toBe('closed');
  });
});

describe('an interview', () => {
  it('is open until its result is in, even after it was held', () => {
    expect(interviewDecision({ status: 'scheduled' }).result).toBe('open');
    expect(interviewDecision({ status: 'completed', outcome: 'pending' }).result).toBe('open');
  });

  it('carries the decision, or why it was cancelled', () => {
    expect(
      interviewDecision({ status: 'completed', outcome: 'failed', decisionNotes: 'سبب' }),
    ).toMatchObject({ result: 'rejected', reason: 'سبب' });
    expect(interviewDecision({ status: 'completed', outcome: 'passed' }).result).toBe('passed');
    expect(
      interviewDecision({ status: 'cancelled', cancelledAt: at, cancelledBy: by }),
    ).toMatchObject({ result: 'closed', at, by });
  });
});

describe('an evaluation', () => {
  it('passes, rejects or waits', () => {
    expect(evaluationDecision({ status: 'waiting' }).result).toBe('open');
    expect(evaluationDecision({ status: 'approved' }).result).toBe('passed');
    expect(evaluationDecision({ status: 'rejected' }).result).toBe('rejected');
  });
});

describe('a job offer', () => {
  it('the applicant refused is not a rejection by the company', () => {
    expect(offerDecision({ status: 'rejected', respondedAt: at })).toMatchObject({
      result: 'declined',
      at,
      by: null,
    });
  });

  it('is open until it is answered, and closed when it lapses', () => {
    expect(offerDecision({ status: 'draft' }).result).toBe('open');
    expect(offerDecision({ status: 'accepted' }).result).toBe('passed');
    expect(offerDecision({ status: 'expired' }).result).toBe('closed');
    expect(offerDecision({ status: 'withdrawn', withdrawnBy: by })).toMatchObject({
      result: 'closed',
      by,
    });
  });
});
