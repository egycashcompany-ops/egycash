// Who an employee task's acts tell (design §7.5): four notices, each sent AFTER the act's commit,
// best effort — a notice must never undo a change that was rightly recorded. Procurement's notices
// swallow a failure silently (`purchase-request-notices.ts`); these log it at `warn`, so a template
// gone missing or a delivery that failed is a line someone can find. A lost notice costs a reader
// the 30-second wait of the page's polling, not a lost decision — the events go through the outbox.
//
// A notice that names who acted (`by`) is sent once per reading language, each group with the name
// in its own language (see `employee-task-templates.ts` for why the template cannot carry both).
// Each carries the task's code and title and nothing personal beyond the actor's name.
//
// Nobody who can no longer open the task is told (§7.5, "Who is left out"): each recipient whose
// effective permissions hold neither the view key nor the assign key is dropped first.
import {
  IT_EMPLOYEE_TASK_ASSIGN,
  IT_EMPLOYEE_TASK_VIEW,
  ItEmployeeTaskTemplates,
  type LocalizedString,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { notificationsService } from '../../../platform/notifications';
import { rbacService } from '../../../platform/rbac';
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

/**
 * The recipients who may still open the task, in the order given, each with their reading
 * language: a notice carries its title and a comment's text, so an account that holds neither key —
 * one the HR-only confinement restricted after it was assigned (§9), say — is told nothing, and
 * neither is a deleted one. The accounts are read once, together; their permissions as the
 * assignee check reads them (`employee-task-people.ts`, step 5): at the login's permission version,
 * through RBAC's own cache. Called inside `bestEffort`, so a failed read is a `warn` line, never an
 * error for the act.
 */
const whoMayOpen = async (
  userIds: readonly string[],
): Promise<{ id: string; locale: Language }[]> => {
  const ids = [...new Set(userIds)];
  const readers = new Map(
    (await userService.readersAmong(ids)).map((reader) => [reader.id, reader]),
  );
  const may = await Promise.all(
    ids.map(async (id) => {
      const reader = readers.get(id);
      if (reader === undefined) return false;
      const { permissions } = await rbacService.getEffectivePermissions(
        id,
        reader.permissionVersion,
      );
      return (
        Object.hasOwn(permissions, IT_EMPLOYEE_TASK_VIEW) ||
        Object.hasOwn(permissions, IT_EMPLOYEE_TASK_ASSIGN)
      );
    }),
  );
  return ids.flatMap((id, index) => {
    const reader = readers.get(id);
    return may[index] === true && reader !== undefined ? [{ id, locale: reader.locale }] : [];
  });
};

/** Send `template` to `userIds`, once per reading language, `data` worded for that language. */
const sendInTheirLanguage = async (
  template: string,
  taskId: string,
  userIds: readonly string[],
  data: (language: Language) => Record<string, string>,
): Promise<void> => {
  const readers = await whoMayOpen(userIds);
  for (const language of ['ar', 'en'] as const) {
    const group = readers.filter((reader) => reader.locale === language).map(({ id }) => id);
    if (group.length === 0) continue;
    await notificationsService.notify({
      template,
      to: { userIds: group },
      data: data(language),
      entityRef: taskRef(taskId),
    });
  }
};

/** Who to tell: each person once, never the one who did it (§14 — a creator on their own task). */
const othersThan = (actorId: string, userIds: readonly string[]): string[] => [
  ...new Set(userIds.filter((id) => id !== actorId)),
];

/** A task given (§7.5): each assignee added, at create or at edit — not the one who gave it. */
export const notifyAssigned = async (
  task: ItEmployeeTaskDoc,
  addedUserIds: readonly string[],
  by: LocalizedString,
  actorId: string,
): Promise<void> => {
  const taskId = String(task._id);
  const told = othersThan(actorId, addedUserIds);
  await bestEffort(ItEmployeeTaskTemplates.Assigned, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Assigned, taskId, told, (language) => ({
      ...about(task),
      by: by[language],
    })),
  );
};

/**
 * Every assignee finished (§7.5): the creator alone — stand-ins see it on their board (§9) — unless
 * the creator is the one who just finished it (§14).
 */
export const notifyAwaitingConfirmation = async (
  task: ItEmployeeTaskDoc,
  actorId: string,
): Promise<void> => {
  if (task.createdBy === null) return;
  const taskId = String(task._id);
  const creatorId = String(task.createdBy);
  if (creatorId === actorId) return;
  await bestEffort(ItEmployeeTaskTemplates.AwaitingConfirmation, taskId, async () => {
    if ((await whoMayOpen([creatorId])).length === 0) return;
    await notificationsService.notify({
      template: ItEmployeeTaskTemplates.AwaitingConfirmation,
      to: { userIds: [creatorId] },
      data: about(task),
      entityRef: taskRef(taskId),
    });
  });
};

/** A task returned (§7.5): the assignees sent back, with the manager's note — not the manager. */
export const notifyReturned = async (
  task: ItEmployeeTaskDoc,
  returnedUserIds: readonly string[],
  note: string,
  by: LocalizedString,
  actorId: string,
): Promise<void> => {
  const taskId = String(task._id);
  const told = othersThan(actorId, returnedUserIds);
  await bestEffort(ItEmployeeTaskTemplates.Returned, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Returned, taskId, told, (language) => ({
      ...about(task),
      by: by[language],
      note,
    })),
  );
};

/**
 * A new comment (§7.5): the creator and every assignee, except the comment's author — each once, a
 * creator who is also an assignee too (§14).
 */
export const notifyCommented = async (
  task: ItEmployeeTaskDoc,
  authorId: string,
  body: string,
  by: LocalizedString,
): Promise<void> => {
  const taskId = String(task._id);
  const told = othersThan(authorId, [
    ...(task.createdBy === null ? [] : [String(task.createdBy)]),
    ...task.assignees.map((assignee) => String(assignee.userId)),
  ]);
  const excerpt = body.slice(0, COMMENT_EXCERPT_MAX);
  await bestEffort(ItEmployeeTaskTemplates.Commented, taskId, () =>
    sendInTheirLanguage(ItEmployeeTaskTemplates.Commented, taskId, told, (language) => ({
      code: task.code,
      by: by[language],
      excerpt,
    })),
  );
};
