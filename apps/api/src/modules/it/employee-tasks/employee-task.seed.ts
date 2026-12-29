// What «مهمات الموظفين» needs at every boot (design §7.5, §15), in order:
//
//   1. its four notification templates, before any act sends one — a send whose template is
//      missing is logged and tells nobody;
//   2. the page's key given to the people who have a use for it (`employee-task-grants.ts`);
//   3. the same key taken out of Employee Self-Service, where every employee held it from 2026-12-07
//      until the owner took it out («عايز أشيل دا عرض مهمات الموظفين من الخدمة الذاتية للموظفين»,
//      2026-12-29).
//
// THE GRANTS FIRST, THE REMOVAL ONLY AFTER THEM: nobody who is working on a task is left without the
// page in between, and a boot that could not finish the grants leaves the role as it is for the next
// one. A grant that failed is tried once more before that is decided — two processes booting at once
// can each create the managed role, and the loser of that race finds it on its second look.
//
// ON EVERY START, not once: no administrator can edit a system role, so there is no decision a second
// pass could undo, and a release rolled back to would have put the key there again.
//
// Nothing here throws: what failed is a line in the log, and the boot goes on.
import { IT_EMPLOYEE_TASK_VIEW } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { notificationTemplateService } from '../../../platform/notifications';
import { rbacService } from '../../../platform/rbac';
import { syncEmployeeTaskGrants } from './employee-task-grants';
import { EMPLOYEE_TASK_TEMPLATES } from './employee-task-templates';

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
  const given = (await syncEmployeeTaskGrants()) || (await syncEmployeeTaskGrants());
  if (!given) {
    logger.warn(
      { module: 'it' },
      'employee tasks: the grants are not whole, so self-service keeps the key until the next start',
    );
    return;
  }
  try {
    const removed = await rbacService.removeSystemRoleGrants('employee-self-service', [
      IT_EMPLOYEE_TASK_VIEW,
    ]);
    if (removed > 0) {
      logger.info({ module: 'it', removed }, 'employee tasks: the key left employee-self-service');
    }
  } catch (err) {
    logger.warn({ module: 'it', err }, 'employee tasks: employee-self-service was not narrowed');
  }
};
