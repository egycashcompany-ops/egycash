// ENTRYPOINT: api process.
import { initSentry } from './infrastructure/observability/sentry';
import { env } from './infrastructure/config/env';
import { logger } from './infrastructure/logging/logger';
import { disconnectMongo } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues } from './infrastructure/queue/jobs';
import { closeSocketServer } from './infrastructure/realtime/socket-server';
import { bootPlatform } from './platform/kernel/bootstrap';
import { startAuditIndexBuild } from './platform/audit';
import { attachNotificationSocket } from './platform/notifications';
import { attachRealtimeSocket } from './platform/realtime';
import { moduleManifests } from './modules';
import { syncNavigationCatalog } from './seed-navigation';
import { syncApplicationSections } from './seed-application-sections';
import { syncHrOnlyAccounts } from './hr-only-access';
import { syncHiringTemplates } from './modules/hr/contracts/hiring-templates';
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
import { startFuelCardThumbsToFilesGoLive } from './modules/fleet/go-live/fuel-card-thumbs-to-files';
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
import { startItScreenGrantsGoLive } from './modules/it/go-live/screen-grants';
import { startOperationsBankBranchesGoLive } from './modules/operations/go-live/bank-branches';
import { startHrWorkingHoursGrantsGoLive } from './modules/hr/go-live/working-hours-grants';
import { buildApp } from './app';

const main = async (): Promise<void> => {
  initSentry('api');
  await bootPlatform({ modules: moduleManifests });
  // The two audit_logs indexes the security-signal sweep and the audit list need, which nothing
  // else builds in production. NOT AWAITED — a build over a large collection must not stand
  // between the boot and /health/ready; see platform/audit/audit-indexes.ts.
  startAuditIndexBuild();
  // Upgrades add navigation catalog entries — existing installs pick them up here (BF-1).
  await syncNavigationCatalog();
  // The same default sections on an EXISTING install — additive and idempotent: it creates a
  // section only when one by that name is absent, and assigns only still-unsectioned rows, so an
  // administrator's own organization is never re-imposed on.
  await syncApplicationSections();
  // Re-assert the HR-only confinement AFTER boot's own role grants (the Leave module re-grants
  // `employee-self-service` on every start), so it cannot drift back open between seeds.
  await syncHrOnlyAccounts();
  // The owner's thirteen hiring papers as templates («مستندات التعيين») — written once each, never
  // over an edit; a job's paper waiting for its job is matched again here. See the file.
  await syncHiringTemplates();

  // The Fleet go-live import — 209 cars and their licence scans, once per database.
  //
  // HERE AND NOT IN THE MODULE SEED, because the seed runs inside `bootPlatform` and ten
  // short-lived entrypoints call that: `seed.ts` and nine CLIs, each of which disconnects and
  // exits the moment its own work is done. A background import started under one of those is
  // killed part-written with its mark already claimed.
  //
  // DELIBERATELY NOT AWAITED, and placed immediately before `listen()` to make that visible:
  // /health/ready must answer inside railway.json's 300s or the deploy is failed and retried, and
  // 23MB of scans through the Files pipeline has no business sitting in front of it. The worker
  // starts it too; the lease in `go-live-run.model.ts` decides which of them actually runs.
  startVehicleGoLive();
  // The drivers' licence scans, on the same terms — one per driver, named by employee code.
  startDriverPhotosGoLive();
  // The odometer book — twenty thousand legacy readings, once the cars are in.
  startOdometerGoLive();
  // The workshop book — 1,800 visits, once the cars and the readings are in.
  startMaintenanceGoLive();
  // The violations and accidents books — on the same terms, once the cars are in.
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
  // The go-live photos' thumbnails, from the committed folder into Files, before the folder goes.
  // HERE ONLY, not in the worker: the app serves them, and a store local to a container is not
  // shared between the two services (ADR-020) — see the step's header.
  startFuelCardThumbsToFilesGoLive();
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
  // «فى الصلاحيات مش لاقى حاجة لـ /consumables ولا /mobile-lines !! فى الـ IT ظبط صلاحيات الشاشات
  // عشان أقدر أتحكم فيها» — the two screens now have keys of their own; every role and delegated
  // grant that ran them through the asset keys is given the matching new keys, once, so nobody
  // loses a screen the moment this deploy lands (see the file). The api ONLY, unlike the steps
  // above: the copy must land as close as it can to the new code serving the screens.
  startItScreenGrantsGoLive();
  // «انا عاوز الداتا اللى باعتهالك دى تتضاف … نفذها» — the owner's four banks' branch lists (بنك مصر،
  // CIB، البنك الأهلي، بنك القاهرة) into «البيانات المرجعية» by the import's own rules, each bank
  // once, the bank created where «البنوك» lacks it (see the file). The api ONLY: one process is
  // enough for reference data, and the run rows settle a second one anyway.
  startOperationsBankBranchesGoLive();

  // «ساعات العمل» replaces what HR set through the shift catalog until now, so every role and
  // delegated grant holding `attendance.manageShifts` is given `attendance.manageWorkingHours`,
  // once, and nobody loses the working day the moment this deploy lands (see the file). The api
  // ONLY, for the same reason as the step above: the copy must land as close as it can to the new
  // code serving the screen.
  startHrWorkingHoursGrantsGoLive();

  const app = buildApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'api listening');
  });
  attachNotificationSocket(server); // Socket.IO runs in the api process only (§2/§6)
  // AFTER attachNotificationSocket: its auth middleware supplies the AuthContext this reads.
  attachRealtimeSocket(server);

  // Graceful shutdown: stop accepting → drain → close pools (Deployment Strategy §1).
  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      Promise.allSettled([disconnectMongo(), closeCache(), closeQueues(), closeSocketServer()])
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
    setTimeout(() => process.exit(1), 15_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'api boot failed');
  process.exit(1);
});
