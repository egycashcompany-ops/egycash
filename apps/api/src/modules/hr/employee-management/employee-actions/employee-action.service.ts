// The Personnel Actions engine (frozen design §3) — the ONLY writer of employment facts.
// Each action: allocate the per-employee seq (atomic $inc), persist the action, then either
// apply it now (effective date now/past) or leave it `scheduled` for the scheduler task, which
// applies due actions strictly in effective-date order. Application captures the authoritative
// `from` values (C1), mutates the employee snapshot, and PROPAGATES to every dependent record
// (F1): branch transfers update the linked user's placement and the Employee File's branch; exits
// auto-suspend the login (D3), settle direct reports and close the employment period; rehires
// reopen a period on the SAME employee number.
// THE PEOPLE UNDER THEM (P-ORG-4 §4.5): a promotion, a transfer, a change of operating branch and an
// exit say what happens to the employees who answer to this one alone. The question is asked when the
// action is recorded, and the answer is written once the employee is saved in their new place.
// NOT propagated, deliberately: the Employee Code. It is composed once at hire and frozen there
// (ADR-017) — no action in this vocabulary renames anybody. See `code-freeze.spec.ts`.
// Self-actions are rejected outright (I1). Cancels are append-only status flips.
import { Types } from 'mongoose';
import {
  HrEmployeeEvents,
  HrEmployeeTemplates,
  canTransitionEmployeeStatus,
  employeeBaseStatus,
  EMPLOYEE_EXIT_TYPES,
  EMPLOYEE_ACTION_ATTACHMENT_ENTITY_TYPE,
  type ActionOverlapDto,
  type CancelEmployeeAction,
  type ChangeEmployeeStatus,
  type CompensationAction,
  type EmployeeActionType,
  type EmployeeExitType,
  type EmploymentAction,
  type ExitAction,
  type ExitCorrection,
  type ListEmployeeActionsQuery,
  type Paginated,
  type RehireAction,
} from '@ecms/contracts';
import { BusinessRuleError, ConflictError, ForbiddenError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { cairoCalendarDate, cairoToday, dateOnlyIso, toDateOnly } from '../../shared/business-date';
import { isActiveBranch, moveOperatingBranch } from '../../shared/operating-branch';
import { auditService } from '../../../../platform/audit';
import { emit, nudgeOutboxRelay } from '../../../../platform/kernel/event-bus';
import { logger } from '../../../../infrastructure/logging/logger';
import { notificationsService } from '../../../../platform/notifications';
// No `branchService` here on purpose: nothing in the action vocabulary needs a branch's CODE.
// Actions move people between branches, and the Employee Code does not follow (ADR-017).
import {
  departmentService,
  jobTitleService,
  sectionService,
  type JobTitleDoc,
} from '../../../../platform/organization';
import { fileService, type FileDoc, type UploadedBinary } from '../../../../platform/files';
import { userService } from '../../../../platform/users';
import { jobOfferService } from '../../recruitment/job-offers';
import { managerMovesService } from '../../reporting-lines';
import { employeeFileService } from '../employee-file';
import {
  employeeRepository,
  type EmployeeDoc,
  type EmployeeEntity,
  type EmploymentDetails,
} from '../employees';
import { overlappingFields } from './action-fields';
import {
  concernsReports,
  movesEmployee,
  placeAfter,
  placeOf,
  reportsChoiceOf,
  samePlace,
} from './manager-move';
import { resolveEmployeeActionAttachmentsCategoryId } from './employee-action.files';
import { employeeActionRepository } from './employee-action.repository';
import {
  EmployeeActionModel,
  type EmployeeActionChange,
  type EmployeeActionDoc,
  type EmployeeActionEntity,
} from './employee-action.model';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'employee', entityId: id });

/**
 * The day a rehire moves the operating branch: the hiring date, but never later than today. A
 * rehire is applied at once even with a future hiring date, and the appointment branch changes
 * then, so a later move would show the person as seconded until the hiring date.
 */
const rehireMoveDate = (hiredAt: Date): Date => {
  const today = cairoToday();
  const hired = cairoCalendarDate(hiredAt);
  return hired.getTime() > today.getTime() ? today : hired;
};

/** The same calendar day in Cairo, whatever hour either was stored with. */
const sameDay = (a: Date, b: Date): boolean =>
  cairoCalendarDate(a).getTime() === cairoCalendarDate(b).getTime();

const probationEndOf = (hiredAt: Date, months: number): Date => {
  const endDate = new Date(hiredAt);
  endDate.setMonth(endDate.getMonth() + months);
  return endDate;
};

/** Somebody who left and came back was hired again on the day they left, or after it. */
const assertAfterLastExit = (
  employee: Pick<EmployeeDoc, 'employmentPeriods'>,
  hiredAt: Date,
): void => {
  const day = cairoCalendarDate(hiredAt).getTime();
  const overlaps = employee.employmentPeriods.some(
    (period) => period.exitedAt !== null && day < cairoCalendarDate(period.exitedAt).getTime(),
  );
  if (overlaps) {
    throw new BusinessRuleError('the hire date is before the end of an earlier employment here');
  }
};

/**
 * What a correction changes in how somebody left. Refuses one that could not be true: only a date that
 * moves is judged, so the reason of an old record can be put right whatever its date says.
 */
const exitCorrections = (
  employee: Pick<EmployeeDoc, 'status' | 'exit' | 'hiredAt'>,
  input: Pick<ExitCorrection, 'exitType' | 'exitDate' | 'exitReason'>,
): EmployeeActionChange[] => {
  const { exit } = employee;
  if (employee.status !== 'exited' || exit == null) {
    throw new BusinessRuleError('only somebody who has left has an exit to correct');
  }
  const changes: EmployeeActionChange[] = [];
  if (input.exitType !== exit.type) {
    changes.push({ field: 'exit.type', from: exit.type, to: input.exitType });
  }
  if (!sameDay(input.exitDate, exit.effectiveDate)) {
    const day = cairoCalendarDate(input.exitDate).getTime();
    if (day > cairoToday().getTime()) {
      throw new BusinessRuleError('the last day of somebody who has left cannot be still to come');
    }
    if (day < cairoCalendarDate(employee.hiredAt).getTime()) {
      throw new BusinessRuleError('the last day is before the hire date');
    }
    changes.push({
      field: 'exit.effectiveDate',
      from: exit.effectiveDate.toISOString(),
      to: input.exitDate.toISOString(),
    });
  }
  const before = exit.reason?.trim() || null;
  const reason = input.exitReason?.trim() || null;
  if (reason !== before) changes.push({ field: 'exit.reason', from: before, to: reason });
  if (changes.length === 0) throw new BusinessRuleError('nothing in the exit was changed');
  return changes;
};

type AnyAction = EmploymentAction | CompensationAction | ExitAction | ExitCorrection | RehireAction;

/** An employee's manager as an action names them: the employee, and their login if they have one. */
interface ManagerNamed {
  employeeId: string | null;
  userId: string | null;
}
const NO_MANAGER: ManagerNamed = { employeeId: null, userId: null };

const isExitType = (t: string): t is EmployeeExitType =>
  (EMPLOYEE_EXIT_TYPES as readonly string[]).includes(t);

/** The four route groups of the engine (frozen design F5) — cancel follows the ACTION's group. */
export const ACTION_GROUP_PERMISSIONS = [
  'employee.manageActions',
  'employee.manageCompensation',
  'employee.exit',
  'employee.rehire',
] as const;
export type ActionGroupPermission = (typeof ACTION_GROUP_PERMISSIONS)[number];

/** Scope selectors for the group permissions the caller actually holds (controller-computed). */
export type ActionGroupGrants = Partial<Record<ActionGroupPermission, ScopeSelector>>;

const groupPermissionFor = (type: string): ActionGroupPermission => {
  if (type === 'salaryChange') return 'employee.manageCompensation';
  if (type === 'rehire') return 'employee.rehire';
  if (isExitType(type) || type === 'exitCorrection') return 'employee.exit';
  return 'employee.manageActions';
};

class EmployeeActionService {
  // ── Entry points (one per permission-grouped route) ───────────────────────

  async createEmploymentAction(
    ctx: AuthContext,
    employeeId: string,
    input: EmploymentAction,
    scope: ScopeSelector,
    opts: { canManageCompensation: boolean },
  ): Promise<EmployeeActionDoc> {
    if (input.type === 'promotion' && input.salary !== undefined && !opts.canManageCompensation) {
      throw new ForbiddenError('changing the salary requires the compensation permission');
    }
    if (
      input.type === 'transfer' &&
      input.branchId === undefined &&
      input.departmentId === undefined &&
      input.sectionId === undefined &&
      input.managerId === undefined &&
      input.jobTitleId === undefined
    ) {
      throw new BusinessRuleError('a transfer must change at least one placement field');
    }
    // «تغيير فرع التشغيل» names a branch only to move TO it; null is «نفس فرع التعيين».
    if (
      input.type === 'operatingBranchChange' &&
      input.operatingBranchId !== null &&
      !(await isActiveBranch(input.operatingBranchId))
    ) {
      throw new BusinessRuleError('the operating branch must be an active branch');
    }
    return this.createAction(ctx, employeeId, input, scope);
  }

  async createCompensationAction(
    ctx: AuthContext,
    employeeId: string,
    input: CompensationAction,
    scope: ScopeSelector,
  ): Promise<EmployeeActionDoc> {
    return this.createAction(ctx, employeeId, input, scope);
  }

  async createExitAction(
    ctx: AuthContext,
    employeeId: string,
    input: ExitAction,
    scope: ScopeSelector,
  ): Promise<EmployeeActionDoc> {
    return this.createAction(ctx, employeeId, input, scope);
  }

  /** «تعديل» on «انتهاء الخدمة»: the type, the last day and the reason of an exit already recorded. */
  async correctExit(
    ctx: AuthContext,
    employeeId: string,
    input: ExitCorrection,
    scope: ScopeSelector,
  ): Promise<EmployeeActionDoc> {
    return this.createAction(ctx, employeeId, input, scope);
  }

  async createRehireAction(
    ctx: AuthContext,
    employeeId: string,
    input: RehireAction,
    scope: ScopeSelector,
    opts: { canOverrideRehire: boolean },
  ): Promise<EmployeeActionDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);
    if (employee.status !== 'exited' || employee.exit == null) {
      throw new BusinessRuleError('only an exited employee can be rehired');
    }
    // D2 — an exit recorded as not-rehirable needs the dedicated override permission.
    if (!employee.exit.eligibleForRehire && !opts.canOverrideRehire) {
      throw new ForbiddenError('this employee was marked not eligible for rehire');
    }
    return this.createAction(ctx, employeeId, input, scope);
  }

  // ── Shared create path ─────────────────────────────────────────────────────

  private async createAction(
    ctx: AuthContext,
    employeeId: string,
    input: AnyAction,
    scope: ScopeSelector,
  ): Promise<EmployeeActionDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);

    // Self-action rejection (I1) — no HR user ever applies a personnel action to themselves.
    if (employee.userId !== null && String(employee.userId) === ctx.userId) {
      throw new BusinessRuleError('you cannot apply a personnel action to your own employee record');
    }
    if (input.version !== employee.__v) {
      throw new ConflictError('the employee was modified — reload and retry');
    }
    // A closed record accepts nothing but a rehire, and a correction of how it was closed.
    if (
      employee.status === 'exited' &&
      input.type !== 'rehire' &&
      input.type !== 'exitCorrection'
    ) {
      throw new BusinessRuleError('this employee has exited — only a rehire is possible');
    }
    if (employee.status !== 'exited' && input.type === 'rehire') {
      throw new BusinessRuleError('only an exited employee can be rehired');
    }

    const now = new Date();
    const effectiveDate = ('effectiveDate' in input ? input.effectiveDate : undefined) ?? now;
    // Effective dating is day-based on the CAIRO business calendar: an action effective
    // "today" applies immediately even between Cairo midnight and UTC midnight (the leave
    // module activates spans by cairoToday() — the two engines must agree on when a
    // business date has begun).
    const scheduled = toDateOnly(effectiveDate).getTime() > cairoToday().getTime();

    // Pending-exit rule: while an exit is scheduled, refuse actions effective on/after it.
    const pendingExit = await employeeActionRepository.findScheduledExit(employeeId);
    if (pendingExit !== null && input.type !== 'rehire') {
      if (effectiveDate.getTime() >= pendingExit.effectiveDate.getTime()) {
        throw new BusinessRuleError(
          'an exit is already scheduled on or before this date — cancel it first',
        );
      }
    }

    // Fail fast on state that can never become valid (still re-validated at application time).
    this.assertCreatable(employee, input);
    if (concernsReports(input.type)) {
      const asked = { ...input } as Record<string, unknown>;
      await managerMovesService.assertSettled(
        ctx.userId,
        String(employee._id),
        placeAfter(employee, input.type, asked),
        reportsChoiceOf(asked),
        input.type === 'transfer' && input.managerId != null
          ? await managerMovesService.employeeOfLogin(input.managerId)
          : null,
      );
    }
    if (input.type === 'managerChange') {
      await this.managerNamed(String(employee._id), { ...input }, ctx.userId);
    }
    if (input.type === 'transfer' && input.managerId !== undefined) {
      await this.managerNamed(String(employee._id), { managerId: input.managerId }, ctx.userId);
    }

    // Before the sequence is allocated, because that allocation is an atomic $inc — a rejected
    // attachment must not burn a number out of the employment history's total order.
    const attachmentFileId =
      !('attachmentFileId' in input) || input.attachmentFileId === undefined
        ? null
        : await this.resolveAttachment(ctx, String(employee._id), input.attachmentFileId);

    // Allocate the per-employee sequence atomically — the total order of the history.
    const seq = await employeeRepository.allocateActionSeq(String(employee._id));
    if (seq === null) throw new ConflictError('employee vanished during action allocation');

    const raw = { ...(input as Record<string, unknown>) };
    delete raw['version'];
    delete raw['effectiveDate'];
    const note = typeof raw['note'] === 'string' ? raw['note'] : undefined;
    delete raw['note'];
    // A column of its own, not payload — the payload is the action's INPUT, replayed at
    // application time, and the document is not an input to anything.
    delete raw['attachmentFileId'];
    const payload = raw;
    const reason = typeof (input as { reason?: unknown }).reason === 'string' ? (input as { reason: string }).reason : null;

    const action = await EmployeeActionModel.create({
      employeeId: employee._id,
      employeeCode: employee.code,
      seq,
      type: input.type,
      status: 'scheduled',
      effectiveDate,
      appliedAt: null,
      changes: [],
      payload,
      reason,
      note: note ?? null,
      attachmentFileId,
      failureReason: null,
      cancelledAt: null,
      cancelledBy: null,
      by: new Types.ObjectId(ctx.userId),
      createdBy: new Types.ObjectId(ctx.userId),
      updatedBy: null,
      isDeleted: false,
    });

    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'personnelAction',
      changes: [
        { field: 'type', old: null, new: input.type },
        { field: 'effectiveDate', old: null, new: effectiveDate.toISOString() },
        { field: 'scheduled', old: null, new: String(scheduled) },
      ],
    });

    if (!scheduled) {
      await this.apply(action, { rethrow: true });
    }
    return (await EmployeeActionModel.findById(action._id)) ?? action;
  }

  /** Pre-flight checks at CREATE time (cheap, obvious rejections; apply re-validates). */
  private assertCreatable(employee: EmployeeDoc, input: AnyAction): void {
    switch (input.type) {
      case 'probationConfirm':
      case 'probationExtend':
      case 'probationFail': {
        if (employee.status !== 'probation' || employee.probation == null) {
          throw new BusinessRuleError('the employee is not in probation');
        }
        if (employee.probation.confirmedAt !== null) {
          throw new BusinessRuleError('probation was already confirmed');
        }
        return;
      }
      case 'suspend': {
        if (!canTransitionEmployeeStatus(employee.status, 'suspended')) {
          throw new BusinessRuleError(`cannot suspend an employee who is ${employee.status}`);
        }
        return;
      }
      case 'reinstate': {
        if (employee.status !== 'suspended') {
          throw new BusinessRuleError('only a suspended employee can be reinstated');
        }
        return;
      }
      case 'leaveStart': {
        if (!canTransitionEmployeeStatus(employee.status, 'onLeave')) {
          throw new BusinessRuleError(`cannot start leave for an employee who is ${employee.status}`);
        }
        return;
      }
      case 'leaveEnd': {
        if (employee.status !== 'onLeave') {
          throw new BusinessRuleError('the employee is not on leave');
        }
        return;
      }
      case 'dataCorrection': {
        if (sameDay(input.hiringDate, employee.hiredAt)) {
          throw new BusinessRuleError('this is already the hire date');
        }
        assertAfterLastExit(employee, input.hiringDate);
        return;
      }
      case 'exitCorrection': {
        exitCorrections(employee, input);
        return;
      }
      default:
        return;
    }
  }

  // ── Application (immediate or by the scheduler) ───────────────────────────

  /**
   * Apply one action: capture `from` values, mutate the snapshot, propagate, audit, emit.
   * With `rethrow` (immediate path) validation errors surface to the caller; the scheduler
   * path records them as `failed` + notifies instead (F3 — never silently applied).
   */
  private async apply(action: EmployeeActionEntity, opts: { rethrow: boolean }): Promise<void> {
    const employee = await employeeRepository.findRawById(String(action.employeeId));
    if (employee === null) {
      await this.markFailed(action, 'employee no longer exists');
      if (opts.rethrow) throw new BusinessRuleError('employee no longer exists');
      return;
    }
    try {
      const changes = await this.applyToEmployee(action, employee);
      action.status = 'applied';
      action.appliedAt = new Date();
      action.changes = changes;
      await action.save();

      await auditService.record({
        entityRef: entityRef(String(employee._id)),
        action: 'personnelAction',
        changes: [
          { field: 'actionType', old: null, new: action.type },
          ...changes.map((c) => ({
            field: c.field,
            old: c.from === null ? null : JSON.stringify(c.from),
            new: c.to === null ? null : JSON.stringify(c.to),
          })),
        ],
      });
      const applied = {
        employeeId: String(employee._id),
        actionId: String(action._id),
        code: employee.code,
        type: action.type,
      };
      if (action.type === 'dataCorrection' || action.type === 'exitCorrection') {
        // Leave works the year's balance out again from the one, attendance and the fingerprint
        // machines read their dates again from the other: both must survive a restart.
        await emit(HrEmployeeEvents.EmployeeActionApplied, applied, { reliable: true })
          .then(nudgeOutboxRelay)
          .catch((emitErr: unknown) => {
            logger.error({ err: emitErr, ...applied }, 'correction event not written');
          });
      } else {
        await emit(HrEmployeeEvents.EmployeeActionApplied, applied);
      }
      // After the save, on the reliable tier: attendance recomputes the days this moves (design
      // §5.4), and a consumer re-reading the employee must find the new branch already there.
      // The action is applied and saved by now: a failed emit is logged, never turned into a
      // failed action.
      const opMove = changes.find((c) => c.field === 'operatingBranchId');
      if (opMove !== undefined) {
        const movedOn = action.type === 'rehire' ? rehireMoveDate(employee.hiredAt) : action.effectiveDate;
        try {
          await emit(
            HrEmployeeEvents.EmployeeOperatingBranchChanged,
            {
              employeeId: String(employee._id),
              from: String(opMove.from),
              to: String(opMove.to),
              effectiveDate: dateOnlyIso(cairoCalendarDate(movedOn)),
            },
            { reliable: true, ...(action.by === null ? {} : { actorId: String(action.by) }) },
          );
        } catch (emitErr) {
          logger.error(
            { err: emitErr, employeeId: String(employee._id), actionId: String(action._id) },
            'operating branch change event not written',
          );
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'action application failed';
      await this.markFailed(action, message);
      if (opts.rethrow) throw err;
      await this.notifyScheduledOutcome(action, HrEmployeeTemplates.ScheduledActionFailed, message);
    }
  }

  private async markFailed(action: EmployeeActionEntity, reason: string): Promise<void> {
    action.status = 'failed';
    action.failureReason = reason;
    await action.save();
  }

  /** The per-type mutation. Returns the change set with application-time `from` values (C1). */
  private async applyToEmployee(
    action: EmployeeActionDoc,
    employee: EmployeeEntity,
  ): Promise<EmployeeActionChange[]> {
    const p = action.payload as Record<string, unknown>;
    const changes: EmployeeActionChange[] = [];
    // The acting user drives downstream writes (user updates are ObjectId-attributed). `by` is
    // null only on migration-synthesized (already-applied) actions, which never reach here.
    const actorId = action.by === null ? String(employee._id) : String(action.by);
    const statusChange = async (to: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited'): Promise<void> => {
      const from = employee.status;
      if (from !== to && !canTransitionEmployeeStatus(from, to)) {
        throw new BusinessRuleError(`cannot change employee status from ${from} to ${to}`);
      }
      changes.push({ field: 'status', from, to });
      employee.status = to;
      await emit(HrEmployeeEvents.EmployeeStatusChanged, {
        employeeId: String(employee._id),
        code: employee.code,
        from,
        to,
      });
    };

    // Read before anything changes: who answers to this employee alone, and where they stand.
    const reports = concernsReports(action.type)
      ? await managerMovesService.toSettle(String(employee._id))
      : null;
    const place = placeOf(employee);

    switch (action.type) {
      case 'promotion': {
        const jobTitleId = String(p['jobTitleId']);
        const title = await this.activeJobTitle(jobTitleId);
        this.applyJobTitle(employee, jobTitleId, changes);
        const salary = p['salary'] as { amount: number; currency: string } | null | undefined;
        if (salary !== undefined) {
          // Stated in the action ⇒ somebody decided it, whatever the job says (D-JOB-4).
          changes.push({ field: 'employment.salary', from: employee.employment.salary, to: salary ?? null });
          employee.employment.salary = salary ?? null;
          employee.employment.salarySource = 'manual';
        } else {
          this.followJobSalary(employee, title, changes);
        }
        break;
      }
      case 'transfer': {
        await this.applyTransfer(employee, p, changes, actorId, action.effectiveDate);
        break;
      }
      case 'operatingBranchChange': {
        // null = back to the appointment branch (O-8). Re-checked here because a scheduled change
        // applies days after it was written, and the branch may have closed since.
        const target =
          p['operatingBranchId'] == null ? String(employee.branchId) : String(p['operatingBranchId']);
        if (target !== String(employee.branchId) && !(await isActiveBranch(target))) {
          throw new BusinessRuleError('the operating branch is no longer an active branch');
        }
        // Already working there on that date: nothing is recorded and no event follows. A change
        // written after a same-date scheduled transfer applies after it (seq order), so it keeps
        // the secondment the transfer would otherwise end (design §5.1).
        const moved = moveOperatingBranch(employee, target, action.effectiveDate);
        if (moved !== null) {
          changes.push({ field: 'operatingBranchId', from: moved.from, to: moved.to });
        }
        break;
      }
      case 'managerChange': {
        this.setManager(employee, await this.managerNamed(String(employee._id), p, null), changes);
        break;
      }
      case 'salaryChange': {
        const salary = p['salary'] as { amount: number; currency: string } | null | undefined;
        const allowances = p['allowances'] as { name: string; amount: number; currency: string }[] | undefined;
        const benefits = p['benefits'] as string[] | undefined;
        if (salary !== undefined) {
          changes.push({ field: 'employment.salary', from: employee.employment.salary, to: salary ?? null });
          employee.employment.salary = salary ?? null;
          // A salary change IS the override (D-JOB-4): from here the job's default never applies.
          employee.employment.salarySource = 'manual';
        }
        if (allowances !== undefined) {
          changes.push({ field: 'employment.allowances', from: employee.employment.allowances, to: allowances });
          employee.employment.allowances = allowances;
        }
        if (benefits !== undefined) {
          changes.push({ field: 'employment.benefits', from: [...employee.employment.benefits], to: benefits });
          employee.employment.benefits = benefits;
        }
        break;
      }
      case 'probationConfirm': {
        if (employee.status !== 'probation' || employee.probation == null || employee.probation.confirmedAt !== null) {
          throw new BusinessRuleError('the employee is not in an unconfirmed probation');
        }
        employee.probation.confirmedAt = new Date();
        employee.probation.confirmedBy = action.by;
        changes.push({ field: 'probation.confirmed', from: false, to: true });
        await statusChange('active');
        break;
      }
      case 'probationExtend': {
        if (employee.status !== 'probation' || employee.probation == null || employee.probation.confirmedAt !== null) {
          throw new BusinessRuleError('the employee is not in an unconfirmed probation');
        }
        const newEnd = new Date(String(p['newEndDate']));
        changes.push({
          field: 'probation.extendedTo',
          from: employee.probation.extendedTo?.toISOString() ?? null,
          to: newEnd.toISOString(),
        });
        employee.probation.extendedTo = newEnd;
        break;
      }
      case 'probationFail': {
        if (employee.status !== 'probation' || employee.probation == null || employee.probation.confirmedAt !== null) {
          throw new BusinessRuleError('the employee is not in an unconfirmed probation');
        }
        employee.probation.failed = true;
        changes.push({ field: 'probation.failed', from: false, to: true });
        await this.applyExit(employee, {
          type: 'termination',
          reason: typeof p['reason'] === 'string' ? p['reason'] : 'probation failed',
          eligibleForRehire: p['eligibleForRehire'] === true,
          effectiveDate: action.effectiveDate,
          by: action.by,
          changes,
          statusChange,
        }, actorId);
        break;
      }
      case 'suspend': {
        await statusChange('suspended');
        if (p['disableLogin'] !== false && employee.userId !== null) {
          await this.suspendLogin(String(employee.userId), changes, actorId);
        }
        break;
      }
      case 'reinstate': {
        await statusChange(employeeBaseStatus(employee.probation));
        if (p['enableLogin'] !== false && employee.userId !== null) {
          await this.reactivateLogin(String(employee.userId), changes, actorId);
        }
        break;
      }
      case 'leaveStart': {
        await statusChange('onLeave');
        break;
      }
      case 'leaveEnd': {
        await statusChange(employeeBaseStatus(employee.probation));
        break;
      }
      case 'resignation':
      case 'termination':
      case 'endOfContract':
      case 'retirement':
      case 'death': {
        if (!isExitType(action.type)) throw new BusinessRuleError('unknown exit type');
        await this.applyExit(employee, {
          type: action.type,
          reason: typeof p['reason'] === 'string' ? p['reason'] : null,
          eligibleForRehire: p['eligibleForRehire'] === true,
          effectiveDate: action.effectiveDate,
          by: action.by,
          changes,
          statusChange,
        }, actorId);
        break;
      }
      case 'rehire': {
        await this.applyRehire(employee, p, action, changes, statusChange, actorId);
        break;
      }
      case 'dataCorrection': {
        const newHiredAt = new Date(String(p['hiringDate']));
        const oldHiredAt = employee.hiredAt;
        assertAfterLastExit(employee, newHiredAt);
        changes.push({
          field: 'hiredAt',
          from: oldHiredAt.toISOString(),
          to: newHiredAt.toISOString(),
        });
        employee.hiredAt = newHiredAt;
        // What was taken from the hire date follows it; a date somebody set on its own stays.
        const { startDate, probationMonths } = employee.employment;
        if (sameDay(startDate, oldHiredAt)) {
          changes.push({
            field: 'employment.startDate',
            from: startDate.toISOString(),
            to: newHiredAt.toISOString(),
          });
          employee.employment.startDate = newHiredAt;
        }
        const { probation } = employee;
        if (
          probation != null &&
          probation.confirmedAt === null &&
          probation.extendedTo === null &&
          probation.endDate !== null &&
          sameDay(probation.endDate, probationEndOf(oldHiredAt, probationMonths))
        ) {
          const endDate = probationEndOf(newHiredAt, probationMonths);
          changes.push({
            field: 'probation.endDate',
            from: probation.endDate.toISOString(),
            to: endDate.toISOString(),
          });
          probation.endDate = endDate;
        }
        // `hiredAt` is the current employment's, or the last one's: never an earlier one's.
        const current =
          employee.employmentPeriods.find((per) => per.exitedAt === null) ??
          employee.employmentPeriods.at(-1);
        if (current !== undefined) current.hiredAt = newHiredAt;
        break;
      }
      case 'exitCorrection': {
        const exitDate = new Date(String(p['exitDate']));
        const corrected = exitCorrections(employee, {
          exitType: p['exitType'] as EmployeeExitType,
          exitDate,
          exitReason: typeof p['exitReason'] === 'string' ? p['exitReason'] : null,
        });
        changes.push(...corrected);
        const { exit } = employee;
        // The leaving is written twice: on the file, and as the end of its employment period.
        const last = employee.employmentPeriods.at(-1);
        for (const { field, to } of corrected) {
          if (exit == null) break;
          if (field === 'exit.type') {
            exit.type = to as EmployeeExitType;
            if (last !== undefined) last.exitType = exit.type;
          } else if (field === 'exit.effectiveDate') {
            exit.effectiveDate = exitDate;
            if (last !== undefined) last.exitedAt = exitDate;
          } else {
            exit.reason = to as string | null;
          }
        }
        break;
      }
      default:
        throw new BusinessRuleError(`unsupported action type: ${action.type as string}`);
    }

    // «تبعية خاصة» was an answer about the old place (E-8): somebody who moves goes back to the chart,
    // unless the transfer itself names a manager. A file naming somebody else keeps them, as it does
    // for everybody who moves.
    const personal = employee.employment.personalManagerId ?? null;
    if (
      movesEmployee(action.type) &&
      p['managerId'] === undefined &&
      personal !== null &&
      !samePlace(place, placeOf(employee))
    ) {
      const onFile = employee.employment.managerId;
      const named = await employeeRepository.findRawById(String(personal));
      const besideIt = onFile === null || named === null || String(named.userId) === String(onFile);
      this.setManager(
        employee,
        besideIt ? NO_MANAGER : { employeeId: null, userId: String(onFile) },
        changes,
      );
    }

    // Mongoose does not bump __v for scalar-only changes — bump explicitly so optimistic
    // concurrency (API Standards §6) holds between successive actions.
    employee.increment();
    await employee.save();

    // After the save, so the answer is worked out with the employee in their new place. The action has
    // happened by now: a failure here is recorded and logged, never turned into a failed action.
    if (reports !== null) {
      let outcome: string | null;
      let count = reports.under.sole.length;
      try {
        const settled = await managerMovesService.settle(
          String(employee._id),
          reports,
          reportsChoiceOf(p),
          actorId,
        );
        outcome = settled === null ? null : settled.outcome;
        count = settled?.count ?? count;
      } catch (err) {
        outcome = 'failed';
        logger.error(
          { err, employeeId: String(employee._id), actionId: String(action._id) },
          'what happens to the direct reports was not written',
        );
      }
      if (outcome !== null) {
        changes.push({ field: 'directReports', from: String(count), to: outcome });
      }
    }
    return changes;
  }

  // ── The employee's own manager, by name (P-ORG-4 §4.5) ─────────────────────

  /**
   * Whom an action names as the employee's manager. `managerEmployeeId` names the employee; an action
   * recorded before P-ORG-4 names their login. Checked when the action is recorded (with its author,
   * who may not name themselves) and again when it applies.
   */
  private async managerNamed(
    employeeId: string,
    input: Record<string, unknown>,
    callerUserId: string | null,
  ): Promise<ManagerNamed> {
    const byEmployee = input['managerEmployeeId'] as string | null | undefined;
    const byLogin = input['managerId'] as string | null | undefined;
    if ((byEmployee === undefined) === (byLogin === undefined)) {
      throw new BusinessRuleError('name the manager once: managerEmployeeId, or null to clear it');
    }
    const named = byEmployee === undefined ? byLogin : byEmployee;
    if (named == null) {
      if (callerUserId !== null) {
        await managerMovesService.assertBackToChart(employeeId, callerUserId);
      }
      return NO_MANAGER;
    }
    const managerId =
      byEmployee === undefined ? await managerMovesService.employeeOfLogin(named) : named.toLowerCase();
    // A login that is nobody's employee can stand on the file only.
    if (managerId === null) return { employeeId: null, userId: named };
    const { managerLogin } = await managerMovesService.assertManagerFor(
      employeeId,
      managerId,
      callerUserId,
    );
    return { employeeId: managerId, userId: managerLogin };
  }

  /**
   * The personal line, and the manager on the file beside it: the requests are still sent by the
   * file's until the readers ask the chart (design §4.6), so the two are kept in step.
   */
  private setManager(
    employee: EmployeeEntity,
    manager: ManagerNamed,
    changes: EmployeeActionChange[],
  ): void {
    const { employment } = employee;
    const idOrNull = (id: Types.ObjectId | null | undefined): string | null =>
      id == null ? null : String(id);
    const lines = [
      {
        field: 'employment.personalManagerId',
        from: idOrNull(employment.personalManagerId),
        to: manager.employeeId,
      },
      {
        field: 'employment.managerId',
        from: idOrNull(employment.managerId),
        to: manager.userId,
      },
    ];
    changes.push(...lines.filter((line) => line.from !== line.to));
    employment.personalManagerId =
      manager.employeeId === null ? null : new Types.ObjectId(manager.employeeId);
    // Named, or sent back to the chart, for a reason of its own.
    employment.personalManagerFrom = null;
    employment.managerId = manager.userId === null ? null : new Types.ObjectId(manager.userId);
  }

  // ── Job title (promotion, and a transfer that names one) ───────────────────

  /** The job title an action moves the employee into — refused unless it is still offered. */
  private async activeJobTitle(jobTitleId: string): Promise<JobTitleDoc> {
    const title = await jobTitleService.getById(jobTitleId);
    if (title.status !== 'active') {
      throw new BusinessRuleError('the target job title is not active');
    }
    return title;
  }

  private applyJobTitle(employee: EmployeeEntity, jobTitleId: string, changes: EmployeeActionChange[]): void {
    changes.push({ field: 'employment.jobTitleId', from: String(employee.employment.jobTitleId), to: jobTitleId });
    employee.employment.jobTitleId = new Types.ObjectId(jobTitleId);
  }

  /**
   * P-HR-22 — the new job's default salary reaches only an employee who was still following one.
   * An override stays untouched, which is D-JOB-4 applied at the moment the job changes rather than
   * deferred to a re-apply that does not exist yet.
   */
  private followJobSalary(employee: EmployeeEntity, title: JobTitleDoc, changes: EmployeeActionChange[]): void {
    if (title.fixedSalary == null || employee.employment.salarySource === 'manual') return;
    const to = { amount: title.fixedSalary.amount, currency: title.fixedSalary.currency };
    changes.push({ field: 'employment.salary', from: employee.employment.salary, to });
    employee.employment.salary = to;
    employee.employment.salarySource = 'jobDefault';
  }

  // ── Transfer (F1 propagation: code prefix, user placement, employee file) ──

  private async applyTransfer(
    employee: EmployeeEntity,
    p: Record<string, unknown>,
    changes: EmployeeActionChange[],
    actorId: string,
    effectiveDate: Date,
  ): Promise<void> {
    const newBranchId = p['branchId'] === undefined ? String(employee.branchId) : String(p['branchId']);
    const newDepartmentId =
      p['departmentId'] === undefined ? String(employee.departmentId) : String(p['departmentId']);
    let newSectionId: string | null;
    if (p['sectionId'] === undefined) {
      // Section must stay coherent: keep it only when the department is unchanged.
      newSectionId =
        newDepartmentId === String(employee.departmentId) && employee.sectionId !== null
          ? String(employee.sectionId)
          : null;
    } else {
      newSectionId = p['sectionId'] === null ? null : String(p['sectionId']);
    }

    // Application-time org validation (F3): referents must exist, be active, and cohere.
    const department = await departmentService.getById(newDepartmentId);
    if (String(department.branchId) !== newBranchId) {
      throw new BusinessRuleError('the department does not belong to the target branch');
    }
    if (newSectionId !== null) {
      const section = await sectionService.getById(newSectionId);
      if (String(section.departmentId) !== newDepartmentId) {
        throw new BusinessRuleError('the section does not belong to the target department');
      }
    }
    // The job the employee holds in the new placement, when the transfer names a different one.
    // Checked with the org referents, before anything is written, so a retired title refuses the
    // whole transfer rather than moving the employee and then failing.
    const newJobTitleId =
      p['jobTitleId'] === undefined || String(p['jobTitleId']) === String(employee.employment.jobTitleId)
        ? null
        : String(p['jobTitleId']);
    const newTitle = newJobTitleId === null ? null : await this.activeJobTitle(newJobTitleId);

    const branchChanged = newBranchId !== String(employee.branchId);

    // The Employee Code does NOT move with the employee (ADR-017). It was composed at hire from the
    // hiring branch's code and is frozen there — a transfer changes where somebody works, not the
    // number they were issued. So there is no `code` change to record here, and the employee's
    // `branchId` below is what tells the rest of the system where they now are.
    if (newBranchId !== String(employee.branchId)) {
      changes.push({ field: 'branchId', from: String(employee.branchId), to: newBranchId });
    }
    if (newDepartmentId !== String(employee.departmentId)) {
      changes.push({ field: 'departmentId', from: String(employee.departmentId), to: newDepartmentId });
    }
    const oldSection = employee.sectionId === null ? null : String(employee.sectionId);
    if (newSectionId !== oldSection) {
      changes.push({ field: 'sectionId', from: oldSection, to: newSectionId });
    }

    employee.branchId = new Types.ObjectId(newBranchId);
    employee.departmentId = new Types.ObjectId(newDepartmentId);
    employee.sectionId = newSectionId === null ? null : new Types.ObjectId(newSectionId);
    employee.employment.branchId = employee.branchId;
    employee.employment.departmentId = employee.departmentId;
    employee.employment.sectionId = employee.sectionId;

    // A new appointment branch ends a secondment (O-3): from the transfer's date they work where
    // they are now appointed. To keep them seconded, HR records «تغيير فرع التشغيل» after this.
    if (branchChanged) {
      const moved = moveOperatingBranch(employee, newBranchId, effectiveDate);
      if (moved !== null) {
        changes.push({ field: 'operatingBranchId', from: moved.from, to: moved.to });
      }
    }

    if (p['managerId'] !== undefined) {
      this.setManager(
        employee,
        await this.managerNamed(String(employee._id), { managerId: p['managerId'] }, null),
        changes,
      );
    }

    if (newJobTitleId !== null && newTitle !== null) {
      this.applyJobTitle(employee, newJobTitleId, changes);
      // The same rule a promotion follows (P-HR-22): pay that follows the job follows the new job;
      // pay somebody set by hand stays as it was. Nothing on a transfer states a salary.
      this.followJobSalary(employee, newTitle, changes);
    }

    // F1 propagation — the linked user's placement drives data-scope authorization (ADR-017).
    if (employee.userId !== null) {
      const user = await userService.getById(String(employee.userId));
      await userService.update(
        String(employee.userId),
        {
          organization: {
            branchId: newBranchId,
            departmentId: newDepartmentId,
            sectionId: newSectionId,
            // The login was provisioned with the employee's job; it follows a job the transfer changed.
            ...(newJobTitleId === null ? {} : { jobTitleId: newJobTitleId }),
          },
          version: user.__v,
        },
        actorId,
      );
      changes.push({ field: 'user.placement', from: 'previous', to: 'synced' });
    }
    // F1 propagation — the Employee File denormalizes code + branch for scoping.
    await employeeFileService.syncEmployeeIdentity(String(employee._id), employee.code, newBranchId);

    if (branchChanged) {
      await emit(HrEmployeeEvents.EmployeeTransferred, {
        employeeId: String(employee._id),
        // Deprecated and equal by construction — the code is frozen at hire and a transfer does not
        // rename anybody. `branchId` is what actually moved.
        oldCode: employee.code,
        newCode: employee.code,
        branchId: newBranchId,
      });
    }
  }

  // ── Exit (D3 auto-suspend, period close) ──────────────────────────────────

  private async applyExit(
    employee: EmployeeEntity,
    exit: {
      type: EmployeeExitType;
      reason: string | null;
      eligibleForRehire: boolean;
      effectiveDate: Date;
      by: Types.ObjectId | null;
      changes: EmployeeActionChange[];
      statusChange: (to: 'exited') => Promise<void>;
    },
    actorId: string,
  ): Promise<void> {
    await exit.statusChange('exited');
    employee.exit = {
      type: exit.type,
      reason: exit.reason,
      effectiveDate: exit.effectiveDate,
      eligibleForRehire: exit.eligibleForRehire,
      by: exit.by,
    };
    exit.changes.push({ field: 'exit.type', from: null, to: exit.type });
    exit.changes.push({ field: 'exit.eligibleForRehire', from: null, to: exit.eligibleForRehire });

    // Close the open employment period (derived index — frozen design §5).
    const open = employee.employmentPeriods.find((per) => per.exitedAt === null);
    if (open !== undefined) {
      open.exitedAt = exit.effectiveDate;
      open.exitType = exit.type;
    }

    // D3 — the linked login is AUTOMATICALLY suspended on exit.
    if (employee.userId !== null) {
      await this.suspendLogin(String(employee.userId), exit.changes, actorId);
    }

    // `effectiveDate` travels WITH the event, because this emit happens before the employee
    // document is saved: a consumer that re-read the employee to find the date would read the
    // state from before the exit. Adding the field changes nothing for the consumers that do not
    // want it — Leave and Attendance both act on the fact rather than on the day.
    await emit(HrEmployeeEvents.EmployeeExited, {
      employeeId: String(employee._id),
      code: employee.code,
      exitType: exit.type,
      effectiveDate: dateOnlyIso(toDateOnly(exit.effectiveDate)),
    });
    await notificationsService
      .notify({
        template: HrEmployeeTemplates.Exited,
        to: { permission: 'employee.view', scope: 'organization' },
        data: { employeeCode: employee.code, exitType: exit.type },
        entityRef: entityRef(String(employee._id)),
      })
      .catch(() => undefined);
  }

  // ── Rehire (same number, same file — a NEW employment period) ─────────────

  private async applyRehire(
    employee: EmployeeEntity,
    p: Record<string, unknown>,
    action: EmployeeActionDoc,
    changes: EmployeeActionChange[],
    statusChange: (to: 'probation' | 'active') => Promise<void>,
    actorId: string,
  ): Promise<void> {
    if (employee.status !== 'exited') {
      throw new BusinessRuleError('only an exited employee can be rehired');
    }

    let employment: EmploymentDetails;
    if (typeof p['jobOfferId'] === 'string') {
      const offer = await jobOfferService.acceptedOfferById(p['jobOfferId']);
      if (offer === null || offer.acceptedSnapshot === null) {
        throw new BusinessRuleError('rehire requires an accepted job offer');
      }
      const t = offer.acceptedSnapshot.terms;
      employment = {
        jobTitleId: t.jobTitleId,
        departmentId: t.departmentId,
        sectionId: null,
        branchId: t.branchId,
        managerId: t.managerId,
        employmentType: t.employmentType,
        salary: t.salary === null ? null : { amount: t.salary.amount, currency: t.salary.currency },
        // A rehire's figure comes from the accepted offer — negotiated, not defaulted (D-JOB-4).
        salarySource: 'manual',
        allowances: t.allowances.map((a) => ({ name: a.name, amount: a.amount, currency: a.currency })),
        benefits: [...t.benefits],
        probationMonths: t.probationMonths,
        startDate: t.startDate,
      };
      // Link the new recruitment cycle on the SAME employee record.
      changes.push({ field: 'jobOfferId', from: employee.jobOfferId === null ? null : String(employee.jobOfferId), to: String(offer._id) });
      employee.jobOfferId = offer._id;
      employee.offerCode = offer.code;
      employee.applicantId = offer.applicantId;
      employee.applicantCode = offer.applicantCode;
      employee.acceptedOfferRevision = offer.acceptedSnapshot.revisionNumber;
    } else {
      const terms = p['terms'] as {
        jobTitleId: string;
        departmentId: string;
        sectionId?: string | null;
        branchId: string;
        managerId?: string | null;
        employmentType: EmploymentDetails['employmentType'];
        salary?: { amount: number; currency: string } | null;
        allowances?: { name: string; amount: number; currency: string }[];
        benefits?: string[];
        probationMonths: number;
        startDate: string | Date;
      };
      employment = {
        jobTitleId: new Types.ObjectId(terms.jobTitleId),
        departmentId: new Types.ObjectId(terms.departmentId),
        sectionId: terms.sectionId == null ? null : new Types.ObjectId(terms.sectionId),
        branchId: new Types.ObjectId(terms.branchId),
        managerId: terms.managerId == null ? null : new Types.ObjectId(terms.managerId),
        employmentType: terms.employmentType,
        salary: terms.salary == null ? null : { amount: terms.salary.amount, currency: terms.salary.currency },
        // Terms typed into the rehire are somebody's decision, exactly like the offer path above.
        salarySource: 'manual',
        allowances: (terms.allowances ?? []).map((a) => ({ name: a.name, amount: a.amount, currency: a.currency })),
        benefits: [...(terms.benefits ?? [])],
        probationMonths: terms.probationMonths,
        startDate: new Date(terms.startDate),
      };
    }

    // Application-time org validation (F3) + branch coherence.
    const department = await departmentService.getById(String(employment.departmentId));
    if (String(department.branchId) !== String(employment.branchId)) {
      throw new BusinessRuleError('the department does not belong to the target branch');
    }
    const title = await jobTitleService.getById(String(employment.jobTitleId));
    if (title.status !== 'active') {
      throw new BusinessRuleError('the target job title is not active');
    }

    const hiredAt = p['hiringDate'] == null ? new Date() : new Date(String(p['hiringDate']));

    // A rehire keeps the person's original Employee Code, even when they come back into a different
    // branch (ADR-017 — the code is composed once, at the FIRST hire, and frozen). This is the same
    // person returning, not a new hire: they keep their Global Employee Number, so they keep the
    // code that number was issued under. Their `branchId` below records where they are returning to.

    changes.push({ field: 'employment.jobTitleId', from: null, to: String(employment.jobTitleId) });
    // The branch they return to is recorded like a transfer's, so the history can say where they
    // went (the rehire wrote none before), and they work there from the rehire date (O-3).
    if (String(employment.branchId) !== String(employee.branchId)) {
      changes.push({ field: 'branchId', from: String(employee.branchId), to: String(employment.branchId) });
    }
    const movedOnRehire = moveOperatingBranch(employee, String(employment.branchId), rehireMoveDate(hiredAt));
    if (movedOnRehire !== null) {
      changes.push({ field: 'operatingBranchId', from: movedOnRehire.from, to: movedOnRehire.to });
    }
    employee.employment = employment;
    employee.branchId = employment.branchId;
    employee.departmentId = employment.departmentId;
    employee.sectionId = employment.sectionId;
    employee.hiredAt = hiredAt;
    changes.push({ field: 'hiredAt', from: null, to: hiredAt.toISOString() });

    // Reset the lifecycle: probation-first (D1; 0 months ⇒ straight to active).
    employee.exit = null;
    if (employment.probationMonths > 0) {
      const endDate = probationEndOf(hiredAt, employment.probationMonths);
      employee.probation = { endDate, confirmedAt: null, confirmedBy: null, extendedTo: null, failed: false };
      await statusChange('probation');
    } else {
      employee.probation = { endDate: null, confirmedAt: new Date(), confirmedBy: action.by, extendedTo: null, failed: false };
      await statusChange('active');
    }

    // A NEW employment period on the SAME employee number (frozen design §2).
    employee.employmentPeriods.push({ hiredAt, exitedAt: null, exitType: null });

    // Optionally bring the previous login back to life.
    if (p['reactivateLogin'] === true && employee.userId !== null) {
      await this.reactivateLogin(String(employee.userId), changes, actorId);
    }
    // F1 propagation — file + user placement follow the new placement.
    await employeeFileService.syncEmployeeIdentity(String(employee._id), employee.code, String(employee.branchId));
    if (employee.userId !== null) {
      const user = await userService.getById(String(employee.userId));
      await userService.update(
        String(employee.userId),
        {
          organization: {
            branchId: String(employee.branchId),
            departmentId: String(employee.departmentId),
            sectionId: employee.sectionId === null ? null : String(employee.sectionId),
          },
          version: user.__v,
        },
        actorId,
      );
    }

    await emit(HrEmployeeEvents.EmployeeRehired, {
      employeeId: String(employee._id),
      code: employee.code,
    });
    await notificationsService
      .notify({
        template: HrEmployeeTemplates.Rehired,
        to: { permission: 'employee.view', scope: 'organization' },
        data: { employeeCode: employee.code },
        entityRef: entityRef(String(employee._id)),
      })
      .catch(() => undefined);
  }

  // ── Login helpers (D3/D6) ─────────────────────────────────────────────────

  private async suspendLogin(userId: string, changes: EmployeeActionChange[], actorId: string): Promise<void> {
    const user = await userService.getById(userId);
    // §15.5 — an exit disables ACTIVE logins and NEVER-ACTIVATED (invited) ones alike;
    // suspending an invited account also revokes its pending setup link in the same operation.
    if (user.status !== 'active' && user.status !== 'invited') return;
    await userService.changeStatus(userId, { status: 'suspended', version: user.__v }, actorId);
    changes.push({ field: 'user.status', from: user.status, to: 'suspended' });
  }

  private async reactivateLogin(userId: string, changes: EmployeeActionChange[], actorId: string): Promise<void> {
    const user = await userService.getById(userId);
    if (user.status !== 'suspended') return;
    await userService.changeStatus(userId, { status: 'active', version: user.__v }, actorId);
    changes.push({ field: 'user.status', from: 'suspended', to: 'active' });
  }

  /**
   * DEPRECATED status-change alias (kept one release): translates the old PATCH /:id/status
   * shape onto the engine. Exits are refused — they need a typed exit + an explicit
   * rehire-eligibility decision (the exit actions endpoint).
   */
  async statusAlias(
    ctx: AuthContext,
    employeeId: string,
    input: ChangeEmployeeStatus,
    scope: ScopeSelector,
  ): Promise<EmployeeActionDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);
    const base = {
      version: input.version,
      ...(input.effectiveDate === undefined ? {} : { effectiveDate: input.effectiveDate }),
    };
    switch (input.status) {
      case 'suspended':
        return this.createAction(ctx, employeeId, {
          type: 'suspend',
          reason: input.reason ?? '',
          disableLogin: true,
          ...base,
        }, scope);
      case 'onLeave':
        return this.createAction(ctx, employeeId, {
          type: 'leaveStart',
          ...(input.reason === undefined ? {} : { reason: input.reason }),
          ...base,
        }, scope);
      case 'active':
      case 'probation': {
        if (employee.status === 'suspended') {
          return this.createAction(ctx, employeeId, { type: 'reinstate', enableLogin: true, ...base }, scope);
        }
        if (employee.status === 'onLeave') {
          return this.createAction(ctx, employeeId, { type: 'leaveEnd', ...base }, scope);
        }
        throw new BusinessRuleError(`cannot return an employee who is ${employee.status}`);
      }
      case 'exited':
        throw new BusinessRuleError(
          'exits need a typed exit and a rehire-eligibility decision — use POST /:id/actions/exit',
        );
      default:
        throw new BusinessRuleError(`unsupported status: ${input.status}`);
    }
  }

  // ── Leave-module seam (frozen leave design §1.2) ──────────────────────────

  /**
   * Internal entry for the Leave module: drive `leaveStart`/`leaveEnd` attributed to the leave
   * APPROVER (the leave service already authorized the decision — organization scope here).
   * Throws exactly like the HTTP paths; the caller records the outcome instead of rolling the
   * leave back (leave design R5: the absence is a fact, the status is a projection).
   */
  async driveLeaveAction(
    byUserId: string,
    employeeId: string,
    type: 'leaveStart' | 'leaveEnd',
    effectiveDate: Date,
    note: string,
  ): Promise<void> {
    const employee = await employeeRepository.findRawById(employeeId);
    if (employee === null) throw new BusinessRuleError('employee not found');
    // The engine's create path reads ONLY userId from the context (verified invariant).
    const ctx = { userId: byUserId } as AuthContext;
    const scope: ScopeSelector = {
      scope: 'organization',
      userId: byUserId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    const input: EmploymentAction =
      type === 'leaveStart'
        ? { type: 'leaveStart', effectiveDate, note, version: employee.__v }
        : { type: 'leaveEnd', effectiveDate, note, version: employee.__v };
    await this.createEmploymentAction(ctx, employeeId, input, scope, {
      canManageCompensation: false,
    });
  }

  // ── Cancel / list / scheduler ─────────────────────────────────────────────

  /**
   * Cancel a SCHEDULED action before it applies — append-only (status flip), audited.
   * Requires the permission of the ACTION's group (frozen design §6): the action is loaded
   * first to resolve its group, then the employee through that permission's scope.
   */
  async cancel(
    ctx: AuthContext,
    employeeId: string,
    actionId: string,
    input: CancelEmployeeAction,
    grants: ActionGroupGrants,
  ): Promise<EmployeeActionDoc> {
    const action = await employeeActionRepository.getForEmployee(employeeId, actionId);
    const scope = grants[groupPermissionFor(action.type)];
    if (scope === undefined) {
      throw new ForbiddenError("cancelling this action requires its group's permission");
    }
    const employee = await employeeRepository.getById(employeeId, scope);
    if (input.version !== employee.__v) {
      throw new ConflictError('the employee was modified — reload and retry');
    }
    if (action.status !== 'scheduled') {
      throw new BusinessRuleError('only a scheduled action can be cancelled');
    }
    action.status = 'cancelled';
    action.cancelledAt = new Date();
    action.cancelledBy = new Types.ObjectId(ctx.userId);
    if (input.reason !== undefined) action.failureReason = null;
    await action.save();
    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'personnelActionCancelled',
      changes: [
        { field: 'type', old: action.type, new: 'cancelled' },
        { field: 'reason', old: null, new: input.reason ?? null },
      ],
    });
    return action;
  }

  async list(
    employeeId: string,
    query: ListEmployeeActionsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<EmployeeActionDoc>> {
    // Visibility follows the employee itself (branch/department scoping).
    await employeeRepository.getById(employeeId, scope);
    return employeeActionRepository.listForEmployee(employeeId, query);
  }

  /**
   * Upload the document an action will be created WITH (HR3-C).
   *
   * A separate step, and it has to be: an action is immutable once written (§3), so its document
   * cannot be added afterwards — and the file cannot name the action as its owner either, because
   * the action does not exist yet. So the EMPLOYEE owns it, the entity reference is set here
   * rather than taken from the caller, and the returned id is passed to whichever create endpoint
   * the action belongs to.
   *
   * A document uploaded for an action the caller then abandons is left filed against the employee,
   * reachable only by someone who could read the action it was meant for. Same as the leave
   * module's attach-then-submit, and the alternative — deleting on a dialog close we never hear
   * about — would be a promise this cannot keep.
   */
  async attach(
    ctx: AuthContext,
    employeeId: string,
    binary: UploadedBinary,
    scope: ScopeSelector,
  ): Promise<FileDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);
    const categoryId = await resolveEmployeeActionAttachmentsCategoryId();
    return fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: EMPLOYEE_ACTION_ATTACHMENT_ENTITY_TYPE,
        entityId: String(employee._id),
        categoryId,
        displayName: binary.originalName,
        visibility: 'private',
        tags: [],
      },
      binary,
    );
  }

  /**
   * The document must be one THIS employee's, filed for this purpose (HR3-C).
   *
   * Both halves matter. The category stops an arbitrary file id — a payslip, a contract scan —
   * from being stapled to an action; the entity reference stops one employee's document from
   * being filed under another's history. Neither is checkable from the id alone, which is why
   * this reads the row rather than trusting the shape.
   */
  private async resolveAttachment(
    ctx: AuthContext,
    employeeId: string,
    fileId: string,
  ): Promise<Types.ObjectId> {
    const file = await fileService.getById(fileId, undefined, ctx);
    const ref = file.entityRef;
    if (
      ref.moduleId !== 'hr' ||
      ref.entityType !== EMPLOYEE_ACTION_ATTACHMENT_ENTITY_TYPE ||
      ref.entityId !== employeeId
    ) {
      throw new BusinessRuleError(
        'the attachment must be uploaded for this employee through the actions attachment endpoint',
      );
    }
    const categoryId = await resolveEmployeeActionAttachmentsCategoryId();
    if (String(file.categoryId) !== categoryId) {
      throw new BusinessRuleError('the attachment is not a personnel-action document');
    }
    return file._id as Types.ObjectId;
  }

  /**
   * The overlap warning (C1) — what an action of this type would meet if created now.
   *
   * READ-ONLY, AND DELIBERATELY NOT A GATE. `createAction` is unchanged: two actions writing one
   * field is legal and stays legal, applied in strict effective-date order. This only lets the
   * person about to add the second one see the first, which is the difference between a
   * deliberate second raise and an accidental one.
   *
   * Nothing is disclosed that `list` does not already disclose to the same permission — these
   * are the same scheduled actions, minus their payloads.
   */
  async overlapsFor(
    employeeId: string,
    type: EmployeeActionType,
    scope: ScopeSelector,
  ): Promise<ActionOverlapDto[]> {
    await employeeRepository.getById(employeeId, scope);
    const scheduled = await employeeActionRepository.findScheduled(employeeId);
    return scheduled.flatMap((action) => {
      const fields = overlappingFields(type, action.type);
      return fields.length === 0
        ? []
        : [
            {
              actionId: String(action._id),
              type: action.type,
              effectiveDate: action.effectiveDate.toISOString(),
              fields,
            },
          ];
    });
  }

  /**
   * Scheduler entry: apply due scheduled actions strictly in (effectiveDate, seq) order per
   * employee. Failures are recorded (`failed` + notification), never retried silently.
   */
  async applyDueScheduled(asOf: Date = new Date()): Promise<number> {
    const due = await employeeActionRepository.findDueScheduled(asOf);
    let applied = 0;
    for (const action of due) {
      await this.apply(action, { rethrow: false });
      const fresh = await EmployeeActionModel.findById(action._id);
      if (fresh?.status === 'applied') {
        applied += 1;
        await this.notifyScheduledOutcome(fresh, HrEmployeeTemplates.ScheduledActionApplied, null);
      }
    }
    return applied;
  }

  private async notifyScheduledOutcome(
    action: EmployeeActionDoc,
    template: string,
    failure: string | null,
  ): Promise<void> {
    const recipients = new Set<string>();
    if (action.by !== null) recipients.add(String(action.by));
    if (recipients.size === 0) return;
    await notificationsService
      .notify({
        template,
        to: { userIds: [...recipients] },
        data: {
          employeeCode: action.employeeCode,
          type: action.type,
          ...(failure === null ? {} : { failure }),
        },
        entityRef: entityRef(String(action.employeeId)),
      })
      .catch(() => undefined);
  }
}

export const employeeActionService = new EmployeeActionService();
