// A leaver among the stores' keepers (P6 plan §7.9): one row in the history of each store they are named on, by
// nobody, and nothing else of any kind. The stores and the platform's audit and realtime are mocked; HR's event,
// the query and its index are the integration suite's (`administration-leavers.spec.ts`).
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type EventEnvelope } from '@ecms/contracts';

const mocks = vi.hoisted(() => ({ keptBy: vi.fn(), record: vi.fn(), publish: vi.fn() }));
vi.mock('./warehouse.repository', () => ({
  // One method, a read: an act that wrote to a store would call another, which is not there.
  administrationWarehouseRepository: { keptBy: mocks.keptBy },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const { recordKeeperExit } = await import('./warehouse-keeper-exit');

const KEEPER = '64a0000000000000000000e7';
const STORES = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
/** HR's event, as the bus hands it over. */
const exited = (payload: unknown): EventEnvelope => ({
  id: '0b8f3e52-7d0e-4a5c-9f60-1d2c3b4a5e6f',
  name: 'hr.employee.exited',
  schemaVersion: 1,
  occurredAt: new Date('2027-01-02T09:00:00.000Z'),
  actorId: '64a0000000000000000000a1',
  payload,
});
const LEFT = { code: '000812', exitType: 'resignation', effectiveDate: '2027-01-02' };
const PAYLOAD = { employeeId: KEEPER, ...LEFT };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the exit of a store’s keeper', () => {
  it('leaves one row on each store that names them, which says who left and by what event, and no person as its actor', async () => {
    mocks.keptBy.mockResolvedValue(STORES.map((id) => ({ _id: new Types.ObjectId(id) })));

    await recordKeeperExit(exited(PAYLOAD));

    expect(mocks.keptBy.mock.calls).toEqual([[KEEPER]]);
    expect(mocks.record.mock.calls).toEqual(
      STORES.map((entityId) => [
        {
          entityRef: { moduleId: 'administration', entityType: 'warehouse', entityId },
          action: 'alertRaised',
          actor: { userId: null, ip: null, userAgent: null },
          changes: [
            { field: 'exitedEmployeeId', old: null, new: KEEPER },
            { field: 'source', old: null, new: 'hr.employee.exited' },
          ],
        },
      ]),
    );
    expect(mocks.publish, 'no screen has anything to read again').not.toHaveBeenCalled();
  });

  it('writes nothing for somebody who keeps no store', async () => {
    mocks.keptBy.mockResolvedValue([]);
    await recordKeeperExit(exited(PAYLOAD));
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('reads no store for an event that names no employee', async () => {
    await expect(Promise.resolve(recordKeeperExit(exited(LEFT)))).rejects.toThrow();
    expect(mocks.keptBy).not.toHaveBeenCalled();
  });
});
