// The licence import — the operator-invoked entrypoint.
//
//   npm run import:licences -- --file ./licences.json             # dry run: reads, plans, reports
//   npm run import:licences -- --file ./licences.json --write     # the same run, actually writing
//
// AND, for the rows the name alone cannot settle, the operator's own answers:
//
//   npm run import:licences -- --file ./licences.json --decisions ./decisions.json
//
// `decisions.ts` says what one is: `[{ "at": <row>, "code": "<employee code>" }, …]`, where `at` is
// the row's position as the report prints it. A decision fills a gap the matcher left and NOTHING
// else — one aimed at a row that matched, or naming a code the directory does not hold, is reported
// and ignored. Both files stay off the machine's repository; see below.
//
// A CLI AND NOT A BOOT MIGRATION, for the reason `import-workforce.cli.ts` gives: `server.ts` and
// `worker.ts` both call `bootPlatform` with no leader election between them, so a migration would
// run twice against one database and race itself. This runs once, when a person decides it should.
//
// DRY RUN IS THE DEFAULT. `--write` is the only thing that makes it write, so the harmless
// invocation is also the shortest one to type — and the report it leaves behind is the thing to
// read before typing the other one.
//
// THE FILE IS NOT IN THE REPOSITORY and never should be: it holds the names, licence numbers and
// dates of real people. The operator points this at a file on the machine they run it from, and
// `.gitignore` is not what keeps it out — nothing ever writes it into the tree.
//
// WHAT THE FILE LOOKS LIKE — one JSON array of rows, each:
//
//   { "register": "weapon" | "practice",   // «رخص السلاح» or «مزاولة المهنة»
//     "name":     "…",                      // «الإسم», exactly as the sheet has it
//     "branch":   "…" | null,               // the branch the row belongs to
//     "job":      "…",                      // «الوظيفة» — read only for the kind, for three rows
//     "licenceNumber": "…",                 // «رقم الرخصة»
//     "issued":   "d/m/yyyy",               // «تاريخ الاصدار»
//     "expiry":   "d/m/yyyy" | "إعفاء ق . م",// «تاريخ الانتهاء»
//     "note":     "…" }                     // «ملاحظات»
//
// Every field is read as the sheet wrote it; the reading lives in `licence-import/`, with its specs.
import { readFile } from 'node:fs/promises';
import { logger } from './infrastructure/logging/logger';
import { disconnectMongo } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues } from './infrastructure/queue/jobs';
import { bootPlatform } from './platform/kernel/bootstrap';
import { moduleManifests } from './modules';
import { env } from './infrastructure/config/env';
import { userService } from './platform/users';
import { runLicenceImport, writeReport } from './licence-import/run';

const flag = (name: string): string | null => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return null;
  return process.argv[index + 1] ?? '';
};

const main = async (): Promise<void> => {
  const file = flag('file');
  if (file === null || file === '') {
    throw new Error(
      'usage: import:licences -- --file <path to the rows> [--decisions <path>] [--write] [--report <path>]',
    );
  }
  // Read it here so a bad path fails before the platform boots rather than after.
  await readFile(file);

  const write = process.argv.includes('--write');
  const decisions = flag('decisions');
  // Read it here too, so a bad path fails before the platform boots rather than after.
  if (decisions !== null && decisions !== '') await readFile(decisions);
  await bootPlatform({ modules: moduleManifests });

  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    throw new Error(`seed admin ${env.SEED_ADMIN_EMAIL} not found — run \`npm run seed\` first`);
  }

  const report = await runLicenceImport({
    file,
    write,
    actorId: String(admin._id),
    ...(decisions === null || decisions === '' ? {} : { decisionsFile: decisions }),
  });
  const reportPath = flag('report') ?? `licence-import-${write ? 'write' : 'dry-run'}.json`;
  await writeReport(report, reportPath);

  logger.info(
    { ...report.counts, reportPath },
    write ? 'licence import complete' : 'licence import dry run complete — nothing was written',
  );

  await Promise.allSettled([disconnectMongo(), closeCache(), closeQueues()]);
  process.exit(0);
};

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'licence import failed');
  process.exit(1);
});
