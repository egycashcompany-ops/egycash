// «مهمات الموظفين» (FR-23; docs/12-planning/it-employee-tasks-design.md §5, §7) — the board, a task,
// its thread, and every act on it.
//
// EVERY WRITE TO THE TASK DOCUMENT runs in one `unitOfWork`: load the task, check the rule, write
// it with its version, append the thread row, audit — as tickets do — and, when the status moved,
// the event through the outbox in the same transaction (`reliable`), so an automation never misses
// one. Three exceptions leave the version alone (§5.4): a comment (a conditional update that refuses
// a closed task), an image linked and an image removed (`employee-task-images.ts`).
//
// AN EDIT carries the version the form was opened on: someone else's change since is a 409. STEP
// REPORTS AND MANAGER ACTIONS carry none — they act on the task as it is now, so a stale write is
// read again and tried again, up to three times (the fuel-card number repair's retry). Two
// assignees reporting at the same moment both succeed.
//
// A TASK THE CALLER MAY NOT OPEN IS A 404, never a 403, so its existence is not disclosed. Each
// route then checks the caller's role on the task — assignee, manager, participant — and answers
// 403 with this feature's code when it is missing.
//
// NOTICES are sent after the commit, best effort (`employee-task-notices.ts`).
import { Types, type ClientSession } from 'mongoose';
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_DONE_DAYS,
  ItEmployeeTaskEvents,
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
  type CancelItEmployeeTask,
  type ConfirmItEmployeeTask,
  type CreateItEmployeeTask,
  type CreateItEmployeeTaskComment,
  type ItEmployeeTaskBoardDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskPeoplePageDto,
  type ItEmployeeTaskStatus,
  type ListItEmployeeTaskPeopleQuery,
  type ListItEmployeeTaskThreadQuery,
  type ListItEmployeeTasksQuery,
  type Paginated,
  type ReportItEmployeeTaskStep,
  type ReturnItEmployeeTask,
  type UpdateItEmployeeTask,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { readEmployeePhoto, type DirectoryEmployeePhoto } from '../../../platform/directory';
import { emit } from '../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  StaleDocumentError,
} from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { diffChanges } from '../../../shared/utils/diff';
import { nextSequenceValue } from '../shared/sequence';
import { itSoftwareProductRepository } from '../software';
import { creatorScopeOf, isAssigneeOf, managedFacts, managesTask } from './employee-task-coverage';
import {
  notifyAssigned,
  notifyAwaitingConfirmation,
  notifyCommented,
  notifyReturned,
} from './employee-task-notices';
import {
  actorNamesOf,
  chooseItEmployeeTaskAssignees,
  employeeIdOfLogin,
  loginActivity,
  pickItEmployeeTaskPeople,
  pickerOffers,
} from './employee-task-people';
import {
  applyCancel,
  applyConfirm,
  applyReturn,
  applyStep,
  assertOpen,
  derivedStatus,
  forbidden,
  planAssignees,
} from './employee-task-rules';
import { toItEmployeeTaskCardDto, toItEmployeeTaskDto } from './employee-task.mappers';
import {
  type ItEmployeeTaskAssigneeSub,
  type ItEmployeeTaskDoc,
  type ItEmployeeTaskEventDoc,
  type ItEmployeeTaskProgramSub,
} from './employee-task.model';
import {
  itEmployeeTaskEventRepository,
  itEmployeeTaskRepository,
} from './employee-task.repository';

/** The audited entity — a LITERAL pair, so the realtime registry's scan can classify it. */
const taskEntityRef = (id: string) => ({
  moduleId: 'it',
  entityType: 'employeeTask',
  entityId: id,
});

export const EMPLOYEE_TASK_SEQUENCE_KEY = 'employeeTask:global';

/** `TSK-00001` — the code people refer to a task by; wider codes simply grow. */
export const formatEmployeeTaskCode = (seq: number): string =>
  `TSK-${String(seq).padStart(5, '0')}`;

/** A step report or a manager action, tried again on a stale write — three attempts in all. */
const STALE_ATTEMPTS = 3;

const withStaleRetry = async <T>(attempt: () => Promise<T>): Promise<T> => {
  for (let tried = 1; ; tried += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (error instanceof StaleDocumentError && tried < STALE_ATTEMPTS) continue;
      throw error;
    }
  }
};

const notFound = (): NotFoundError => new NotFoundError('employee task not found');

/** What the audit trail records of a task: what a manager set, and where it stands. */
const snapshot = (task: ItEmployeeTaskDoc) => ({
  title: task.title,
  description: task.description,
  dueDate: task.dueDate,
  programId: task.program === null ? null : String(task.program.id),
  assigneeUserIds: task.assignees.map((assignee) => String(assignee.userId)),
  status: task.status,
});

/** Trimmed; an empty description is none. */
const descriptionOf = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** «مكتملة» holds the tasks confirmed since this instant: the last 30 Cairo days, today included. */
const doneSince = (now: Date): Date =>
  cairoDayStart(addDaysYmd(cairoYmd(now), -(IT_EMPLOYEE_TASK_DONE_DAYS - 1)));

/** A create's answer: the task, and whether this send created it (201) or found it (200). */
export interface ItEmployeeTaskCreation {
  task: ItEmployeeTaskDto;
  created: boolean;
}

/** A comment's answer, the same way. */
export interface ItEmployeeTaskCommentPosted {
  entry: ItEmployeeTaskEventDoc;
  created: boolean;
}

class ItEmployeeTaskService {
  // ── Reads ──────────────────────────────────────────────────────────────────────────────────

  /** The board (§7.1): cards, per-column counts, and whether the cards were cut at 500. */
  async board(ctx: AuthContext, query: ListItEmployeeTasksQuery): Promise<ItEmployeeTaskBoardDto> {
    const now = new Date();
    const { cards, counts } = await itEmployeeTaskRepository.board(ctx, query, doneSince(now));
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    return {
      cards: cards.map((task) => toItEmployeeTaskCardDto(ctx, task, now)),
      counts,
      truncated: total > cards.length,
    };
  }

  /** One task the caller may open, with their abilities and each assignee's `loginActive`. */
  async get(ctx: AuthContext, id: string): Promise<ItEmployeeTaskDto> {
    return this.dto(ctx, await this.readable(ctx, id));
  }

  /** The thread, oldest first. */
  async thread(
    ctx: AuthContext,
    id: string,
    query: ListItEmployeeTaskThreadQuery,
  ): Promise<Paginated<ItEmployeeTaskEventDoc>> {
    await this.readable(ctx, id);
    return itEmployeeTaskEventRepository.listForTask(id, query);
  }

  /** The picker (`GET /people`): IT staff only (§13.1). */
  async people(
    ctx: AuthContext,
    query: ListItEmployeeTaskPeopleQuery,
  ): Promise<ItEmployeeTaskPeoplePageDto> {
    return pickItEmployeeTaskPeople(ctx, query);
  }

  /**
   * A person's photo (§13.2), when the caller may see that person on this page: the person created,
   * is assigned to, or commented on at least one task the caller can read (§5.1), or the caller's
   * assign key would offer them in the picker (§13.1). Anything else is a 404, never a 403, so the
   * route discloses nothing. A person the caller may see who has no photo is null — the route's
   * 204, which tells the caller nothing they cannot already see on the page.
   */
  async photo(ctx: AuthContext, userId: string): Promise<DirectoryEmployeePhoto | null> {
    const visible =
      (await itEmployeeTaskRepository.hasReadableTaskWith(ctx, userId)) ||
      (await pickerOffers(ctx, userId));
    if (!visible) throw new NotFoundError('no photo of this person here');
    const employeeId = await employeeIdOfLogin(userId);
    return employeeId === null ? null : readEmployeePhoto(employeeId);
  }

  private async readable(
    ctx: AuthContext,
    id: string,
    session?: ClientSession,
  ): Promise<ItEmployeeTaskDoc> {
    const task = await itEmployeeTaskRepository.findReadable(id, ctx, session);
    if (task === null) throw notFound();
    return task;
  }

  async dto(ctx: AuthContext, task: ItEmployeeTaskDoc): Promise<ItEmployeeTaskDto> {
    const active = await loginActivity(
      ctx,
      task.assignees.map((assignee) => String(assignee.userId)),
    );
    return toItEmployeeTaskDto(ctx, task, active);
  }

  // ── Create and edit ────────────────────────────────────────────────────────────────────────

  /** The software product a task names: active, and snapshotted (422 PROGRAM_UNKNOWN otherwise). */
  private async programOf(programId: string | null): Promise<ItEmployeeTaskProgramSub | null> {
    if (programId === null) return null;
    const product = await itSoftwareProductRepository.findById(programId);
    if (product === null || !product.active) {
      throw new BusinessRuleError(
        'the program must be an active product of the IT software register',
        ErrorCodes.IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN,
      );
    }
    return { id: product._id, name: product.name, publisher: product.publisher };
  }

  private row(
    ctx: AuthContext,
    taskId: string,
    type: ItEmployeeTaskEventDoc['type'],
    at: Date,
    extra: Partial<ItEmployeeTaskEventDoc> = {},
  ): Partial<ItEmployeeTaskEventDoc> {
    const names = actorNamesOf(ctx);
    return {
      subjectId: new Types.ObjectId(taskId),
      type,
      at,
      actorUserId: new Types.ObjectId(ctx.userId),
      actorName: names[ctx.locale === 'ar' ? 'ar' : 'en'],
      actorNames: names,
      metadata: {},
      notes: null,
      ...extra,
    };
  }

  private async appendRows(
    ctx: AuthContext,
    rows: Partial<ItEmployeeTaskEventDoc>[],
    session: ClientSession,
  ): Promise<void> {
    for (const row of rows) {
      await itEmployeeTaskEventRepository.append(row, { by: ctx.userId, session });
    }
  }

  private async emitStatusChanged(
    ctx: AuthContext,
    task: ItEmployeeTaskDoc,
    from: ItEmployeeTaskStatus,
    to: ItEmployeeTaskStatus,
    session: ClientSession,
  ): Promise<void> {
    if (from === to) return;
    await emit(
      ItEmployeeTaskEvents.StatusChanged,
      { taskId: String(task._id), code: task.code, from, to },
      { reliable: true, session, actorId: ctx.userId },
    );
  }

  /**
   * Create (§7.1). The same creator's repeated `clientRequestId` answers with the first task (200),
   * before anything else is judged. Then the people (five steps, §5.2), the program, the code.
   */
  async create(ctx: AuthContext, input: CreateItEmployeeTask): Promise<ItEmployeeTaskCreation> {
    const repeat = await itEmployeeTaskRepository.findByCreatorRequest(
      ctx.userId,
      input.clientRequestId,
    );
    if (repeat !== null) return { task: await this.dto(ctx, repeat), created: false };

    const assignees = await chooseItEmployeeTaskAssignees(ctx, input.assigneeUserIds);
    const creatorScope = creatorScopeOf(ctx);
    if (creatorScope === undefined) {
      // Unreachable: choosing anyone already refused a key that covers nobody.
      throw forbidden('IT_EMPLOYEE_TASK_OUT_OF_SCOPE', 'the assign key covers nobody');
    }
    const program = await this.programOf(input.programId);
    const code = formatEmployeeTaskCode(await nextSequenceValue(EMPLOYEE_TASK_SEQUENCE_KEY));

    await itEmployeeTaskRepository.ensureCollection();
    await itEmployeeTaskEventRepository.ensureCollection();
    const at = new Date();
    let task: ItEmployeeTaskDoc;
    try {
      task = await unitOfWork(async (session) => {
        const created = await itEmployeeTaskRepository.create(
          {
            code,
            clientRequestId: input.clientRequestId,
            title: input.title,
            description: descriptionOf(input.description),
            dueDate: input.dueDate,
            program,
            status: derivedStatus(assignees),
            creatorScope,
            assignees,
            images: [],
            createdByName: actorNamesOf(ctx),
            confirmedBy: null,
            confirmedByName: null,
            confirmedAt: null,
            confirmNote: null,
            cancelledBy: null,
            cancelledByName: null,
            cancelledAt: null,
            cancelNote: null,
            commentCount: 0,
            lastActivityAt: at,
          },
          { by: ctx.userId, session },
        );
        const taskId = String(created._id);
        await this.appendRows(ctx, [this.row(ctx, taskId, 'created', at)], session);
        await auditService.record({
          entityRef: taskEntityRef(taskId),
          action: 'create',
          changes: diffChanges({}, snapshot(created)),
        });
        await emit(
          ItEmployeeTaskEvents.Created,
          {
            taskId,
            code: created.code,
            assigneeUserIds: created.assignees.map((assignee) => String(assignee.userId)),
          },
          { reliable: true, session, actorId: ctx.userId },
        );
        return created;
      });
    } catch (error) {
      // Two sends of one form raced, and the other's insert won the unique index: answer with it.
      if (error instanceof ConflictError) {
        const raced = await itEmployeeTaskRepository.findByCreatorRequest(
          ctx.userId,
          input.clientRequestId,
        );
        if (raced !== null) return { task: await this.dto(ctx, raced), created: false };
      }
      throw error;
    }

    await notifyAssigned(
      task,
      task.assignees.map((assignee) => String(assignee.userId)),
      actorNamesOf(ctx),
      ctx.userId,
    );
    return { task: await this.dto(ctx, task), created: true };
  }

  /**
   * Edit (§5.3): the text, the program, the due date and the assignees, on the version the form was
   * opened on. The assignees sent are the WHOLE new list: an added one passes "Choosing assignees"
   * now and starts at `pending`; a removed one leaves, their thread rows staying; the people who
   * stay are kept as they are. A `programId` sent is checked and snapshotted again.
   */
  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateItEmployeeTask,
  ): Promise<ItEmployeeTaskDto> {
    const task = await this.readable(ctx, id);
    const facts = managedFacts(task);
    if (!managesTask(ctx, facts)) {
      throw forbidden('IT_EMPLOYEE_TASK_NOT_MANAGER', 'only a manager of this task edits it');
    }
    assertOpen(task);

    let assignees = task.assignees;
    let added: ItEmployeeTaskAssigneeSub[] = [];
    let removed: ItEmployeeTaskAssigneeSub[] = [];
    if (input.assigneeUserIds !== undefined) {
      const plan = planAssignees(task.assignees, input.assigneeUserIds, {
        callerId: ctx.userId,
        creatorId: facts.createdBy,
      });
      added = await chooseItEmployeeTaskAssignees(ctx, plan.added);
      removed = plan.removed;
      const byId = new Map(
        [...task.assignees, ...added].map((assignee) => [String(assignee.userId), assignee]),
      );
      assignees = input.assigneeUserIds.map(
        (userId) => byId.get(userId) as ItEmployeeTaskAssigneeSub,
      );
    }
    const program =
      input.programId === undefined ? task.program : await this.programOf(input.programId);

    const at = new Date();
    const set: Partial<ItEmployeeTaskDoc> = {
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.description === undefined ? {} : { description: descriptionOf(input.description) }),
      ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
      program,
      assignees,
      status: derivedStatus(assignees),
      lastActivityAt: at,
    };
    const textChanged =
      (set.title !== undefined && set.title !== task.title) ||
      (set.description !== undefined && set.description !== task.description) ||
      (set.dueDate !== undefined && set.dueDate !== task.dueDate) ||
      String(program?.id ?? null) !== String(task.program?.id ?? null);

    const updated = await unitOfWork(async (session) => {
      const doc = await itEmployeeTaskRepository.updateById(id, set, {
        by: ctx.userId,
        version: input.version,
        session,
      });
      await this.appendRows(
        ctx,
        [
          ...(textChanged ? [this.row(ctx, id, 'edited', at)] : []),
          ...added.map((assignee) =>
            this.row(ctx, id, 'assigneeAdded', at, {
              assigneeUserId: assignee.userId,
              assigneeNames: assignee.name,
            }),
          ),
          ...removed.map((assignee) =>
            this.row(ctx, id, 'assigneeRemoved', at, {
              assigneeUserId: assignee.userId,
              assigneeNames: assignee.name,
            }),
          ),
        ],
        session,
      );
      await auditService.record({
        entityRef: taskEntityRef(id),
        action: 'update',
        changes: diffChanges(snapshot(task), snapshot(doc)),
      });
      await this.emitStatusChanged(ctx, doc, task.status, doc.status, session);
      return doc;
    });

    await notifyAssigned(
      updated,
      added.map((assignee) => String(assignee.userId)),
      actorNamesOf(ctx),
      ctx.userId,
    );
    return this.dto(ctx, updated);
  }

  // ── Steps ──────────────────────────────────────────────────────────────────────────────────

  /**
   * An assignee reports their own step (§5.3). The status is derived again; when it moved, the
   * event goes out with the write, and when everyone has now finished the creator is told.
   */
  async step(
    ctx: AuthContext,
    id: string,
    input: ReportItEmployeeTaskStep,
  ): Promise<ItEmployeeTaskDto> {
    const result = await withStaleRetry(() =>
      unitOfWork(async (session) => {
        const at = new Date();
        const task = await this.readable(ctx, id, session);
        const outcome = applyStep(task, ctx.userId, input, at);
        const doc = await itEmployeeTaskRepository.updateById(
          id,
          { assignees: outcome.assignees, status: outcome.to, lastActivityAt: at },
          { by: ctx.userId, version: task.__v, session },
        );
        const mine = outcome.assignees.find((assignee) => String(assignee.userId) === ctx.userId);
        await this.appendRows(
          ctx,
          [
            this.row(ctx, id, 'stepReported', at, {
              assigneeUserId: new Types.ObjectId(ctx.userId),
              assigneeNames: mine?.name ?? actorNamesOf(ctx),
              fromStep: outcome.fromStep,
              toStep: outcome.toStep,
              notes: outcome.note,
            }),
          ],
          session,
        );
        await auditService.record({
          entityRef: taskEntityRef(id),
          action: 'update',
          changes: [
            { field: `step.${ctx.userId}`, old: outcome.fromStep, new: outcome.toStep },
            ...(outcome.from === outcome.to
              ? []
              : [{ field: 'status', old: outcome.from, new: outcome.to }]),
          ],
        });
        await this.emitStatusChanged(ctx, doc, outcome.from, outcome.to, session);
        return { doc, from: outcome.from, to: outcome.to };
      }),
    );
    if (result.to === 'awaitingConfirmation' && result.from !== 'awaitingConfirmation') {
      await notifyAwaitingConfirmation(result.doc, ctx.userId);
    }
    return this.dto(ctx, result.doc);
  }

  // ── Manager actions ────────────────────────────────────────────────────────────────────────

  /**
   * One manager action, on the task as it is now: the read, the manager check (403), the action's
   * own rule, the write with the version just read — tried again on a stale write.
   */
  private async managerAction<T>(
    ctx: AuthContext,
    id: string,
    act: (
      task: ItEmployeeTaskDoc,
      at: Date,
    ) => {
      set: Partial<ItEmployeeTaskDoc>;
      rows: Partial<ItEmployeeTaskEventDoc>[];
      extra: T;
    },
  ): Promise<{ doc: ItEmployeeTaskDoc; extra: T }> {
    return withStaleRetry(() =>
      unitOfWork(async (session) => {
        const at = new Date();
        const task = await this.readable(ctx, id, session);
        if (!managesTask(ctx, managedFacts(task))) {
          throw forbidden(
            'IT_EMPLOYEE_TASK_NOT_MANAGER',
            'only a manager of this task confirms, returns or cancels it',
          );
        }
        const { set, rows, extra } = act(task, at);
        const doc = await itEmployeeTaskRepository.updateById(
          id,
          { ...set, lastActivityAt: at },
          { by: ctx.userId, version: task.__v, session },
        );
        await this.appendRows(ctx, rows, session);
        await auditService.record({
          entityRef: taskEntityRef(id),
          action: 'update',
          changes: diffChanges(snapshot(task), snapshot(doc)),
        });
        await this.emitStatusChanged(ctx, doc, task.status, doc.status, session);
        return { doc, extra };
      }),
    );
  }

  /** «تأكيد الإنجاز» — from «بانتظار التأكيد» only, and final. */
  async confirm(
    ctx: AuthContext,
    id: string,
    input: ConfirmItEmployeeTask,
  ): Promise<ItEmployeeTaskDto> {
    const note = input.note === undefined || input.note === '' ? null : input.note;
    const { doc } = await this.managerAction(ctx, id, (task, at) => {
      applyConfirm(task);
      return {
        set: {
          status: 'confirmed',
          confirmedBy: new Types.ObjectId(ctx.userId),
          confirmedByName: actorNamesOf(ctx),
          confirmedAt: at,
          confirmNote: note,
        },
        rows: [this.row(ctx, id, 'confirmed', at, { notes: note })],
        extra: null,
      };
    });
    return this.dto(ctx, doc);
  }

  /**
   * «لم تنتهِ — إعادة» — the assignees named (by default every finished one) back to «جارٍ العمل
   * عليها», one `returned` row each with the note; they are told.
   */
  async returnTask(
    ctx: AuthContext,
    id: string,
    input: ReturnItEmployeeTask,
  ): Promise<ItEmployeeTaskDto> {
    const { doc, extra } = await this.managerAction(ctx, id, (task, at) => {
      const outcome = applyReturn(task, input.assigneeUserIds, at);
      return {
        set: { assignees: outcome.assignees, status: outcome.to },
        rows: outcome.returned.map((assignee) =>
          this.row(ctx, id, 'returned', at, {
            assigneeUserId: assignee.userId,
            assigneeNames: assignee.name,
            fromStep: 'finished',
            toStep: 'working',
            notes: input.note,
          }),
        ),
        extra: outcome.returned.map((assignee) => String(assignee.userId)),
      };
    });
    await notifyReturned(doc, extra, input.note, actorNamesOf(ctx), ctx.userId);
    return this.dto(ctx, doc);
  }

  /** «إلغاء المهمة» — from any status but the two final ones, with a note; final. */
  async cancel(
    ctx: AuthContext,
    id: string,
    input: CancelItEmployeeTask,
  ): Promise<ItEmployeeTaskDto> {
    const { doc } = await this.managerAction(ctx, id, (task, at) => {
      applyCancel(task);
      return {
        set: {
          status: 'cancelled',
          cancelledBy: new Types.ObjectId(ctx.userId),
          cancelledByName: actorNamesOf(ctx),
          cancelledAt: at,
          cancelNote: input.note,
        },
        rows: [this.row(ctx, id, 'cancelled', at, { notes: input.note })],
        extra: null,
      };
    });
    return this.dto(ctx, doc);
  }

  // ── Comments ───────────────────────────────────────────────────────────────────────────────

  /**
   * A comment (§5.4): a participant's, on an open task. Its row and the task's count land together,
   * the count under the condition that the task is still open — so a comment racing a confirmation
   * is refused (422 CLOSED) and no row is left behind. The same author's repeated `clientRequestId`
   * answers with the first comment (200).
   */
  async comment(
    ctx: AuthContext,
    id: string,
    input: CreateItEmployeeTaskComment,
  ): Promise<ItEmployeeTaskCommentPosted> {
    const task = await this.readable(ctx, id);
    const facts = managedFacts(task);
    const participant =
      facts.createdBy === ctx.userId || isAssigneeOf(ctx, facts) || managesTask(ctx, facts);
    if (!participant) {
      throw forbidden(
        'IT_EMPLOYEE_TASK_NOT_PARTICIPANT',
        'comments are for the creator, the assignees and the managers of a task',
      );
    }
    const repeat = await itEmployeeTaskEventRepository.findByRequest(
      id,
      ctx.userId,
      input.clientRequestId,
    );
    if (repeat !== null) return { entry: repeat, created: false };
    assertOpen(task);

    await itEmployeeTaskEventRepository.ensureCollection();
    let entry: ItEmployeeTaskEventDoc;
    try {
      entry = await unitOfWork(async (session) => {
        const at = new Date();
        const row = await itEmployeeTaskEventRepository.append(
          this.row(ctx, id, 'commented', at, {
            body: input.body,
            clientRequestId: input.clientRequestId,
          }),
          { by: ctx.userId, session },
        );
        if (!(await itEmployeeTaskRepository.countComment(id, at, session))) {
          throw new BusinessRuleError(
            'the task closed before the comment was posted',
            ErrorCodes.IT_EMPLOYEE_TASK_CLOSED,
          );
        }
        return row;
      });
    } catch (error) {
      if (error instanceof ConflictError) {
        const raced = await itEmployeeTaskEventRepository.findByRequest(
          id,
          ctx.userId,
          input.clientRequestId,
        );
        if (raced !== null) return { entry: raced, created: false };
      }
      throw error;
    }
    await notifyCommented(task, ctx.userId, input.body, actorNamesOf(ctx));
    return { entry, created: true };
  }
}

export const itEmployeeTaskService = new ItEmployeeTaskService();
