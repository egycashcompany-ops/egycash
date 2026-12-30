// Boot sequence (Software Architecture §4):
//   infrastructure → Tier 0 (settings, audit) → Tier 1 (users/org/rbac/auth) →
//   module manifests (validate → register) → routes mount → traffic.
// A module that fails validation FAILS THE BOOT loudly.
import { z } from 'zod';
import { platformPages, platformPermissions, type PermissionDef } from '@ecms/contracts';
import { connectMongo } from '../../infrastructure/database/mongo';
import { logger } from '../../infrastructure/logging/logger';
import { registerAuthEventHandlers, registerAuthSettings } from '../auth';
import { registerAuditJobHandlers, registerAuditSettings } from '../audit';
import { registerFileJobHandlers, registerVirusScanner } from '../files';
import {
  ensureBuiltinNotificationTemplates,
  initPushChannel,
  registerBuiltinChannelAdapters,
  registerNotificationEventHandlers,
  registerNotificationJobHandlers,
  registerNotificationSettings,
} from '../notifications';
import { declareFeatureFlagSettings } from '../settings';
import { rbacService } from '../rbac';
import { markHeadOffice, organizationService } from '../organization';
import { registerPlatformScheduledTasks, schedulerService } from '../scheduler';
import { setSecretStore, platformCryptoStore } from '../secrets';
import { registerOutboxJobHandlers } from './event-bus';
import { getRegisteredModules, registerModule, type ModuleManifest } from './module-registry';

let booted = false;

export interface BootOptions {
  mongoUri?: string;
  modules?: ModuleManifest[];
}

export const bootPlatform = async (options: BootOptions = {}): Promise<void> => {
  if (booted) return;
  booted = true;

  await connectMongo(options.mongoUri);

  // Tier 0 — foundations: setting declarations, job handlers.
  // The default secret store (platform crypto). Set before any module that stores a secret loads,
  // and swappable here for a KMS/vault store without touching a single credential caller.
  setSecretStore(platformCryptoStore);
  registerAuthSettings();
  registerAuditSettings();
  registerNotificationSettings();
  declareFeatureFlagSettings(z.boolean());
  registerAuditJobHandlers();
  registerOutboxJobHandlers();
  // The scanner registers BEFORE the pipeline and in BOTH processes: the worker runs it, and the
  // api has to know it exists to mark an upload `pending` rather than `unscanned`. Configured by
  // `CLAMAV_HOST`; without it the extension point stays empty and nothing about uploads changes.
  registerVirusScanner();
  registerFileJobHandlers(); // files extension-point pipeline (worker executes)
  registerNotificationJobHandlers();
  registerBuiltinChannelAdapters();
  // Validates the VAPID pair and hands `web-push` its credentials. A deployment with no pair is a
  // supported state and returns quietly; a HALF pair fails the boot, where it is one line to fix,
  // rather than every push delivery hours later.
  initPushChannel();

  // Layer 2 — validate + register module manifests (permissions flow into the registry).
  for (const manifest of options.modules ?? []) {
    registerModule(manifest);
    for (const subscription of manifest.eventSubscriptions) {
      // Subscriptions are declared in manifests — visible, reviewable wiring (ADR-008).
      const { subscribe } = await import('./event-bus');
      subscribe(
        subscription.event,
        `${manifest.id}:${subscription.handlerId}`,
        subscription.handler,
      );
    }
    for (const jobHandler of manifest.jobHandlers ?? []) {
      // Worker-side handlers, declared in the manifest and registered the same way subscriptions
      // are. The worker process runs them; the API process registers them so `enqueue` finds them
      // inline in tests.
      const { registerJobHandler } = await import('../../infrastructure/queue/jobs');
      registerJobHandler(jobHandler.queue, jobHandler.jobName, jobHandler.handler);
    }
    if (manifest.fileEntityAuthorizers !== undefined) {
      // ADR-023 — the module answers "may this caller see the thing this file belongs to?".
      // Registered with the id from the MANIFEST, so a module cannot claim another's namespace.
      const { registerFileEntityAuthorizers } = await import('../files/file-authorizers');
      registerFileEntityAuthorizers(manifest.id, manifest.fileEntityAuthorizers);
    }
  }

  // Tier 1 — identity & authorization.
  const modulePermissions: PermissionDef[] = getRegisteredModules().flatMap((m) => m.permissions);
  const allPermissions = [...platformPermissions, ...modulePermissions];
  await rbacService.syncPermissionRegistry(allPermissions);
  // P7-A: the page registry is assembled from whichever modules THIS deployment enabled, so it is
  // validated here rather than only in CI — and a broken one stops the boot (D6) instead of
  // rendering a role matrix with a branch that describes a surface nobody declared.
  rbacService.syncPageRegistry(
    [...platformPages, ...getRegisteredModules().flatMap((m) => m.pages ?? [])],
    allPermissions,
  );
  registerAuthEventHandlers();
  registerNotificationEventHandlers();

  // Organization singleton must exist before anything scopes to it (ADR-015).
  await organizationService.ensure({ name: { ar: 'إيجي كاش', en: 'EGYCASH' } });

  // Built-in templates for the two wired-up event subscriptions above (Sprint 3.3 §4).
  await ensureBuiltinNotificationTemplates();

  // Scheduler registry (Review R3) — platform tasks, then any a module manifest declares.
  registerPlatformScheduledTasks();
  for (const manifest of getRegisteredModules()) {
    for (const task of manifest.scheduledTasks ?? []) schedulerService.declareTask(task);
  }
  await schedulerService.syncRegistry();

  // Platform data migrations (auth design §7) — idempotent, before module seeds.
  const { migrateUserAuthIndexes, migrateUserEmployeeLinkIndex } = await import(
    '../users/user.migration'
  );
  await migrateUserAuthIndexes();
  // A deleted login used to keep its employee's slot in `ux_employeeId` forever, so the employee
  // could never be given another one — the insert died on a duplicate key after the screen had
  // already offered the button. Narrowing only; a no-op once rebuilt.
  await migrateUserEmployeeLinkIndex();
  // P-ORG-2 — `autoIndex` is off in production, and `ux_branch_catalog` is the constraint the
  // org-unit catalog rests on. Partial on a linked `catalogId`, so this is a no-op on a database
  // that has not run `migrate:org-catalog` yet.
  const { migrateOrgCatalogIndexes } = await import('../organization/org-catalog-indexes');
  await migrateOrgCatalogIndexes();
  // P-ORG-3 — the job places and the one-time fill's marks. Built before the module seeds, because
  // HR's seed runs the fill and the fill's race guard IS `ux_departmentCatalogId`.
  const { migrateJobPlaceIndexes } = await import('../organization/job-places/job-place-indexes');
  await migrateJobPlaceIndexes();
  // Which branch is the head office: HR's seed divides the chart by it (org-chart design §12).
  // A static import, through the barrel: imported here with `await import`, its model became a chunk
  // of its own in the bundle, the models loaded before `shared/org-unit`, and no entrypoint started.
  await markHeadOffice();
  // ADR-032 Gap 1 — a delegated grant became per UNIT (department in branch, or whole branch), so
  // `ux_userId_branchId` (one row per branch) would refuse the second unit in a branch. Dropped
  // when present; the schema's replacement builds beside it. Idempotent, warns rather than throws.
  const { migrateDelegationIndexes } = await import('../rbac/delegation-indexes');
  await migrateDelegationIndexes();

  // Module reference-data seeds run last — after permissions, the org singleton, and the
  // scheduler exist, since a module's seed may depend on any of them (Module Structure §2.1).
  for (const manifest of getRegisteredModules()) {
    if (manifest.seed !== undefined) await manifest.seed();
  }

  logger.info({ modules: getRegisteredModules().map((m) => m.id) }, 'platform booted');
};

/** Test-only: allow a fresh boot in a new database. */
export const resetBootState = (): void => {
  booted = false;
};
