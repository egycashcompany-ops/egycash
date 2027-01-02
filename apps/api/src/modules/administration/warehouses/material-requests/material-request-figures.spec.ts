// The material requests awaiting a decision, as the company-wide screens count them (P6 plan §11.3; P6.2):
// those on a chain alone, by the branch each was filed in, and no amount.
import { expect, it, vi } from 'vitest';

const countBy = vi.hoisted(() => vi.fn());
vi.mock('./material-request.repository', () => ({
  administrationMaterialRequestRepository: { countBy },
}));

const { materialRequestStanding } = await import('./material-request-figures');

it('counts the requests on a chain, by branch', async () => {
  const [one, other] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
  countBy.mockResolvedValue([
    { id: one, count: 3 },
    { id: other, count: 2 },
  ]);
  const readings = await materialRequestStanding();
  expect(countBy.mock.calls).toEqual([['branchId', { status: { $in: ['pendingApproval'] } }]]);
  expect(readings).toEqual([
    {
      key: 'materialRequestsAwaiting',
      total: { value: 5, of: null },
      byBranch: [
        { branchId: one, value: 3, of: null },
        { branchId: other, value: 2, of: null },
      ],
      money: [],
      filedUnder: [],
    },
  ]);
});
