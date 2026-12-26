// Who is told, and that telling somebody never costs the act it follows.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HrPerformanceTemplates } from '@ecms/contracts';
import { type PerformanceReviewDoc } from './performance-review.model';

const { notify, logins, waiting } = vi.hoisted(() => ({
  notify: vi.fn(),
  logins: vi.fn(),
  waiting: vi.fn(),
}));
vi.mock('../../../../platform/notifications', () => ({ notificationsService: { notify } }));
vi.mock('../../../../platform/users', () => ({ userService: { activeEmployeeLogins: logins } }));
vi.mock('../performance.repository', () => ({
  performanceCycleRepository: { findById: async () => ({ name: { ar: 'دورة', en: 'Round' } }) },
  performanceReviewRepository: { countDraftsByEvaluatorSystem: waiting },
}));

const { tellAssigned, tellReturned, tellRoundEvaluators } = await import('./evaluator-notices');

const review = (evaluatorId: Types.ObjectId | null): PerformanceReviewDoc =>
  ({
    cycleId: new Types.ObjectId(),
    cycleName: { ar: 'دورة', en: 'Round' },
    employeeCode: 'EG-1',
    evaluatorId,
    returnedReason: 'سبب',
  }) as unknown as PerformanceReviewDoc;

const recipients = (): string[] =>
  notify.mock.calls.map(([input]) => (input as { to: { userId: string } }).to.userId);

beforeEach(() => {
  notify.mockReset().mockResolvedValue([]);
  logins.mockReset();
  waiting.mockReset();
});

describe('a round opened', () => {
  it('tells each evaluator with a login once for the round, with their own count', async () => {
    waiting.mockResolvedValue(
      new Map([
        ['e1', 3],
        ['e2', 1],
        ['e3', 2],
      ]),
    );
    logins.mockResolvedValue(
      new Map([
        ['e1', 'u1'],
        ['e3', 'u3'],
      ]),
    );
    await tellRoundEvaluators('c1');
    expect(recipients()).toEqual(['u1', 'u3']);
    expect(notify).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ data: { cycleAr: 'دورة', cycleEn: 'Round', count: '3' } }),
      { idempotencyKey: `${HrPerformanceTemplates.ReviewsToWrite}:c1` },
    );
  });

  it('goes on to the next when one cannot be told', async () => {
    waiting.mockResolvedValue(
      new Map([
        ['e1', 1],
        ['e2', 1],
      ]),
    );
    logins.mockResolvedValue(
      new Map([
        ['e1', 'u1'],
        ['e2', 'u2'],
      ]),
    );
    notify.mockRejectedValueOnce(new Error('down'));
    await tellRoundEvaluators('c1');
    expect(recipients()).toEqual(['u1', 'u2']);
  });
});

describe('one review', () => {
  it('sent back names the employee and never the reason', async () => {
    const evaluatorId = new Types.ObjectId();
    logins.mockResolvedValue(new Map([[String(evaluatorId), 'u1']]));
    await tellReturned(review(evaluatorId));
    expect(recipients()).toEqual(['u1']);
    expect(notify.mock.calls[0]?.[0]).toMatchObject({
      template: HrPerformanceTemplates.ReviewReturned,
      data: { employeeCode: 'EG-1' },
    });
    expect(JSON.stringify(notify.mock.calls)).not.toContain('سبب');
  });

  it('tells nobody when it names nobody, or somebody with no login', async () => {
    logins.mockResolvedValue(new Map());
    await tellReturned(review(null));
    await tellReturned(review(new Types.ObjectId()));
    expect(notify).not.toHaveBeenCalled();
  });

  it('never fails the assignment it follows', async () => {
    logins.mockRejectedValue(new Error('down'));
    await expect(tellAssigned(review(new Types.ObjectId()))).resolves.toBeUndefined();
  });
});
