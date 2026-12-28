// An adjustment's form (P5 plan §8.1), over a mocked repository: under which key it is found, at which
// statuses there is one, that printing it writes nothing, and that the record offers it where the route
// gives it. The same runs on a real database in `administration-stock-adjustments.spec.ts`.
import {
  ADJ_TAKES_SIGNED_COPY,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../shared/errors';
import type { AuthContext, ScopeSelector } from '../../../../shared/types';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({ findById: vi.fn() }));
// A write would fail on what this does not hold.
vi.mock('./stock-adjustment.repository', () => ({
  administrationStockAdjustmentRepository: { findById: mocks.findById },
}));

const { administrationStockAdjustmentService: service } =
  await import('./stock-adjustment.service');

const VIEW = 'administrationStockAdjustment.view';
const APPROVE = 'administrationStockAdjustment.approve';
const ADJUSTMENT = '64a0000000000000000000f1';
const [BRANCH, OTHER_BRANCH] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const caller = (permissions: Record<string, DataScope>, branchId = BRANCH): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId,
  departmentId: '64a0000000000000000000c1',
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const reader = caller({ [VIEW]: 'branch' });
const names = (ar: string) => ({ ar, en: ar });
const adjustment = (status: string): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(ADJUSTMENT),
    number: 'ADJ-2026-000005',
    businessDate: new Date('2026-12-20T00:00:00.000Z'),
    status,
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branch: { code: 'CAI', name: names('القاهرة') },
    notes: null,
    lines: [],
    approvalSteps: [],
    submittedByName: 'منى تجريبي',
    keeperName: null,
  }) as unknown as AdministrationStockAdjustmentDoc;

/** The status and the code an act is refused with, then each `field · code`. */
const refusal = async (act: Promise<unknown>): Promise<string[]> => {
  const thrown: unknown = await act.then(
    () => null,
    (err: unknown) => err,
  );
  if (!(thrown instanceof AppError)) throw new Error(`not refused: ${String(thrown)}`);
  return [
    `${String(thrown.httpStatus)} ${thrown.code}`,
    ...(thrown.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
  ];
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('a print of an adjustment', () => {
  it('is what waits on a decision, or is posted, and says that a draft, a rejected and a cancelled one have no paper', async () => {
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      mocks.findById.mockResolvedValue(adjustment(status));
      if (ADJ_TAKES_SIGNED_COPY[status]) {
        const paper = await service.print(ADJUSTMENT, reader);
        expect([paper.status, paper.number], status).toEqual([status, 'ADJ-2026-000005']);
      } else {
        // A draft that was returned keeps its number, and is as much a draft as another.
        expect(await refusal(service.print(ADJUSTMENT, reader)), status).toEqual([
          '422 ADMINISTRATION_TRANSITION_BLOCKED',
          'status · notAvailable',
        ]);
      }
    }
  });

  it('is found under the key that reads alone, and by a department’s reader too', async () => {
    mocks.findById.mockResolvedValue(adjustment('posted'));
    await service.print(ADJUSTMENT, caller({ [VIEW]: 'department', [APPROVE]: 'organization' }));
    expect(mocks.findById.mock.calls).toMatchObject([[ADJUSTMENT, { scope: 'department' }]]);
    mocks.findById.mockResolvedValue(null);
    expect(await refusal(service.print(ADJUSTMENT, reader))).toEqual(['404 NOT_FOUND']);
  });

  it('is offered by the record to whoever’s `.view` finds it, and held where only another key opened that record', async () => {
    const doc = adjustment('posted');
    // The scope as the database would take it: `own` finds none, and a branch its own alone.
    mocks.findById.mockImplementation((_: string, { scope, branchId }: ScopeSelector) =>
      Promise.resolve(
        scope === 'organization' || (scope !== 'own' && branchId === BRANCH) ? doc : null,
      ),
    );
    for (const [ctx, offered, answer] of [
      [reader, [null], 'posted'],
      [caller({ [VIEW]: 'department' }), [null], 'posted'],
      // Whoever decides it from another branch, whose `.view` covers that branch alone.
      [caller({ [VIEW]: 'branch', [APPROVE]: 'organization' }, OTHER_BRANCH), ['outOfReach'], 404],
      // Whoever only decides it: the route's own key refuses them before this.
      [caller({ [APPROVE]: 'organization' }), [], 404],
    ] as const) {
      const acts = service.actionsFor(doc, ctx, null).filter(({ key }) => key === 'print');
      expect(acts.map(({ reason }) => reason)).toEqual(offered);
      const given = await service.print(ADJUSTMENT, ctx).then(
        ({ status }) => status,
        (err: unknown) => (err instanceof AppError ? err.httpStatus : err),
      );
      expect(given).toBe(answer);
    }
  });
});
