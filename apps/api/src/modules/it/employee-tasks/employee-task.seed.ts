// What «مهمات الموظفين» needs at every boot (design §5.1, §7.5), in order:
//
//   1. its four notification templates, before any act sends one — a send whose template is
//      missing is logged and tells nobody;
//   2. Employee Self-Service widened with `itEmployeeTask.view`, so every employee login opens the
//      tasks they created or are assigned (owner's answer 4, «كل موظف عنده حساب»).
//
// The widening is `addSystemRoleGrants`, as HR's loans do (`hr/employee-loans/ess-grants.ts`): the
// role exists on every installed system — HR's seed creates it, and HR boots before IT — and
// `ensureSystemRole` would leave an existing role untouched. It adds what is missing and never
// reverts an administrator's edit; it runs again on every start, so taking the page away from
// employees is a code change, not a role edit (design §5.1, "The cost"). HR keeps its own list of
// self-service keys (`hr/ess-grants.spec.ts`); this one stays out of it.
//
// Nothing here throws: a template or a widening that failed is a line in the log, and the boot
// goes on.
import { IT_EMPLOYEE_TASK_VIEW } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { notificationTemplateService } from '../../../platform/notifications';
import { rbacService } from '../../../platform/rbac';
import { EMPLOYEE_TASK_TEMPLATES } from './employee-task-templates';

/** The IT key Employee Self-Service carries: open one's own tasks, report one's step, comment. */
export const ESS_EMPLOYEE_TASK_GRANTS = [IT_EMPLOYEE_TASK_VIEW];

export const seedItEmployeeTasks = async (): Promise<void> => {
  for (const template of EMPLOYEE_TASK_TEMPLATES) {
    try {
      await notificationTemplateService.ensure(template);
    } catch (err) {
      logger.warn(
        { module: 'it', err, template: template.key },
        'employee tasks: a notification template was not ensured',
      );
    }
  }
  try {
    const added = await rbacService.addSystemRoleGrants('employee-self-service', [
      ...ESS_EMPLOYEE_TASK_GRANTS,
    ]);
    if (added > 0) {
      logger.info({ module: 'it', added }, 'employee tasks: employee-self-service widened');
    }
  } catch (err) {
    logger.warn({ module: 'it', err }, 'employee tasks: employee-self-service was not widened');
  }
};
