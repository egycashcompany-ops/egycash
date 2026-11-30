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
import { moduleManifests } from './modules';
import { startVehicleGoLive } from './modules/fleet/go-live/vehicles';
import { startDriverPhotosGoLive } from './modules/fleet/go-live/driver-photos';
import { startOdometerGoLive } from './modules/fleet/go-live/odometer';
import { startMaintenanceGoLive } from './modules/fleet/go-live/maintenance';
import { startViolationsGoLive } from './modules/fleet/go-live/violations';
import { startAccidentsGoLive } from './modules/fleet/go-live/accidents';
import { startVehicleChangesGoLive } from './modules/fleet/go-live/vehicle-changes';
import { startDriverDetailsGoLive } from './modules/fleet/go-live/driver-details';
import { startOdometerSyncGoLive } from './modules/fleet/go-live/odometer-sync';
import { startMaintenanceSyncGoLive } from './modules/fleet/go-live/maintenance-sync';
import { startViolationsReloadGoLive } from './modules/fleet/go-live/violations-reload';
import { startAccidentsClearGoLive } from './modules/fleet/go-live/accidents-clear';
import { startAccidentsReloadGoLive } from './modules/fleet/go-live/accidents-reload';
import { startViolationsRestoreGoLive } from './modules/fleet/go-live/violations-restore';
import { startOdometerFixGoLive } from './modules/fleet/go-live/odometer-fix';
import { startDriversExtraGoLive } from './modules/fleet/go-live/drivers-extra';
import { startFuelCardsGoLive } from './modules/fleet/go-live/fuel-cards';
import { startFuelCardPhotosGoLive } from './modules/fleet/go-live/fuel-card-photos';
import { startReadingsFixGoLive } from './modules/fleet/go-live/readings-fix';
import { startDealershipBackfillGoLive } from './modules/fleet/go-live/dealership-backfill';
import { startItAssetRestartGoLive } from './modules/it/go-live/asset-restart';
import { startItInventoryGoLive } from './modules/it/go-live/inventory';
import { startItMobileLinesGoLive } from './modules/it/go-live/mobile-lines';
import { startItMobileLinesConfirmedGoLive } from './modules/it/go-live/mobile-lines-confirmed';
import { startItAioOctoberGoLive } from './modules/it/go-live/aio-october';
import { startItAssetSpecsGoLive } from './modules/it/go-live/asset-specs';
import { startItBranchCustodyGoLive } from './modules/it/go-live/branch-custody';
import { startItConsumableTypesGoLive } from './modules/it/go-live/consumable-types';
import { startItConsumableCounterTypesGoLive } from './modules/it/go-live/consumable-counter-types';
import { startItConsumablesOpeningGoLive } from './modules/it/go-live/consumables-opening';

const main = async (): Promise<void> => {
  initSentry('worker');
  await bootPlatform({ modules: moduleManifests });
  // The worker runs the hourly security-signal sweep these audit_logs indexes exist for, so it
  // builds them too: on a deployment whose api comes up second, or not at all, the sweep still
  // gets them. Idempotent, and safe beside the api's own call (platform/audit/audit-indexes.ts).
  startAuditIndexBuild();

  // The Fleet go-live import — see `server.ts` for why it is started by the long-running processes
  // and not by the module seed. Both start it and the lease elects one; the worker is here so the
  // cars still arrive on a deployment whose api happens to come up second, or not at all.
  startVehicleGoLive();
  startDriverPhotosGoLive();
  startOdometerGoLive();
  startMaintenanceGoLive();
  startViolationsGoLive();
  startAccidentsGoLive();
  // The owner's later books (29 Sept 2026): the cars' changes, the drivers' missing facts, the
  // newer odometer and workshop exports, the violations reloaded from 24 Sept, and the accidents
  // screen emptied. Each waits for the step it builds on; see each file.
  startVehicleChangesGoLive();
  startDriverDetailsGoLive();
  startOdometerSyncGoLive();
  startMaintenanceSyncGoLive();
  startViolationsReloadGoLive();
  startAccidentsClearGoLive();
  startAccidentsReloadGoLive();
  // «حل كل المشاكل دى كلها» — the ticks the reload took back, and cars 150 / 153's readings.
  startViolationsRestoreGoLive();
  startOdometerFixGoLive();
  // «ضيف عادى» — the drivers' facts and scans of employees outside a driving seat.
  startDriversExtraGoLive();
  // The owner's two fuel-card sheets, after the cars they go on.
  startFuelCardsGoLive();
  startFuelCardPhotosGoLive();
  // «الرقم اللى بعد التاريخ دا بتاع الصيانه الرقم التانى بتاعت القراءة اللى النهارده» — cars 219,
  // 295, 248 and 249 brought into line with the owner's readings of 11 October (see the file).
  startReadingsFixGoLive();
  // «دول مظهروش فى شاشه التوكيل» — the dealership rows the check-out never opened for the visits
  // out since 1 September, before the screen went live; after both workshop books (see the file).
  startDealershipBackfillGoLive();
  // «شيل كل الأصول معادا AST-00005 وخليه AST-00001» — confirmed by the owner on 4 October: the IT
  // asset register restarted, once, softly (see the file).
  startItAssetRestartGoLive();
  // The owner's IT inventory (Inventory_Sys_26.xlsx, reviewed on 7 October): every device
  // registered, the head office's handed over to the employees the review settled, the rest in
  // stock — once, after the restart (see the file).
  startItInventoryGoLive();
  // «الـ 3 فايلات دول عبارة عن خطوط موبايل عايز أعملهم صفحة لإدارتهم وتسليمهم» — the three
  // networks' files, reviewed with the owner: every line registered, handed to its employee or its
  // car, suspended or in stock — once (see the file).
  startItMobileLinesGoLive();
  // «عايزك تعتمدهم وتسجلهم على الأشخاص» — the lines in stock that the network registers to an
  // employee the review matched by name only, handed over to that employee, once, after the
  // import (it refuses until the import's run row exists; see the file).
  startItMobileLinesConfirmedGoLive();
  // «هبعتلك سيريلات أجهزة عايز أرفعها بنفس مواصفات Lenovo ThinkCentre neo 50a 24 … بس هيكون فى فرع
  // أكتوبر ومش متسلم لحد» — the 97 serials the review kept, each a new asset in the October branch's
  // stock; and «وتزودها على السيستم» — the processor, memory and storage of the IT team's sheet
  // added to the devices on the register that lack them. Once each, after the inventory (see each
  // file).
  startItAioOctoberGoLive();
  startItAssetSpecsGoLive();
  // «هبعتلك عهده الأفرع وعايزك تضيفهم مره واحده كل فرع فى فرعه فى الـ IT» — the four branches'
  // sheets, reviewed against the register: a new device registered in its branch's stock, a
  // registered one given only what it lacks («أكمّل الناقص بس») and, in stock elsewhere, moved
  // to the sheet's branch («انقلهم لفرع الملف»). Once, after the inventory, the October
  // all-in-ones and the specifications (see the file).
  startItBranchCustodyGoLive();
  // «وعايز بقى شاشة تانية تحت خطوط المحمول تكون للمستهلكات» — the consumables' types the owner
  // named, once; then his approved count («دخّل الأرصدة») entered in the head office's store, once,
  // after the types it is filed under — started second, so it waits for them (see each file).
  startItConsumableTypesGoLive();
  // «عند صرف الصنف : حبارة أو النوع : حبارات .. عايز يبقى فى Counter لعدد لورق المطبوع للطابعة»
  // — the live «حبارات» ticked «يتطلب عداد الطباعة», once, after the types it ticks (it waits for
  // them, as the opening stock does; see the file).
  startItConsumableCounterTypesGoLive();
  startItConsumablesOpeningGoLive();

  const workers = startWorkers();
  await schedulerService.startSchedules();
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
