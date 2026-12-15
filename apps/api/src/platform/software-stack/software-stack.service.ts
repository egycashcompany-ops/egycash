// «البرمجيات والإصدارات» (/system/stack): the page's read, and «فحص الآن».
//
// The read never fails because of a check: the newest stored run is read if it can be, and when
// it cannot (the database slow, the collection missing) the page computes with no run at all —
// every row "not checked" — and says so, rather than answering 500.
//
// «فحص الآن» does not run the check here. It queues the scheduled task the worker already runs
// nightly (`enqueue('scheduled', …)` — not through the scheduler feature, which would be an import
// cycle, and not through the scheduled-tasks route, whose key has no page). Two Redis leases keep
// it to one at a time: RUNNING, held by the worker's run, and REQUESTED, set here and cleared by
// the end of any run. A BullMQ job id cannot do this: the queue keeps completed jobs, and a fixed
// id would silently swallow every later request. While the scheduled task is paused, «فحص الآن» is
// refused (409) rather than queued.
//
// Asking for a check also needs the read key: the answer is the page, and the page is the list
// `softwareStack.view` guards. Every refusal here is audited, as `authorize` audits its own.
import { randomUUID } from 'node:crypto';
import {
  ErrorCodes,
  SOFTWARE_COMPONENTS,
  SOFTWARE_STACK_TASK_KEY,
  cairoYmd,
  type SoftwareStackDto,
} from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { enqueue } from '../../infrastructure/queue/jobs';
import { getCache } from '../../infrastructure/redis/cache';
import { ConflictError, ForbiddenError } from '../../shared/errors';
import { scopeOf, type AuthContext } from '../../shared/types';
import { auditService } from '../audit';
import { APP_VERSION } from '../kernel/app-version';
import {
  SOFTWARE_STACK_REQUESTED_KEY,
  SOFTWARE_STACK_REQUESTED_TTL_SECONDS,
  SOFTWARE_STACK_RUNNING_KEY,
  softwareStackCheckPaused,
} from './software-stack.check';
import { SoftwareStackCheckModel, type SoftwareStackCheckDoc } from './software-stack-check.model';
import { buildSoftwareStackDto, type SoftwareStackSnapshot } from './software-stack.logic';
import { SOFTWARE_STACK_MANIFEST } from './software-stack.manifest';
import { apiProbes } from './software-stack.probes';

/**
 * 403 unless the key is held company-wide. The list is the system's attack surface, and a check
 * reaches the public registries on the whole company's behalf: neither is a branch's business.
 * The refusal is audited like the route's own (`permissionDenied`), naming the scope it lacked.
 */
const assertCompanyWide = async (
  ctx: AuthContext,
  key: 'softwareStack.view' | 'softwareStack.check',
): Promise<void> => {
  if (scopeOf(ctx, key) === 'organization') return;
  await auditService.record({
    entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
    action: 'permissionDenied',
    changes: [{ field: 'permission', old: null, new: `${key}@organization` }],
  });
  throw new ForbiddenError(
    `${key} must be held at organization scope — the software list is company-wide`,
  );
};

const newestSnapshot = async (): Promise<SoftwareStackSnapshot | null> => {
  try {
    return await SoftwareStackCheckModel.findOne()
      .sort({ finishedAt: -1 })
      .lean<SoftwareStackCheckDoc>()
      .exec();
  } catch (error) {
    logger.warn({ err: error }, 'software stack: the last check could not be read');
    return null;
  }
};

const leaseValue = async (key: string): Promise<string | null> => {
  try {
    return await getCache().get(key);
  } catch {
    return null;
  }
};

/** `${iso}|…` → the ISO instant at its start, or null. */
const leaseInstant = (value: string | null): string | null => {
  const iso = value?.split('|')[0];
  return iso !== undefined && !Number.isNaN(Date.parse(iso)) ? iso : null;
};

class SoftwareStackService {
  /** GET — every row, with what is known about it now. */
  async getOverview(ctx: AuthContext, now: Date = new Date()): Promise<SoftwareStackDto> {
    await assertCompanyWide(ctx, 'softwareStack.view');
    return this.overview(now);
  }

  /**
   * POST /checks — queues a check now, unless the scheduled task is paused or a check is already
   * waiting or running (409). Answers with the page, so it needs the read key as well.
   */
  async requestCheck(ctx: AuthContext, now: Date = new Date()): Promise<SoftwareStackDto> {
    await assertCompanyWide(ctx, 'softwareStack.check');
    await assertCompanyWide(ctx, 'softwareStack.view');
    if (await softwareStackCheckPaused()) {
      throw new ConflictError(
        'the software check is paused in the scheduled tasks',
        ErrorCodes.SOFTWARE_STACK_CHECK_PAUSED,
      );
    }
    const cache = getCache();
    if ((await cache.get(SOFTWARE_STACK_RUNNING_KEY)) !== null) {
      throw new ConflictError(
        'a software check is already running',
        ErrorCodes.SOFTWARE_STACK_CHECK_BUSY,
      );
    }
    const value = `${now.toISOString()}|${ctx.userId}|${randomUUID()}`;
    if (
      !(await cache.setIfAbsent(
        SOFTWARE_STACK_REQUESTED_KEY,
        value,
        SOFTWARE_STACK_REQUESTED_TTL_SECONDS,
      ))
    ) {
      throw new ConflictError(
        'a software check is already waiting',
        ErrorCodes.SOFTWARE_STACK_CHECK_BUSY,
      );
    }
    try {
      await enqueue(
        'scheduled',
        SOFTWARE_STACK_TASK_KEY,
        { trigger: 'request' },
        { attempts: 1 },
        {
          principal: { userId: ctx.userId, kind: 'user' },
        },
      );
    } catch (error) {
      await cache.delIfValue(SOFTWARE_STACK_REQUESTED_KEY, value).catch(() => undefined);
      throw error;
    }
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'softwareStack', entityId: 'default' },
      action: 'update',
      changes: [{ field: 'check', old: null, new: 'requested' }],
    });
    return this.overview(new Date());
  }

  private async overview(now: Date): Promise<SoftwareStackDto> {
    const [probes, snapshot, requested, running] = await Promise.all([
      apiProbes(now.getTime()),
      newestSnapshot(),
      leaseValue(SOFTWARE_STACK_REQUESTED_KEY),
      leaseValue(SOFTWARE_STACK_RUNNING_KEY),
    ]);
    return buildSoftwareStackDto({
      catalog: SOFTWARE_COMPONENTS,
      manifest: SOFTWARE_STACK_MANIFEST,
      probes,
      snapshot,
      today: cairoYmd(now),
      appVersion: APP_VERSION,
      now,
      requestedAt: leaseInstant(requested),
      running: running !== null,
    });
  }
}

export const softwareStackService = new SoftwareStackService();
