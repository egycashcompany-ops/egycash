// ENTRYPOINT: worker process — BullMQ consumers for audit, outbox and scheduled
// queues (ADR-009). Deployed as a separate service from day one.
import { initSentry } from './infrastructure/observability/sentry';
import { logger } from './infrastructure/logging/logger';
import { disconnectMongo } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues, startWorkers } from './infrastructure/queue/jobs';
import { bootPlatform } from './platform/kernel/bootstrap';
import { startAuditIndexBuild } from './platform/audit';
import { schedulerService } from './platform/scheduler';
import { startSoftwareStackCheckAfterDeploy } from './platform/software-stack';
import { moduleManifests } from './modules';
import { startAccidentsClearGoLive } from './modules/fleet/go-live/accidents-clear';
import { startViolationsRestoreGoLive } from './modules/fleet/go-live/violations-restore';
import { startOdometerFixGoLive } from './modules/fleet/go-live/odometer-fix';
import { startReadingsFixGoLive } from './modules/fleet/go-live/readings-fix';
import { startDealershipBackfillGoLive } from './modules/fleet/go-live/dealership-backfill';
import { startItAssetRestartGoLive } from './modules/it/go-live/asset-restart';
import { startItConsumableTypesGoLive } from './modules/it/go-live/consumable-types';
import { startItConsumableCounterTypesGoLive } from './modules/it/go-live/consumable-counter-types';

const main = async (): Promise<void> => {
  initSentry('worker');
  await bootPlatform({ modules: moduleManifests });
  // The worker runs the hourly security-signal sweep these audit_logs indexes exist for, so it
  // builds them too: on a deployment whose api comes up second, or not at all, the sweep still
  // gets them. Idempotent, and safe beside the api's own call (platform/audit/audit-indexes.ts).
  startAuditIndexBuild();

  // The go-live steps that still start — see `server.ts` for why they are started by the
  // long-running processes and not by the module seed, and why no step that reads a file starts
  // any more. Both processes start these and the lease elects one; the worker is here so they
  // still run on a deployment whose api happens to come up second, or not at all.
  //
  // «حل كل المشاكل دى كلها» — the ticks the reload took back, cars 150 / 153's readings, and the
  // accidents screen emptied before its reload.
  startAccidentsClearGoLive();
  startViolationsRestoreGoLive();
  startOdometerFixGoLive();
  // «الرقم اللى بعد التاريخ دا بتاع الصيانه الرقم التانى بتاعت القراءة اللى النهارده» — four cars'
  // readings brought into line with the owner's readings of 11 October (see the file).
  startReadingsFixGoLive();
  // «دول مظهروش فى شاشه التوكيل» — the dealership rows the check-out never opened for the visits
  // out since 1 September, before the screen went live; after both workshop books (see the file).
  startDealershipBackfillGoLive();
  // «شيل كل الأصول معادا AST-00005 وخليه AST-00001» — confirmed by the owner on 4 October: the IT
  // asset register restarted, once, softly (see the file).
  startItAssetRestartGoLive();
  // «وعايز بقى شاشة تانية تحت خطوط المحمول تكون للمستهلكات» — the consumables' types the owner
  // named, once; and «حبارات» ticked «يتطلب عداد الطباعة», once, after the types it ticks.
  startItConsumableTypesGoLive();
  startItConsumableCounterTypesGoLive();

  const workers = startWorkers();
  await schedulerService.startSchedules();
  // «البرمجيات والإصدارات» — a deploy whose manifest the last check did not see gets one check two
  // minutes out. Fire-and-forget; the worker only, since only the worker runs the check.
  startSoftwareStackCheckAfterDeploy();
  logger.info({ queues: workers.map((w) => w.name) }, 'worker running');

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'worker shutting down');
    Promise.allSettled(workers.map((worker) => worker.close()))
      .then(() => Promise.allSettled([disconnectMongo(), closeCache(), closeQueues()]))
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
    setTimeout(() => process.exit(1), 30_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'worker boot failed');
  process.exit(1);
});
