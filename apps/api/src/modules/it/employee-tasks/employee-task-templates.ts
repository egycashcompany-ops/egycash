// The four notices of «مهمات الموظفين» (design §7.5), as ONE definition each — the seed ensures
// these objects, and the seed spec validates them against the very schema the template screen
// enforces (G-2), so a template shipped here is one an administrator can still edit.
//
// IT's first notifications: in-app, and phone push where the person allowed it — never email,
// which an employee login may not have. Each is `workflow`, `normal`, with no expiry.
//
// WHO ACTED IS ONE VARIABLE, `by`. A template renders one data map into both languages, and the
// platform requires every declared variable to appear in both (G-2, `contentAgreesWithVariables`):
// a `byAr` the English text never says would be refused as a dropped value, and the template could
// not be edited afterwards. So the notices are sent once per reading language
// (`employee-task-notices.ts`), each group with the name in its own language — the platform's own
// answer to the same question (`hr/announcements/send-localised.ts`).
import { ItEmployeeTaskTemplates, type CreateNotificationTemplate } from '@ecms/contracts';

/** A task given: to each assignee added, at create or at edit. */
export const ASSIGNED_TEMPLATE: CreateNotificationTemplate = {
  key: ItEmployeeTaskTemplates.Assigned,
  category: 'workflow',
  priority: 'normal',
  subject: { ar: 'مهمة جديدة: {{code}}', en: 'New task: {{code}}' },
  body: {
    ar: 'أسند إليك {{by}} المهمة «{{title}}».',
    en: '{{by}} assigned you «{{title}}».',
  },
  channels: ['inApp', 'push'],
  variables: ['code', 'title', 'by'],
  defaultExpiryHours: null,
};

/** Every assignee finished: to the creator, who confirms it or returns it. */
export const AWAITING_CONFIRMATION_TEMPLATE: CreateNotificationTemplate = {
  key: ItEmployeeTaskTemplates.AwaitingConfirmation,
  category: 'workflow',
  priority: 'normal',
  subject: { ar: 'بانتظار تأكيدك: {{code}}', en: 'Awaiting your confirmation: {{code}}' },
  body: {
    ar: 'أنهى جميع المكلَّفين المهمة «{{title}}».',
    en: 'Everyone finished «{{title}}».',
  },
  channels: ['inApp', 'push'],
  variables: ['code', 'title'],
  defaultExpiryHours: null,
};

/** A task returned: to the assignees sent back, with the manager's note. */
export const RETURNED_TEMPLATE: CreateNotificationTemplate = {
  key: ItEmployeeTaskTemplates.Returned,
  category: 'workflow',
  priority: 'normal',
  subject: { ar: 'أُعيدت إليك المهمة {{code}}', en: '{{code}} was returned to you' },
  body: {
    ar: 'أعاد {{by}} المهمة «{{title}}»: {{note}}',
    en: '{{by}} returned «{{title}}»: {{note}}',
  },
  channels: ['inApp', 'push'],
  variables: ['code', 'title', 'by', 'note'],
  defaultExpiryHours: null,
};

/** A new comment: to the creator and every assignee but its author — in-app only. */
export const COMMENTED_TEMPLATE: CreateNotificationTemplate = {
  key: ItEmployeeTaskTemplates.Commented,
  category: 'workflow',
  priority: 'normal',
  subject: { ar: 'تعليق جديد على {{code}}', en: 'New comment on {{code}}' },
  body: { ar: '{{by}}: {{excerpt}}', en: '{{by}}: {{excerpt}}' },
  channels: ['inApp'],
  variables: ['code', 'by', 'excerpt'],
  defaultExpiryHours: null,
};

/** Every template this feature sends, for the seed. */
export const EMPLOYEE_TASK_TEMPLATES: readonly CreateNotificationTemplate[] = [
  ASSIGNED_TEMPLATE,
  AWAITING_CONFIRMATION_TEMPLATE,
  RETURNED_TEMPLATE,
  COMMENTED_TEMPLATE,
];
