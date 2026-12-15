// «البرمجيات والإصدارات»'s service: both keys company-wide only, every refusal audited, «فحص الآن» one
// at a time behind the two leases, refused while the scheduled task is paused, and audited as a
// literal pair, a failed queue giving its lease back — and a page that still answers when the last
// check cannot be read. Asking for a check answers with the page, so it needs the read key too.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, SOFTWARE_STACK_TASK_KEY } from '@ecms/contracts';
import { getCache } from '../../infrastructure/redis/cache';
import { type AuthContext } from '../../shared/types';

const h = vi.hoisted(() => ({
  readFails: false,
  enqueueFails: false,
  taskStatus: 'active' as 'active' | 'paused',
}));

vi.mock('./software-stack-check.model', () => ({
  SoftwareStackCheckModel: {
    findOne: () => ({
      sort: () => ({
        lean: () => ({
          exec: async () => {
            if (h.readFails) throw new Error('database unavailable');
            return null;
          },
        }),
      }),
    }),
  },
}));
vi.mock('../scheduler/scheduled-task.model', () => ({
  ScheduledTaskModel: {
    findOne: () => ({ lean: () => ({ exec: async () => ({ status: h.taskStatus }) }) }),
  },
}));
vi.mock('./software-stack.probes', () => ({
  apiProbes: async () => ({
    node: '22.12.0',
    npm: null,
    mongo: '7.0.24',
    redis: null,
    configured: { ocr: false, clamav: false, n8n: false },
  }),
}));
vi.mock('../../infrastructure/queue/jobs', () => ({
  enqueue: vi.fn(async () => {
    if (h.enqueueFails) throw new Error('redis unreachable');
  }),
}));
vi.mock('../audit', () => ({ auditService: { record: vi.fn(async () => undefined) } }));

const { enqueue } = await import('../../infrastructure/queue/jobs');
const { auditService } = await import('../audit');
const { softwareStackService } = await import('./software-stack.service');
const { SOFTWARE_STACK_REQUESTED_KEY, SOFTWARE_STACK_RUNNING_KEY } =
  await import('./software-stack.check');

const ctx = (
  scope: 'organization' | 'branch' = 'organization',
  permissions: AuthContext['permissions'] = {
    'softwareStack.view': scope,
    'softwareStack.check': scope,
  },
): AuthContext => ({
  userId: '64b7f0c2a1b2c3d4e5f60718',
  sessionId: 's-1',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: true,
});

/** The `permissionDenied` row a refusal writes. */
const denied = (key: string) => ({
  entityRef: { moduleId: 'platform', entityType: 'user', entityId: '64b7f0c2a1b2c3d4e5f60718' },
  action: 'permissionDenied',
  changes: [{ field: 'permission', old: null, new: `${key}@organization` }],
});

beforeEach(async () => {
  h.readFails = false;
  h.enqueueFails = false;
  h.taskStatus = 'active';
  vi.clearAllMocks();
  await getCache().del(SOFTWARE_STACK_REQUESTED_KEY, SOFTWARE_STACK_RUNNING_KEY);
});

describe('reading the page', () => {
  it('answers every row of the catalog, before any check, as not checked', async () => {
    const dto = await softwareStackService.getOverview(ctx());
    expect(dto.components.length).toBeGreaterThan(80);
    expect(dto.check.lastFinishedAt).toBeNull();
    expect(dto.components.find((c) => c.id === 'express')?.security.status).toBe('notChecked');
    expect(dto.components.find((c) => c.id === 'mongodb')?.installed.version).toBe('7.0.24');
  });

  it('refuses a holder whose key is not company-wide, and audits the refusal', async () => {
    await expect(softwareStackService.getOverview(ctx('branch'))).rejects.toMatchObject({
      httpStatus: 403,
    });
    expect(auditService.record).toHaveBeenCalledWith(denied('softwareStack.view'));
  });

  it('still answers when the last check cannot be read', async () => {
    h.readFails = true;
    const dto = await softwareStackService.getOverview(ctx());
    expect(dto.check.sources).toBeNull();
    expect(dto.components.length).toBeGreaterThan(80);
  });

  it('says when a check is waiting and when one is running', async () => {
    await getCache().setIfAbsent(SOFTWARE_STACK_REQUESTED_KEY, '2026-12-14T08:00:00.000Z|u|x', 900);
    await getCache().setIfAbsent(SOFTWARE_STACK_RUNNING_KEY, '2026-12-14T08:00:01.000Z|y', 600);
    const dto = await softwareStackService.getOverview(ctx());
    expect(dto.check.requestedAt).toBe('2026-12-14T08:00:00.000Z');
    expect(dto.check.running).toBe(true);
  });
});

describe('«فحص الآن»', () => {
  it('queues the scheduled task for the caller and audits the request', async () => {
    const dto = await softwareStackService.requestCheck(ctx());
    // The payload says who queued it, so a pause can still stop the job before it runs.
    expect(enqueue).toHaveBeenCalledWith(
      'scheduled',
      SOFTWARE_STACK_TASK_KEY,
      { trigger: 'request' },
      { attempts: 1 },
      { principal: { userId: '64b7f0c2a1b2c3d4e5f60718', kind: 'user' } },
    );
    expect(auditService.record).toHaveBeenCalledWith({
      entityRef: { moduleId: 'platform', entityType: 'softwareStack', entityId: 'default' },
      action: 'update',
      changes: [{ field: 'check', old: null, new: 'requested' }],
    });
    expect(dto.check.requestedAt).not.toBeNull();
  });

  it('refuses a holder whose key is not company-wide, before anything is queued', async () => {
    await expect(softwareStackService.requestCheck(ctx('branch'))).rejects.toMatchObject({
      httpStatus: 403,
    });
    expect(enqueue).not.toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledWith(denied('softwareStack.check'));
  });

  it('refuses a holder of the check key alone: the answer is the page, which is the read key’s', async () => {
    const checkOnly = ctx('organization', { 'softwareStack.check': 'organization' });
    await expect(softwareStackService.requestCheck(checkOnly)).rejects.toMatchObject({
      httpStatus: 403,
    });
    expect(enqueue).not.toHaveBeenCalled();
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
    expect(auditService.record).toHaveBeenCalledWith(denied('softwareStack.view'));
    expect(auditService.record).toHaveBeenCalledTimes(1);
  });

  it('is refused (409) while the scheduled task is paused, and queues nothing', async () => {
    h.taskStatus = 'paused';
    await expect(softwareStackService.requestCheck(ctx())).rejects.toMatchObject({
      httpStatus: 409,
      code: ErrorCodes.SOFTWARE_STACK_CHECK_PAUSED,
    });
    expect(enqueue).not.toHaveBeenCalled();
    // No lease: the page does not show a check in flight that will never run.
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
  });

  it('is busy (409) while a run holds its lease', async () => {
    await getCache().setIfAbsent(SOFTWARE_STACK_RUNNING_KEY, 'run', 600);
    await expect(softwareStackService.requestCheck(ctx())).rejects.toMatchObject({
      httpStatus: 409,
      code: ErrorCodes.SOFTWARE_STACK_CHECK_BUSY,
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('is busy (409) while an earlier request is still waiting', async () => {
    await getCache().setIfAbsent(SOFTWARE_STACK_REQUESTED_KEY, 'earlier', 900);
    await expect(softwareStackService.requestCheck(ctx())).rejects.toMatchObject({
      httpStatus: 409,
      code: ErrorCodes.SOFTWARE_STACK_CHECK_BUSY,
    });
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBe('earlier');
  });

  it('gives its lease back when the queue refuses, and says so', async () => {
    h.enqueueFails = true;
    await expect(softwareStackService.requestCheck(ctx())).rejects.toThrow('redis unreachable');
    expect(await getCache().get(SOFTWARE_STACK_REQUESTED_KEY)).toBeNull();
    expect(auditService.record).not.toHaveBeenCalled();
  });
});
