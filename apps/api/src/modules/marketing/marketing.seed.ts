// What the Marketing and Contracts module does at every boot, in order (design §12.1, §12.2): its
// indexes, FIRST, since a unique index is the only guard of one-name-one-row; the categories its papers
// are filed in; its counters, each raised to the highest number given; its notices; the two approval
// chains, written once and left to the administrator from then on; its ready-made roles.
//
// A step that failed is a line in the log, and what a write needs is repeated where it is needed: the
// repositories' `ensureCollection`, the first upload's category, the next create's counter.
import { MARKETING_APPROVAL_STEPS, MARKETING_APPROVAL_TYPES } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { approvalService } from '../../platform/approvals';
import { rbacService } from '../../platform/rbac';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../shared/base/index-sync';
import { ensureClientCodeCounter, marketingClientPapers } from './clients';
import { ensureContractCodeCounter } from './contracts/contract.service';
import { marketingModels } from './marketing-indexes';
import { MARKETING_ROLE_BUNDLES } from './marketing-roles';
import { ensureMarketingTemplates } from './marketing-templates';
import { ensureActivationCounter } from './shared/agreement-acts';
import { contractAgreement } from './shared/agreement-kinds';

const steps: readonly [what: string, run: () => Promise<unknown>][] = [
  ['the client papers category', () => marketingClientPapers.ensureCategory()],
  // One category for the papers of a contract and of an annex.
  ['the contract papers category', () => contractAgreement.papers.ensureCategory()],
  ['the client code counter', ensureClientCodeCounter],
  ['the contract code counter', ensureContractCodeCounter],
  ['the activation counter', ensureActivationCounter],
  ['the notices', ensureMarketingTemplates],
  ...Object.values(MARKETING_APPROVAL_TYPES).map((type): [string, () => Promise<unknown>] => [
    `the approval chain ${type}`,
    () => approvalService.ensureChain(type, MARKETING_APPROVAL_STEPS),
  ]),
];

export const seedMarketing = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', marketingModels);
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'marketing', ...line.fields }, line.msg);
  }
  for (const [what, run] of steps) {
    try {
      await run();
    } catch (err) {
      logger.warn({ module: 'marketing', err }, `${what} was not ensured`);
    }
  }
  for (const bundle of MARKETING_ROLE_BUNDLES) {
    await rbacService.ensureManagedRole(bundle.key, bundle.name, [...bundle.permissionKeys]);
  }
};
