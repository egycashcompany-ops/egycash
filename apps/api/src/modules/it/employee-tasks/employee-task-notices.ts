// Who an employee task's acts tell (design §7.5): four notices, each sent AFTER the act's commit,
// best effort — a notice must never undo a change that was rightly recorded. Procurement's notices
// swallow a failure silently (`purchase-request-notices.ts`); these log it at `warn`, so a template
// gone missing or a delivery that failed is a line someone can find. A lost notice costs a reader
// the 30-second wait of the page's polling, not a lost decision — the events go through the outbox.
//
// A notice that names who acted (`by`) is sent once per reading language, each group with the name
// in its own language (see `employee-task-templates.ts` for why the template cannot carry both).
// Each carries the task's code and title and nothing personal beyond the actor's name.
import { ItEmployeeTaskTemplates, type LocalizedString } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { notificationsService } from '../../../platform/notifications';
import { userService } from '../../../platform/users';
import { type ItEmployeeTaskDoc } from './employee-task.model';

/** What a notice opens: the task. A LITERAL pair, as every reference to this entity is. */
const taskRef = (taskId: string) => ({
  moduleId: 'it',
  entityType: 'employeeTask',
  entityId: taskId,
});

type Language = 'ar' | 'en';

/** A comment's notice carries its first this-many characters (design §7.5). */
export const COMMENT_EXCERPT_MAX = 120;

/** The task facts every notice says: its code and title. */
const about = (task: Pick<ItEmployeeTaskDoc, 'code' | 'title'>) => ({
  code: task.code,
  title: task.title,
});

/** A failed notice is a line in the log — never an error for the act that sent it. */
const bestEffort = async (template: string, taskId: string, send: () => Promise<void>) => {
  try {
    await send();
  } catch (err) {
    logger.warn({ err, template, taskId }, 'employee tasks: a notice was not sent');
  }
};

/** Send `template` to `userIds`, once per reading language, `data` worded for that language. */
const sendInTheirLanguage = async (
  template: string,
  taskId: string,
  userIds: readonly string[],
  data: (language: Language) => Record<string, string>,
): Promise<void> => {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  const locales = await userService.localesAmong(ids);
  for (const language of ['ar', 'en'] as const) {
    const group = ids.filter((id) => (locales.get(id) ?? 'ar') === language);
    if (group.length === 0) continue;
    await notificationsService.notify({
      template,
      to: { userIds: group },
      data: data(language),
      entityRef: taskRef(taskId),
    });
  }
};

/** A task given (§7.5): each assignee added, at create or at edit. */
export const notifyAssigned = async (
  task: ItEmployeeTaskDoc,
  addedUserIds: readonly string[],
  by: LocalizedString,
): Promise<void> => {
  const taskId = String(task._id);
  await bestEffort(ItEmployeeTaskTemplates.Assigned, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Assigned, taskId, addedUserIds, (language) => ({
      ...about(task),
      by: by[language],
    })),
  );
};

/** Every assignee finished (§7.5): the creator alone — stand-ins see it on their board (§9). */
export const notifyAwaitingConfirmation = async (task: ItEmployeeTaskDoc): Promise<void> => {
  if (task.createdBy === null) return;
  const taskId = String(task._id);
  const creatorId = String(task.createdBy);
  await bestEffort(ItEmployeeTaskTemplates.AwaitingConfirmation, taskId, async () => {
    await notificationsService.notify({
      template: ItEmployeeTaskTemplates.AwaitingConfirmation,
      to: { userIds: [creatorId] },
      data: about(task),
      entityRef: taskRef(taskId),
    });
  });
};

/** A task returned (§7.5): the assignees sent back, with the manager's note. */
export const notifyReturned = async (
  task: ItEmployeeTaskDoc,
  returnedUserIds: readonly string[],
  note: string,
  by: LocalizedString,
): Promise<void> => {
  const taskId = String(task._id);
  await bestEffort(ItEmployeeTaskTemplates.Returned, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Returned, taskId, returnedUserIds, (language) => ({
      ...about(task),
      by: by[language],
      note,
    })),
  );
};

/** A new comment (§7.5): the creator and every assignee, except the comment's author. */
export const notifyCommented = async (
  task: ItEmployeeTaskDoc,
  authorId: string,
  body: string,
  by: LocalizedString,
): Promise<void> => {
  const taskId = String(task._id);
  const told = [
    ...(task.createdBy === null ? [] : [String(task.createdBy)]),
    ...task.assignees.map((assignee) => String(assignee.userId)),
  ].filter((id) => id !== authorId);
  const excerpt = body.slice(0, COMMENT_EXCERPT_MAX);
  await bestEffort(ItEmployeeTaskTemplates.Commented, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Commented, taskId, told, (language) => ({
      code: task.code,
      by: by[language],
      excerpt,
    })),
  );
};
