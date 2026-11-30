// Copy every weapon licence off the employee record into the security register (ADR-042) — the
// operator's entrypoint for the EXPAND step of SEC-3.
//
//   npm run backfill:weapon-licences                      # DRY RUN: reads, plans, writes nothing
//   npm run backfill:weapon-licences -- --write            # apply it
//   npm run backfill:weapon-licences -- --report out.json  # where the full plan is written
//
// ON THE DEPLOYED IMAGE the npm script does not exist (`tsx` is dev-only); the same flags go to the
// built file, from the service shell:
//
//   node apps/api/dist/weapon-licence-backfill.cli.js --write
//
// READ THE DRY RUN FIRST. It prints the number of holders it found, every row it would insert, every
// holder it would SKIP because the register already has that licence, and every row it cannot map.
//
// RUN IT TWICE, ON PURPOSE. It is idempotent: a holder who already has a licence of that ownership
// is skipped rather than duplicated, keyed on (employee, ownership) — so a second run after the
// release picks up anything written to HR's field in between, which is the remedy ADR-042 names for
// the drift window between SEC-3 and SEC-3b. A clerk's correction in the new register is never
// overwritten by the old HR value.
//
// IT COPIES, IT NEVER DELETES. HR's `officer.weaponLicense` is untouched by this command and by
// this whole slice; SEC-3b stops HR accepting it and SEC-3c removes it.
//
// «motorcycle» IS NOT COPIED. HR's field takes three values — `personal`, `company`, `motorcycle` —
// and the owner's «رخص السلاح» sheet has two halves, company and personal. Nothing says what the
// third means, so those rows are REPORTED and left in HR's field rather than filed as a weapon
// whose ownership somebody guessed (security-module-design §9 Q8). Re-run this after the answer.
import { writeFile } from 'node:fs/promises';
import { Types } from 'mongoose';
import { logger } from './infrastructure/logging/logger';
import { env } from './infrastructure/config/env';
import { disconnectMongo } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues } from './infrastructure/queue/jobs';
import { bootPlatform } from './platform/kernel/bootstrap';
import { moduleManifests } from './modules';
import { userRepository } from './platform/users/user.repository';
import { assertLoginProvisioningDisabled } from './workforce-boot-guard';
import { runWeaponLicenceBackfill } from './weapon-licence-backfill/apply';

const flag = (name: string): string | null => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return null;
  return process.argv[index + 1] ?? '';
};

/**
 * Who the copied rows are attributed to — `--actor`, else the seeded administrator.
 *
 * Every row records a person, so a reader asking "who put this licence in the register?" gets an
 * answer instead of a blank. The dry run does not need one.
 */
const resolveActor = async (): Promise<string | null> => {
  const explicit = flag('actor');
  if (explicit !== null && explicit !== '') {
    if (!Types.ObjectId.isValid(explicit)) {
      throw new Error(`--actor "${explicit}" is not a user id`);
    }
    return explicit;
  }
  const admin = await userRepository.findOne({ email: env.SEED_ADMIN_EMAIL });
  return admin === null ? null : String(admin._id);
};

const main = async (): Promise<void> => {
  // BEFORE THE BOOT, because the boot is what messages every employee with no login.
  assertLoginProvisioningDisabled('backfill:weapon-licences');

  const write = process.argv.includes('--write');
  await bootPlatform({ modules: moduleManifests });

  const actorId = await resolveActor();
  if (write && actorId === null) {
    throw new Error(
      'cannot attribute these rows to anybody: no --actor was given and no user matches ' +
        `SEED_ADMIN_EMAIL (${env.SEED_ADMIN_EMAIL}). Pass --actor <userId> and run again.`,
    );
  }

  const report = await runWeaponLicenceBackfill({ write, actorId });
  const reportPath = flag('report') ?? `weapon-licences-${write ? 'write' : 'dry-run'}.json`;
  await writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');

  logger.info(
    {
      holders: report.holders,
      toCreate: report.plan.create.length,
      alreadyHeld: report.plan.alreadyHeld.length,
      unmapped: report.plan.unmapped.length,
      droppedExpiries: report.droppedExpiries.length,
      written: report.written,
      reportPath,
    },
    'weapon licence backfill — what this would do',
  );

  // The plan itself in the log as well as the file: on a deployed service the log is what an
  // operator can read, and the file dies with the container.
  for (const row of report.plan.create) {
    logger.info(
      {
        employee: row.employeeCode,
        ownership: row.ownership,
        expires: row.expiresAt === null ? null : row.expiresAt.toISOString().slice(0, 10),
      },
      'weapon licence backfill: would file',
    );
  }
  for (const skipped of report.plan.alreadyHeld) {
    logger.info(skipped, 'weapon licence backfill: already in the register — skipped');
  }
  // Warnings, not info: these two are the rows a human has to decide about.
  for (const row of report.plan.unmapped) {
    logger.warn(
      row,
      'weapon licence backfill: HR type has no half in «رخص السلاح» — NOT copied, left in HR',
    );
  }
  for (const dropped of report.droppedExpiries) {
    logger.warn(
      dropped,
      'weapon licence backfill: a PERSONAL licence carries no expiry in the new shape — date not copied',
    );
  }

  if (!write) {
    logger.info('DRY RUN — nothing written. Re-run with --write to apply exactly this plan.');
  } else {
    logger.info(
      { written: report.written, skipped: report.plan.alreadyHeld.length },
      'weapon licence backfill: applied',
    );
  }

  await Promise.allSettled([disconnectMongo(), closeCache(), closeQueues()]);
  process.exit(0);
};

main().catch((error: unknown) => {
  logger.error({ err: error }, 'weapon licence backfill failed — nothing further was written');
  process.exit(1);
});
