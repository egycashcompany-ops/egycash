// What the Marketing and Contracts module does at every boot, in order (design §12.1): its indexes,
// FIRST, since a unique index is the only guard of one-name-one-row; the category its clients' papers
// are filed in; the client code's counter, raised to the highest code given; its ready-made roles.
//
// A step that failed is a line in the log, and each is repeated where it is needed: the
// repositories' `ensureCollection`, the first upload's category, the next create's counter.
import { logger } from '../../infrastructure/logging/logger';
import { rbacService } from '../../platform/rbac';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../shared/base/index-sync';
import { ensureClientCodeCounter, marketingClientPapers } from './clients';
import { marketingModels } from './marketing-indexes';
import { MARKETING_ROLE_BUNDLES } from './marketing-roles';

export const seedMarketing = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', marketingModels);
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'marketing', ...line.fields }, line.msg);
  }
  try {
    await marketingClientPapers.ensureCategory();
  } catch (err) {
    logger.warn({ module: 'marketing', err }, 'the client papers category was not ensured');
  }
  try {
    await ensureClientCodeCounter();
  } catch (err) {
    logger.warn({ module: 'marketing', err }, 'the client code counter was not ensured');
  }
  for (const bundle of MARKETING_ROLE_BUNDLES) {
    await rbacService.ensureManagedRole(bundle.key, bundle.name, [...bundle.permissionKeys]);
  }
};
