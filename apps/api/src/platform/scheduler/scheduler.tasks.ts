// Platform-owned scheduled tasks for phase 2.1, plus the audit feature's F3/F4 tasks
// (Sprint 3.2). Declarations are aggregated here — as with `platform.rbac.expiringAssignments`
// below — rather than each feature importing the scheduler back, which would create an
// audit ⇄ scheduler import cycle (scheduler already imports `auditService` from `../audit`).
import { SOFTWARE_STACK_TASK_KEY } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { relayOutbox } from '../kernel/event-bus';
import { rbacService } from '../rbac';
import { runActivityRetention, runSecuritySignalDetection } from '../audit';
import { rescanPendingFiles, RESCAN_AFTER_MINUTES } from '../files';
import { rotateSmsTokenKey } from '../messaging/sms-token-rotation';
import { runSoftwareStackTask } from '../software-stack';
import { userService } from '../users';
import { rotateTotpSecretKeys } from '../users/totp-secret';
import { schedulerService } from './scheduler.service';

export const registerPlatformScheduledTasks = (): void => {
  // Crash-recovery net for the reliable event tier (ADR-008).
  schedulerService.declareTask({
    key: 'platform.outboxSweep',
    description: 'Relay pending outbox events to the dispatch queue',
    cron: '* * * * *',
    ownerService: 'kernel',
    handler: async () => {
      await relayOutbox();
    },
  });

  // Expiring-soon report for time-bound role assignments (Review R14).
  schedulerService.declareTask({
    key: 'platform.rbac.expiringAssignments',
    description: 'Log role assignments expiring within 7 days',
    cron: '0 6 * * *',
    ownerService: 'rbac',
    handler: async () => {
      const expiring = await rbacService.listExpiringAssignments(7);
      if (expiring.length > 0) {
        logger.warn(
          { count: expiring.length, assignments: expiring },
          'role assignments expiring within 7 days',
        );
      }
    },
  });

  // F4 — retention governance (Sprint 3.2): purge expired ACTIVITY records only;
  // the audit stream has no delete path, here or anywhere (ADR-012).
  schedulerService.declareTask({
    key: 'platform.audit.retention',
    description: 'Purge activity records past the retention floor in idempotent batches',
    cron: '0 3 * * *',
    ownerService: 'audit',
    handler: async () => {
      await runActivityRetention();
    },
  });

  // Auth design §15.7 — expired setup links are revoked (stale secrets never linger)
  // and `invitationExpired` is audited once per invitation.
  schedulerService.declareTask({
    key: 'platform.auth.invitationExpirySweep',
    description: 'Revoke expired activation links and audit invitationExpired',
    cron: '0 * * * *',
    ownerService: 'users',
    handler: async () => {
      const swept = await userService.sweepExpiredInvitations();
      if (swept > 0) logger.info({ swept }, 'expired activation links revoked');
    },
  });

  // F5 — security-signal detection (Sprint 3.2): raises `alertRaised` audit records +
  // the reliable `platform.audit.alertRaised` event (Security Architecture §5).
  schedulerService.declareTask({
    key: 'platform.audit.securitySignals',
    description: 'Run security-signal detectors over the trailing window',
    cron: '0 * * * *',
    ownerService: 'audit',
    handler: async () => {
      await runSecuritySignalDetection();
    },
  });

  // A file whose virus scan never came back — clamd down when the job ran, the worker gone with
  // the job — sits at `pending`, withheld from every download, until something asks again. This
  // asks again. A no-op on a deployment with no scanner, where nothing is ever `pending`.
  schedulerService.declareTask({
    key: 'platform.files.rescanPending',
    description: `Re-queue the virus scan for files still pending after ${String(RESCAN_AFTER_MINUTES)} minutes`,
    cron: '*/15 * * * *',
    ownerService: 'files',
    handler: async () => {
      const requeued = await rescanPendingFiles();
      if (requeued > 0) logger.info({ requeued }, 'pending virus scans re-queued');
    },
  });

  // «الرسائل التلقائية» — the SMS token's share of the nightly re-wrap, the ATM mailbox secret's
  // shape: the documented key rotation drops the old key after the re-wrap, so a token left on it
  // would stop every SMS until somebody typed it again. The data key only; no plaintext exists.
  schedulerService.declareTask({
    key: 'platform.messaging.rotateSmsTokenKey',
    description:
      'Re-wrap the SMS token of the automatic messages still sealed under a retired key. Touches the data key only — no plaintext exists at any point.',
    // Nightly, after the automation (02:30) and ATM (02:45) sweeps.
    cron: '50 2 * * *',
    ownerService: 'messaging',
    handler: async () => {
      await rotateSmsTokenKey();
    },
  });

  // The TOTP secrets' share of the nightly re-wrap (DB-4): the documented key rotation drops the
  // old key after the re-wrap, and a secret left on it would fail every six-digit code of its
  // account once the plaintext copy is gone. The data key only; no plaintext exists. Deleted
  // accounts included, and one run reaches every stale account (see the file).
  schedulerService.declareTask({
    key: 'platform.users.rotateTotpSecretKeys',
    description:
      'Re-wrap the TOTP secrets still sealed under a retired key. Touches the data key only — no plaintext exists at any point.',
    // Nightly, after the automation (02:30), ATM (02:45) and SMS key (02:50) sweeps, before the
    // audit retention (03:00).
    cron: '55 2 * * *',
    ownerService: 'users',
    handler: async () => {
      await rotateTotpSecretKeys();
    },
  });

  // «البرمجيات والإصدارات» (/system/stack) — the installed software against the npm registry, npm's
  // advisories, PyPI and endoflife.date. The same task runs on «فحص الآن» and once after a deploy
  // that changed the manifest (software-stack.check.ts); those two jobs say so in their payload, and
  // while the task is paused they are skipped. A run-now here (`{}`) is the deliberate exception.
  schedulerService.declareTask({
    key: SOFTWARE_STACK_TASK_KEY,
    description:
      'Check installed software against the npm registry, npm advisories, PyPI and endoflife.date',
    // Nightly, quiet in Cairo: 03:20 in winter (UTC+2), 04:20 in summer (UTC+3). Cron is UTC
    // (RK-13); clear of 02:30 automation, 02:45 ATM, 02:50 SMS key, 02:55 TOTP key and 03:00
    // audit retention.
    cron: '20 1 * * *',
    ownerService: 'software-stack',
    // Tomorrow's run and «فحص الآن» are the retry; a retry would only meet the same outage.
    retry: false,
    handler: async (payload) => {
      await runSoftwareStackTask(payload);
    },
  });
};
