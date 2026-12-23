// What the module does at every boot: its indexes (`autoIndex` is off in production), then its
// ready-made roles and its one notification. It refuses nothing — an index that could not be built is a line in the log.
import { ExecutiveTemplates } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { notificationTemplateService } from '../../platform/notifications';
import { rbacService } from '../../platform/rbac';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../shared/base/index-sync';
import { executiveModels } from './executive-indexes';
import { EXECUTIVE_ROLE_BUNDLES } from './executive-roles';

export const seedExecutive = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', executiveModels);
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'executive', ...line.fields }, line.msg);
  }
  for (const bundle of EXECUTIVE_ROLE_BUNDLES) {
    await rbacService.ensureManagedRole(bundle.key, bundle.name, [...bundle.permissionKeys]);
  }
  await notificationTemplateService.ensure({
    key: ExecutiveTemplates.DecisionNote,
    category: 'approval',
    priority: 'high',
    subject: { ar: 'ملاحظة على طلب بانتظار قرارك', en: 'A note on a request awaiting you' },
    body: { ar: 'كتب {{byName}}: {{note}}', en: '{{byName}} wrote: {{note}}' },
    channels: ['inApp'],
    variables: ['byName', 'note'],
    defaultExpiryHours: null,
  });
};
