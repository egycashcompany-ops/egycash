// What the Compliance and Risks module does at every boot, in order (design §10):
//
//   1. its indexes, FIRST — a folder's unique name index is the only race guard two racing
//      creates meet;
//   2. folders saved when they named logins moved to the employees those logins belong to, and old
//      file openings given their employee (`viewer-migration.ts`) — before anything reads a list;
//   3. folders saved before a folder could open on a table settled, the owner's «القوائم السلبية» on
//      its negative lists (`table-migration.ts`);
//   4. its two file categories, before any upload asks for them;
//   5. its ready-made roles, as managed roles;
//   6. the readers' grants, brought in line with the folders' lists (§4.2) — what a write that
//      could not change a grant left behind is put right here.
//
// It refuses nothing: a step that failed is a line in the log, and each is repeated where it is
// needed (the repositories' `ensureCollection`, the first upload's category, the next write's
// grant).
import { logger } from '../../infrastructure/logging/logger';
import { rbacService } from '../../platform/rbac';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../shared/base/index-sync';
import { complianceModels } from './compliance-indexes';
import { COMPLIANCE_ROLE_BUNDLES } from './compliance-roles';
import { reconcileReaderGrants } from './folders/reader-role';
import { settleFolderTables } from './folders/table-migration';
import { migrateViewersToEmployees } from './folders/viewer-migration';
import { ensureComplianceFileCategory } from './shared/file-categories';

export const seedCompliance = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', complianceModels);
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'compliance', ...line.fields }, line.msg);
  }

  const moved = await migrateViewersToEmployees();
  await settleFolderTables();

  for (const which of ['documents', 'covers'] as const) {
    try {
      await ensureComplianceFileCategory(which);
    } catch (err) {
      logger.warn({ module: 'compliance', err, which }, 'a file category was not ensured');
    }
  }

  for (const bundle of COMPLIANCE_ROLE_BUNDLES) {
    await rbacService.ensureManagedRole(bundle.key, bundle.name, [...bundle.permissionKeys]);
  }

  // Only once every folder names employees: the reconcile cannot see a folder still naming logins,
  // and would take the role from everyone only that folder shares with. The next boot reconciles.
  if (!moved) {
    logger.warn({ module: 'compliance' }, 'the readers’ grants were left as they are this boot');
    return;
  }
  try {
    await reconcileReaderGrants();
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the readers’ grants were not reconciled');
  }
};
