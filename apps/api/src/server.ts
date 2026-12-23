// ENTRYPOINT: api process.
import { initSentry } from './infrastructure/observability/sentry';
import { env } from './infrastructure/config/env';
import { logger } from './infrastructure/logging/logger';
import { disconnectMongo, limitQueryTime } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues } from './infrastructure/queue/jobs';
import { closeSocketServer } from './infrastructure/realtime/socket-server';
import { bootPlatform } from './platform/kernel/bootstrap';
import { assertSecretStoreUsable, platformCryptoStore } from './platform/secrets';
import { sealLegacyTotpSecrets } from './platform/users/totp-secret';
import { startAuditIndexBuild } from './platform/audit';
import { attachNotificationSocket } from './platform/notifications';
import { attachRealtimeSocket } from './platform/realtime';
import { moduleManifests } from './modules';
import { syncNavigationCatalog } from './seed-navigation';
import { syncApplicationSections } from './seed-application-sections';
import { syncHrOnlyAccounts } from './hr-only-access';
import { syncHiringTemplates } from './modules/hr/contracts/hiring-templates';
import { startAccidentsClearGoLive } from './modules/fleet/go-live/accidents-clear';
import { startViolationsRestoreGoLive } from './modules/fleet/go-live/violations-restore';
import { startOdometerFixGoLive } from './modules/fleet/go-live/odometer-fix';
import { startReadingsFixGoLive } from './modules/fleet/go-live/readings-fix';
import { startDealershipBackfillGoLive } from './modules/fleet/go-live/dealership-backfill';
import { startMaskOutcomesGoLive } from './modules/fleet/go-live/mask-outcomes';
import { startFuelCardPinSealing } from './modules/fleet/fuel-cards/fuel-card-pin';
import { startViolationNameDriverGrantsGoLive } from './modules/fleet/go-live/violation-name-driver-grants';
import { startDriverLicenceNarrowGrantsGoLive } from './modules/fleet/go-live/driver-licence-narrow-grants';
import { startItAssetRestartGoLive } from './modules/it/go-live/asset-restart';
import { startItConsumableTypesGoLive } from './modules/it/go-live/consumable-types';
import { startItConsumableCounterTypesGoLive } from './modules/it/go-live/consumable-counter-types';
import { startItScreenGrantsGoLive } from './modules/it/go-live/screen-grants';
import { startItMaskOutcomesGoLive } from './modules/it/go-live/mask-outcomes';
import { startHrWorkingHoursGrantsGoLive } from './modules/hr/go-live/working-hours-grants';
import { startHrApplicantReturnGrantsGoLive } from './modules/hr/go-live/applicant-return-grants';
import { startHrReportingLineGrantsGoLive } from './modules/hr/go-live/reporting-line-grants';
import { startHrStatusOfficerGrantsGoLive } from './modules/hr/go-live/status-officer-grants';
import { runHiringPaperFactsBeforeSync } from './modules/hr/go-live/hiring-paper-facts-to-db';
import { startGoldIntegrityReport } from './modules/gold/gold-integrity';
import { startGoldLegacyReport } from './modules/gold/gold-legacy-rows';
import { buildApp } from './app';

const main = async (): Promise<void> => {
  initSentry('api');
  // Production refuses to start without a usable secret store — sign-in depends on it, since the
  // TOTP secret is sealed (DB-4; owner, 15 December). BEFORE the boot, so a deploy that will not
  // go live writes nothing: the process exits, /health/ready never answers, and Railway keeps the
  // deployment before it serving. The store checked is the one `bootPlatform` registers.
  assertSecretStoreUsable({ nodeEnv: env.NODE_ENV, store: platformCryptoStore });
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
  // Every TOTP secret still held only in the clear, sealed beside its plaintext (DB-4, step 1 of
  // 2; counts only — see the file). AWAITED, and AFTER the HR-only confinement, so a secret that
  // step is about to clear is not sealed. EVERY BOOT, not once: a release rolled back to writes
  // plaintext-only rows again. The api ONLY: it is the one process that opens these secrets, so
  // the seal is checked on the key ring that will open it.
  await sealLegacyTotpSecrets();
  // The company's facts on the hiring papers (A29), copied once from the template rows this
  // database stores into «بيانات الشركة في أوراق التعيين» — AWAITED, right before the sync, because
  // the sync's rewrite of those rows erases the only copy (`go-live:hr-hiring-paper-facts-to-db:v1`,
  // counts only; see the file). What it could not copy, the sync holds: those papers keep printing
  // as they do. The api ONLY. The next release deletes this call.
  const facts = await runHiringPaperFactsBeforeSync();
  // The owner's thirteen hiring papers as templates («مستندات التعيين») — written once each, never
  // over an edit; a job's paper waiting for its job is matched again here. See the file.
  await syncHiringTemplates({ hold: facts.hold });

  // THE GO-LIVE STEPS THAT STILL START — each once per database, NOT AWAITED (/health/ready must
  // answer inside the api service's 300s healthcheck timeout, infra/railway/services.json), the
  // lease in its run collection electing one process.
  //
  // HERE AND NOT IN THE MODULE SEED, because the seed runs inside `bootPlatform` and ten
  // short-lived entrypoints call that: `seed.ts` and nine CLIs, each of which disconnects and
  // exits the moment its own work is done. A background step started under one of those is killed
  // part-written with its mark already claimed.
  //
  // NO STEP THAT READS A FILE STARTS ANY MORE. The go-live imports that read the owner's sheets
  // and scans from the build (Fleet's cars, drivers, books and fuel cards; IT's inventory, lines
  // and custody; Operations' bank branches) all ran in production, and their data left the
  // repository with PR-1 of the 2026-12 security remediation: no boot can import real data into
  // an empty database again. Their modules stay, dormant, until a later cleanup removes them. What
  // starts below reads only the database.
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
  // The stored go-live run reports, cleaned once: a full card number in an outcome becomes its
  // last four (`go-live:mask-outcomes:v1`, counts only; see the file). The api ONLY.
  startMaskOutcomesGoLive();
  // Every fuel-card PIN still held in the clear, sealed and the clear one removed (DB-6; counts
  // only — see the file). NOT a once-per-database step like its neighbours: EVERY BOOT, because a
  // release rolled back to stores typed PINs in the clear again. NOT AWAITED: until a card is
  // sealed its PIN is still read as it is. The api ONLY: it is the one process that opens PINs, so
  // the seal is checked on the key ring that will open it.
  startFuelCardPinSealing();
  // IT's stored go-live run reports, cleaned the same way: every phone, SIM serial and device serial
  // in an outcome becomes its last four (`go-live:it-mask-outcomes:v1`, counts only; see the file).
  // The api ONLY.
  startItMaskOutcomesGoLive();
  // «شيل كل الأصول معادا AST-00005 وخليه AST-00001» — confirmed by the owner on 4 October: the IT
  // asset register restarted, once, softly (see the file).
  startItAssetRestartGoLive();
  // «وعايز بقى شاشة تانية تحت خطوط المحمول تكون للمستهلكات» — the consumables' types the owner
  // named, once; and «حبارات» ticked «يتطلب عداد الطباعة», once, after the types it ticks.
  startItConsumableTypesGoLive();
  startItConsumableCounterTypesGoLive();
  // «فى الصلاحيات مش لاقى حاجة لـ /consumables ولا /mobile-lines !! فى الـ IT ظبط صلاحيات الشاشات
  // عشان أقدر أتحكم فيها» — the two screens now have keys of their own; every role and delegated
  // grant that ran them through the asset keys is given the matching new keys, once, so nobody
  // loses a screen the moment this deploy lands (see the file). The api ONLY, unlike the steps
  // above: the copy must land as close as it can to the new code serving the screens.
  startItScreenGrantsGoLive();

  // «ساعات العمل» replaces what HR set through the shift catalog until now, so every role and
  // delegated grant holding `attendance.manageShifts` is given `attendance.manageWorkingHours`,
  // once, and nobody loses the working day the moment this deploy lands (see the file). The api
  // ONLY, for the same reason as the step above: the copy must land as close as it can to the new
  // code serving the screen.
  startHrWorkingHoursGrantsGoLive();
  // «إرجاع إلى مرحلة سابقة» to every role that already edits a candidate (owner, 6 December).
  startHrApplicantReturnGrantsGoLive();
  // «مسؤولو المواقف» to every role that already approves old-day attendance decisions (owner,
  // 13 December, D-SO-6), once — the api only, like the two copies above (see the file).
  startHrStatusOfficerGrantsGoLive();
  // «يتبع» on the org chart to every role that names the status officers (P-ORG-4, E-9), once — the
  // api only, like the copies above (see the file).
  startHrReportingLineGrantsGoLive();
  // «حدد السائق» to the one branch role that reads the odometer (owner, 14 December, B6), once —
  // the api only, like the copies above. More than one such role: it holds and grants nothing;
  // counts only on its run row (`go-live:violation-name-driver-grants:v1`; see the file).
  startViolationNameDriverGrantsGoLive();
  // «رفع صورة رخصة السائق أو تغييرها» and «تعديل تاريخ انتهاء رخصة السائق» to the same one branch
  // role (owner, 22 December: «التحديث يديهم»), once — the api only. More than one such role: it
  // holds and grants nothing; counts only on its run row
  // (`go-live:driver-licence-narrow-grants:v1`; see the file).
  startDriverLicenceNarrowGrantsGoLive();

  // The gold vault's custody rules as the stored rows meet them — drawers in no vault, keys out on
  // no drawer, and any group that keeps `ux_vault_cell`, `ux_vault_number` or
  // `ux_drawer_active_key` from being built, each by id with what still points at it. READ ONLY:
  // it changes no document. Every boot, NOT AWAITED; a clean database logs one line (see the file).
  startGoldIntegrityReport();
  // The drawers and keys the old gold system left, against today's vaults, for the owner's choice
  // between linking and archiving them (2026-12-23). READ ONLY as well, NOT AWAITED; says nothing
  // where there are none.
  startGoldLegacyReport();

  // From here every mongoose read this process sends stops at MONGO_QUERY_TIME_LIMIT_MS (30 s by
  // default; see `limitQueryTime`). The awaited boot above ran without it. NOT EVERYTHING ABOVE HAS
  // FINISHED, though: the go-live steps and the fuel-card PIN sealing, started without being
  // awaited, may still be running, and their mongoose reads from this line on carry the ceiling too
  // (each step reads its collections once per database, under its lease; the sealing reads 200
  // cards at a time). The audit index build and the two gold reports, also still running, send
  // native-driver calls, which the ceiling never reaches (the reports' reads carry a limit of their
  // own).
  limitQueryTime();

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
