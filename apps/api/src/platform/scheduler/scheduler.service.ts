// Thin scheduler (Review R3): services DECLARE tasks in code; the registry syncs to
// one collection (inventory + pause/run-now controls); BullMQ job schedulers execute.
import { type ScheduledTaskDto } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import {
  enqueue,
  registerJobHandler,
  removeRepeatable,
  scheduleRepeatable,
  syncRepeatables,
} from '../../infrastructure/queue/jobs';
import { NotFoundError } from '../../shared/errors';
import { auditService } from '../audit';
import { ScheduledTaskModel, type ScheduledTaskDoc } from './scheduled-task.model';

export interface ScheduledTaskDeclaration {
  /** `<service>.<taskName>`, e.g. `platform.outboxSweep`. */
  key: string;
  description: string;
  /** 5-field cron expression. */
  cron: string;
  ownerService: string;
  /**
   * The job's payload is `{}` for the nightly run and for a run-now. A feature that queues its own
   * task may say why in it, so a pause can stop the runs it starts by itself and still let an
   * operator's run-now through (`software-stack.check.ts`).
   */
  handler: (payload?: unknown) => Promise<void>;
  /**
   * Whether a failed run is retried by the job queue (its attempts and backoff). True unless said
   * otherwise. False for a task whose next run IS the retry — a per-minute poll: its retries (four,
   * 2 to 16 seconds apart) run on into the next minutes, meet those minutes' runs, and pile onto
   * whatever they call (2026-11-13, the ATM mailbox). A failure is still recorded and logged; it is not rethrown.
   */
  retry?: boolean;
}

class SchedulerService {
  private readonly declarations = new Map<string, ScheduledTaskDeclaration>();

  declareTask(declaration: ScheduledTaskDeclaration): void {
    if (this.declarations.has(declaration.key)) {
      throw new Error(`duplicate scheduled task: ${declaration.key}`);
    }
    this.declarations.set(declaration.key, declaration);
    registerJobHandler('scheduled', declaration.key, async (payload) => {
      try {
        await declaration.handler(payload);
        await ScheduledTaskModel.updateOne(
          { key: declaration.key },
          { $set: { lastRunAt: new Date(), lastResult: 'ok' } },
        ).exec();
      } catch (error) {
        await ScheduledTaskModel.updateOne(
          { key: declaration.key },
          { $set: { lastRunAt: new Date(), lastResult: 'failed' } },
        ).exec();
        logger.error({ err: error, task: declaration.key }, 'scheduled task failed');
        if (declaration.retry !== false) throw error;
      }
    });
  }

  /** Boot: mirror declarations into the registry collection (keeps manual pause state). */
  async syncRegistry(): Promise<void> {
    const keys = [...this.declarations.keys()];
    for (const declaration of this.declarations.values()) {
      await ScheduledTaskModel.updateOne(
        { key: declaration.key },
        {
          $set: {
            description: declaration.description,
            cron: declaration.cron,
            ownerService: declaration.ownerService,
          },
          $setOnInsert: { status: 'active' },
        },
        { upsert: true },
      ).exec();
    }
    await ScheduledTaskModel.deleteMany({ key: { $nin: keys } }).exec();
  }

  /** Worker boot: arm every active task, and disarm whatever else is still armed. */
  async startSchedules(): Promise<void> {
    let rows = await ScheduledTaskModel.find().lean<ScheduledTaskDoc[]>().exec();
    let settled = false;
    while (!settled) {
      const wanted = rows.flatMap((row) => {
        const declaration = this.declarations.get(row.key);
        if (declaration === undefined || row.status !== 'active') return [];
        return [{ jobName: row.key, cron: declaration.cron, data: {} }];
      });
      const synced = await syncRepeatables('scheduled', wanted);
      logger.info({ count: rows.length, ...synced }, 'scheduler armed');

      // A task paused or resumed while that ran was settled by its old status, which undoes what the
      // pause or the resume did to the queue. So go by the registry again until it has not moved.
      const before = new Map(rows.map((row) => [row.key, row.status]));
      rows = await ScheduledTaskModel.find().lean<ScheduledTaskDoc[]>().exec();
      settled = rows.every((row) => row.status === before.get(row.key));
    }
  }

  async list(): Promise<ScheduledTaskDto[]> {
    const rows = await ScheduledTaskModel.find().sort({ key: 1 }).lean<ScheduledTaskDoc[]>().exec();
    return rows.map((row) => ({
      key: row.key,
      description: row.description,
      cron: row.cron,
      ownerService: row.ownerService,
      status: row.status,
      lastRunAt: row.lastRunAt === null ? null : row.lastRunAt.toISOString(),
      lastResult: row.lastResult,
    }));
  }

  private async getTask(key: string): Promise<ScheduledTaskDoc> {
    const row = await ScheduledTaskModel.findOne({ key }).lean<ScheduledTaskDoc>().exec();
    if (row === null) throw new NotFoundError('Unknown scheduled task');
    return row;
  }

  async pause(key: string): Promise<void> {
    const row = await this.getTask(key);
    await ScheduledTaskModel.updateOne({ key }, { $set: { status: 'paused' } }).exec();
    await removeRepeatable('scheduled', key, row.cron);
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'scheduledTask', entityId: key },
      action: 'update',
      changes: [{ field: 'status', old: row.status, new: 'paused' }],
    });
  }

  async resume(key: string): Promise<void> {
    const row = await this.getTask(key);
    await ScheduledTaskModel.updateOne({ key }, { $set: { status: 'active' } }).exec();
    await scheduleRepeatable('scheduled', key, row.cron, {});
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'scheduledTask', entityId: key },
      action: 'update',
      changes: [{ field: 'status', old: row.status, new: 'active' }],
    });
  }

  async runNow(key: string): Promise<void> {
    await this.getTask(key);
    await enqueue('scheduled', key, {});
  }
}

export const schedulerService = new SchedulerService();
