// The send queue's kinds (offline-mode design §3.1, §3.7, §3.10, §6): the closed list of forms
// that may wait on the phone, pinned.
//
// - Every `apps/web/src/modules/*/offline.ts` is imported and registered, and the registered kinds
//   are exactly `['attendanceRegularization']`: a module that starts queueing a form fails this
//   spec until the pin is edited and the kind is reviewed against §3.7's rule.
// - The kind's body schema has no `employeeId` (rule 1: the caller's own employee only), so HR's
//   direct edit can never be queued; and it is the contracts' queue-kind schema, strict.
// - The kind is sent under the item's own id as the `clientRequestId`, makes the online filing's
//   keys stale, and opens My Attendance on `?resend=<id>` for `queue.editResend`.
import { QueuedAttendanceRegularizationSchema } from '@ecms/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REGULARIZATION_WRITE_KEYS } from '../../../modules/hr/attendance/api/attendance-queries';
import { queueKindOf, queueKinds, resetQueueKinds } from './kinds';

const MODULES = import.meta.glob<{ registerOffline?: unknown }>('../../../modules/*/offline.ts', {
  eager: true,
});

const createRegularization = vi.fn(async (body: unknown) => ({ id: 'reg-1', body }));
vi.mock('../../../modules/hr/attendance/api/attendance-api', () => ({
  createRegularization: (body: unknown) => createRegularization(body),
}));

beforeAll(() => {
  resetQueueKinds();
  for (const module of Object.values(MODULES)) {
    if (typeof module.registerOffline === 'function') (module.registerOffline as () => void)();
  }
});

afterAll(() => {
  resetQueueKinds();
});

const ID = '6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6';
const FILING = {
  workDate: '2026-07-15T00:00:00.000Z',
  proposedInAt: '2026-07-15T06:00:00.000Z',
  proposedOutAt: '2026-07-15T14:00:00.000Z',
  reason: 'forgot to punch out',
};

describe('the registered kinds', () => {
  it('are registered by every module that has an offline.ts', () => {
    expect(Object.keys(MODULES)).toEqual(['../../../modules/hr/offline.ts']);
  });

  it('are exactly attendanceRegularization: the list is closed', () => {
    expect(queueKinds().map((kind) => kind.kind)).toEqual(['attendanceRegularization']);
  });
});

describe('attendanceRegularization', () => {
  const kind = () => {
    const found = queueKindOf('attendanceRegularization');
    if (found === null) throw new Error('not registered');
    return found;
  };

  it("is the contracts' queue-kind schema, which has no employeeId", () => {
    expect(kind().schema).toBe(QueuedAttendanceRegularizationSchema);
    // Zod 4 keeps the two refinements on the object itself, so its shape is read directly.
    const shape = QueuedAttendanceRegularizationSchema.shape;
    expect(Object.keys(shape).sort()).toEqual([
      'clientRequestId',
      'proposedInAt',
      'proposedOutAt',
      'reason',
      'workDate',
    ]);
  });

  it('refuses a body that names an employee: HR’s direct edit is never queued', () => {
    expect(kind().schema.safeParse(FILING).success).toBe(true);
    expect(
      kind().schema.safeParse({ ...FILING, employeeId: '0123456789abcdef01234567' }).success,
    ).toBe(false);
  });

  it('is sent under the item’s own id as the clientRequestId', async () => {
    const parsed = kind().schema.safeParse(FILING);
    if (!parsed.success) throw new Error('the filing parses');
    await kind().send(parsed.data, ID);
    expect(createRegularization).toHaveBeenCalledTimes(1);
    expect(createRegularization.mock.calls[0]?.[0]).toMatchObject({ clientRequestId: ID });
    expect(createRegularization.mock.calls[0]?.[0]).not.toHaveProperty('employeeId');
  });

  it('makes the online filing’s keys stale', () => {
    expect(kind().invalidates).toEqual(REGULARIZATION_WRITE_KEYS.map((key) => [...key]));
  });

  it('opens My Attendance on the item for queue.editResend', () => {
    expect(kind().editPath(ID)).toBe(`/attendance/me?resend=${ID}`);
  });

  it('is named by the dialog’s own title', () => {
    expect(kind().titleKey).toBe('attendance.reg.title');
  });
});
