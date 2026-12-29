// The Leave Request engine (frozen design §3). Submission freezes the day count (R7) and
// reserves atomically through the balance gate (R1) with an insert-then-recheck for overlap
// (R2/C6). Approval is a relationship-or-permission decision on the CURRENT manager (R9/R9b),
// applied as a status-conditional update (R3), with synchronous catch-up transitions for late
// approvals and backdated leave (R4). Status drives NEVER roll the leave back (R5) — the absence is a fact, the employee status a projection.
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HrLeaveEvents,
  HrLeaveSettingKeys,
  HrLeaveTemplates,
  LEAVE_PENDING_STATUSES,
  ListUsersQuerySchema,
  MAX_PAGE_SIZE,
  type AnswerLeaveSubstitute,
  type AssignLeaveSubstitute,
  type AuditChange,
  type CancelLeaveRequest,
  type CreateLeaveRequest,
  type DecideLeaveRequest,
  type HandLeaveToManager,
  type LeaveEligibilityDto,
  type LeaveRecordedBy,
  type LeaveRequestViewerDto,
  type LeaveRuleViolationDto,
  type LeaveSubstituteCandidateDto,
  type ListLeaveRequestsQuery,
  type LocalizedString,
  type Paginated,
  type ApprovalTrailDto,
  type ReturnLeaveRequest,
  type UnreconciledLeaveDto,
  leaveTypeNamesSubstitute,
} from '@ecms/contracts';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { logger } from '../../../../infrastructure/logging/logger';
import { notificationsService } from '../../../../platform/notifications';
import {
  approvalService,
  pinOf,
  readApprovalPin,
  registerApprovalRequestType,
  type ApprovalChainPin,
  type ApprovalSubject,
  type Unit,
} from '../../../../platform/approvals';
import { departmentRepository } from '../../../../platform/organization/departments/department.repository';
import { settingsService } from '../../../../platform/settings';
import { fileService, type FileDoc, type UploadedBinary } from '../../../../platform/files';
import { userService, type UserDoc } from '../../../../platform/users';
import { employeeRepository, type EmployeeDoc } from '../../employee-management/employees';
import { employeeActionRepository, employeeActionService } from '../../employee-management/employee-actions';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  leaveYearEnd,
  leaveYearOf,
  leaveYearStart,
  toDateOnly,
} from '../../shared/business-date';
import { workCalendarService } from '../../work-calendar';
import { leaveTypeService, type LeaveTypeDoc } from '../leave-types';
import { leaveSubstituteDepartmentService } from '../leave-substitutes';
import {
  leaveBalanceService,
  serviceMonthsOf,
  type YearPortion,
} from '../leave-balances';
import { loadLeaveDeciders, type LeaveDeciders } from './leave-deciders';
import { resolveLeaveAttachmentsCategoryId } from './leave-request.files';
import {
  LeaveRequestModel,
  type LeaveRequestDoc,
  type LeaveRequestEntity,
  type LeaveSubstitute,
} from './leave-request.model';
import { leaveRequestRepository } from './leave-request.repository';
import {
  canHandToManager,
  initialStatusFor,
  statusAfterChainDecision,
} from './leave-request.routing';
import {
  awaitsSubstitute,
  coversLeave,
  missingSubstitute,
  namedSubstitute,
  substituteCandidates,
  substituteLabel,
} from './leave-request.substitute';
import {
  genderAllows,
  officerLeaveTypeProblem,
} from './officer-leave-types';

const ORG_SUBJECT = { userId: null, branchId: null };

/**
 * The refusal of a request that breaks rules. The message names them for the log, as it always
 * has; the details name each one again so a client words it in its reader's language
 * (`leave.rule.<rule>`), which the status officer's dialog does (status officers design §4.6).
 */
const violationsRefusal = (blocking: LeaveRuleViolationDto[]): BusinessRuleError =>
  new BusinessRuleError(
    `leave request violates: ${blocking.map((x) => x.rule).join(', ')}`,
    ErrorCodes.BUSINESS_RULE_VIOLATION,
    blocking.map((x) => ({ code: x.rule, message: x.detail ?? x.rule })),
  );

/** The request no longer takes a substitute, or this colleague's answer: it moved, or never did. */
const substituteClosed = (detail: string): BusinessRuleError =>
  violationsRefusal([{ rule: 'substituteClosed', severity: 'hard', detail }]);

/**
 * The engine's name for this kind of request, and the keys a chain may be built from.
 *
 * Declared here rather than in the platform because the platform must not know what a leave
 * request is — the same reason the permission registry works this way. `leave.approve` is the key
 * every rung of a leave chain names; what CHANGES from rung to rung is the level it is held at:
 * «مدير حركة الفرع» holds it over one unit, «مدير عام الحركة» over that department everywhere,
 * «الموارد البشرية» company-wide. One key, three desks, no titles anywhere.
 */
export const LEAVE_REQUEST_TYPE = 'hr.leave';
registerApprovalRequestType({
  key: LEAVE_REQUEST_TYPE,
  moduleId: 'hr',
  name: { ar: 'طلبات الإجازة', en: 'Leave requests' },
  permissionKeys: ['leave.approve'],
});
const requestRef = (id: string) => ({ moduleId: 'hr', entityType: 'leaveRequest', entityId: id });

const HR_DESK = { permission: 'leave.approve', scope: 'organization' } as const;

/** C7: whether this caller is the employee the leave is for, who decides nothing on it. */
const isOwnLeave = (employee: EmployeeDoc, ctx: AuthContext): boolean =>
  employee.userId !== null && String(employee.userId) === ctx.userId;

/** Whom a notice for the employee's manager goes to: everybody who decides for them now, else HR. */
const managersOrHr = (
  deciders: LeaveDeciders,
  employee: EmployeeDoc | null,
): { userIds: string[] } | typeof HR_DESK => {
  const userIds = employee === null ? [] : deciders.of(employee);
  return userIds.length > 0 ? { userIds } : HR_DESK;
};

/** The same, for a notice about something already done: it never fails what it reports. */
const managersOrHrNow = async (
  employee: EmployeeDoc,
): Promise<{ userIds: string[] } | typeof HR_DESK> => {
  try {
    return managersOrHr(await loadLeaveDeciders(), employee);
  } catch (err) {
    logger.warn({ err, employeeId: String(employee._id) }, 'the managers to tell were not read');
    return HR_DESK;
  }
};

/** Every account, for a read of accounts already chosen by id. */
const EVERYWHERE: ScopeSelector = {
  scope: 'organization',
  userId: '',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/** Those of `userIds` who can sign in now: a request handed to anybody else would wait unseen. */
const activeAccounts = async (userIds: readonly string[]): Promise<UserDoc[]> => {
  if (userIds.length === 0) return [];
  const page = await userService.list(
    ListUsersQuerySchema.parse({ page: 1, pageSize: 100, status: 'active' }),
    EVERYWHERE,
    userIds,
  );
  return page.items;
};

const accountName = ({ profile }: Pick<UserDoc, 'profile'>): LocalizedString => ({
  ar: `${profile.firstName.ar} ${profile.lastName.ar}`.trim(),
  en: `${profile.firstName.en} ${profile.lastName.en}`.trim(),
});

/** What a notice about the substitute points at: acting on it opens the request (`notificationTargetPath`). */
const substituteRef = (id: string) => ({ ...requestRef(id), entityType: 'leaveSubstitute' });

/** What the notice of a colleague released points at: no page, as they can open the request no longer. */
const releasedRef = (id: string) => ({ ...requestRef(id), entityType: 'leaveSubstituteReleased' });

/** A notice about a request: its template, what it says besides the request's own facts, and what it opens. */
interface LeaveNotice {
  template: string;
  data?: Record<string, string>;
  entityRef?: ReturnType<typeof requestRef>;
}

/** Files are read whole by entity: the files collection carries no scope of its own. */
const filesUnscoped = (ctx: AuthContext): ScopeSelector => ({
  scope: 'organization',
  userId: ctx.userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

/** Caller capabilities computed by the controller from effective permissions (R9). */
export interface LeaveCallerFlags {
  hasApprove: boolean;
  approveScope: ScopeSelector | null;
  canCancelApproved: boolean;
}

interface LeaveSpan {
  start: Date;
  end: Date;
  halfDayStart: boolean;
  halfDayEnd: boolean;
}
type YearSlice = Omit<YearPortion, 'days'>;

/** A span cut where one leave year gives way to the next (L12). */
const slicesOf = (span: LeaveSpan): YearSlice[] => {
  const slices: YearSlice[] = [];
  for (let year = leaveYearOf(span.start); year <= leaveYearOf(span.end); year += 1) {
    slices.push({
      year,
      from: year === leaveYearOf(span.start) ? span.start : leaveYearStart(year),
      to: year === leaveYearOf(span.end) ? span.end : leaveYearEnd(year),
    });
  }
  return slices;
};

class LeaveRequestService {
  // ── Resolution helpers ────────────────────────────────────────────────────

  /** The caller's own employee record (self-service; C1-R single-target shape). */
  async ownEmployee(ctx: AuthContext): Promise<EmployeeDoc> {
    const employee = await employeeRepository.findByUserIdSystem(ctx.userId);
    if (employee === null) {
      throw new BusinessRuleError('your account is not linked to an employee record');
    }
    return employee;
  }

  /**
   * Where a request sits, in the two coordinates a chain is written against.
   *
   * The DEPARTMENT is the company-wide one (ADR-031), not this branch's copy, because a chain
   * written for «الحركة» must answer for الحركة in every branch — that is the whole point of
   * configuring it once. The branch copy travels too, because a grant written before the catalog
   * existed names it directly.
   */
  private async unitOf(employee: EmployeeDoc): Promise<Unit> {
    const departmentId = employee.departmentId === null ? null : String(employee.departmentId);
    const department =
      departmentId === null ? null : await departmentRepository.findById(departmentId);
    return {
      branchId: employee.branchId === null ? null : String(employee.branchId),
      departmentCatalogId:
        department?.catalogId == null ? null : String(department.catalogId),
      departmentId,
    };
  }

  /**
   * What the engine is told about one request on a chain, wherever leave asks it something: the
   * trail it has written, and the chain it was submitted on.
   *
   * One helper for the decision, the trail and the notice, because a request read against its pin
   * in one place and against the current chain in another would be decided on rungs its own trail
   * does not show. A request submitted before leave pinned has no pin, and is read live (ADR-041
   * decision 10).
   */
  private subjectOf(request: LeaveRequestDoc, unit: Unit): ApprovalSubject {
    return {
      requestType: LEAVE_REQUEST_TYPE,
      unit,
      decisions: request.approvalSteps.map((entry) => ({
        stepIndex: entry.stepIndex,
        outcome: entry.outcome,
        deciderUserId: entry.deciderUserId === null ? null : String(entry.deciderUserId),
        decidedAt: entry.decidedAt,
        comment: entry.comment,
        overriddenWith: entry.overriddenWith,
      })),
      pin: readApprovalPin(request),
    };
  }

  /** Whether this login decides the employee's requests NOW: the manager may have changed since. */
  private async isSubjectManager(employee: EmployeeDoc, userId: string): Promise<boolean> {
    return (await loadLeaveDeciders()).of(employee).includes(userId);
  }

  /** The leave days in each slice of a span; its half days fall on its own first and last day. */
  private async counted(
    type: LeaveTypeDoc,
    span: LeaveSpan,
    slices: YearSlice[],
  ): Promise<YearPortion[]> {
    const portions: YearPortion[] = [];
    for (const { year, from, to } of slices) {
      const days = await workCalendarService.countLeaveDays({
        from,
        to,
        countingMode: type.countingMode,
        halfDayStart: span.halfDayStart && from.getTime() === span.start.getTime(),
        halfDayEnd: span.halfDayEnd && to.getTime() === span.end.getTime(),
      });
      portions.push({ year, days, from, to });
    }
    return portions;
  }

  /**
   * What a new request takes, and from which leave year's balance: each day from its own year's.
   *
   * A day of a year already closed is the exception (L12). The close moved what was left to the
   * next year, so a request filed on 28 December for the 20th finds nothing in its own year, and is
   * taken from the current one, where those days now are. A closed year never goes below zero:
   * nothing would bring it back.
   */
  private async portionsFor(
    employee: EmployeeDoc,
    type: LeaveTypeDoc,
    span: LeaveSpan,
  ): Promise<YearPortion[]> {
    const portions = await this.counted(type, span, slicesOf(span));
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    if (balanceTypeId === null) return portions;

    const currentYear = leaveYearOf(cairoToday());
    const drawn: YearPortion[] = [];
    for (const portion of portions) {
      let { year } = portion;
      if (year < currentYear) {
        const left = await leaveBalanceService.availableFor(String(employee._id), balanceTypeId, year);
        if (left < portion.days) year = currentYear;
      }
      // One portion a year: the ledger holds one reservation of a request in each.
      const last = drawn[drawn.length - 1];
      if (last?.year === year) {
        last.days += portion.days;
        last.to = portion.to;
      } else {
        drawn.push({ ...portion, year });
      }
    }
    return drawn;
  }

  /**
   * What a filed request takes, over `span` (its own, or up to an early return): from the years its
   * days were reserved in, whatever the leave year has become since. A type without a balance
   * reserves nothing, so its days fall in the leave years its dates do.
   */
  private async portionsFiled(
    requestId: string,
    type: LeaveTypeDoc,
    span: LeaveSpan,
  ): Promise<YearPortion[]> {
    const reserved = await leaveBalanceService.reservedSpansOf(requestId);
    const slices = (reserved.length > 0 ? reserved : slicesOf(span))
      .filter((slice) => slice.from.getTime() <= span.end.getTime())
      .map((slice) => (slice.to.getTime() > span.end.getTime() ? { ...slice, to: span.end } : slice));
    return this.counted(type, span, slices);
  }

  // ── Validation (shared by submit + the eligibility preflight) ─────────────

  private async validate(
    employee: EmployeeDoc,
    type: LeaveTypeDoc,
    span: LeaveSpan,
    portions: YearPortion[],
    excludeRequestId?: string,
  ): Promise<LeaveRuleViolationDto[]> {
    const v: LeaveRuleViolationDto[] = [];
    const days = portions.reduce((sum, p) => sum + p.days, 0);
    const push = (rule: string, severity: 'hard' | 'soft', detail: string | null = null): void => {
      v.push({ rule, severity, detail });
    };

    if (employee.status === 'exited') push('employed', 'hard', 'employee has exited');
    if (employee.status === 'suspended') push('notSuspended', 'hard', 'employee is suspended');
    // A past period is filed like any other (L13), back to the day the employee was hired.
    if (span.start.getTime() < toDateOnly(employee.hiredAt).getTime()) {
      push('beforeHire', 'hard', 'starts before the hire date');
    }
    if (employee.status === 'probation' && !type.allowedDuringProbation) {
      push('probation', 'hard', 'not allowed during probation');
    }
    if (!genderAllows(type.gender, employee.personal.gender)) {
      push('gender', 'hard', `restricted to ${String(type.gender)}`);
    }
    const acrossPeriods = await settingsService.resolve<boolean>(
      HrLeaveSettingKeys.ServiceAcrossPeriods,
      ORG_SUBJECT,
    );
    if (type.minServiceMonths > 0) {
      const months = serviceMonthsOf(employee, span.start, acrossPeriods);
      if (months < type.minServiceMonths) {
        push('minService', 'hard', `${String(type.minServiceMonths)} service months required`);
      }
    }
    if (type.maxPerService !== null) {
      const occasions = await leaveRequestRepository.countOccasions(
        String(employee._id),
        String(type._id),
      );
      if (occasions >= type.maxPerService) {
        push('maxPerService', 'hard', `allowed ${String(type.maxPerService)} time(s) per service`);
      }
    }
    if ((span.halfDayStart || span.halfDayEnd) && !type.allowHalfDay) {
      push('halfDay', 'hard', 'this type does not allow half-days');
    }
    if (type.maxConsecutiveDays !== null && days > type.maxConsecutiveDays) {
      push('maxConsecutive', 'hard', `at most ${String(type.maxConsecutiveDays)} consecutive day(s)`);
    }
    // Pending-exit rule mirrored from the actions engine: no leave crossing a scheduled exit.
    const scheduledExit = await employeeActionRepository.findScheduledExit(String(employee._id));
    if (scheduledExit !== null && span.end.getTime() >= toDateOnly(scheduledExit.effectiveDate).getTime()) {
      push('pendingExit', 'hard', 'the span crosses a scheduled exit');
    }
    const overlapping = await leaveRequestRepository.findOverlapping(
      String(employee._id),
      span.start,
      span.end,
      excludeRequestId,
    );
    if (overlapping.length > 0) push('overlap', 'hard', 'overlaps an existing request');
    if (days <= 0) push('countableDays', 'hard', 'the span contains no countable days');

    // Balance visibility (the atomic gate decides authoritatively at reservation).
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    if (balanceTypeId !== null && days > 0) {
      for (const portion of portions) {
        const available = await leaveBalanceService.availableFor(
          String(employee._id),
          balanceTypeId,
          portion.year,
        );
        if (available - portion.days >= -type.negativeCapDays) continue;
        // A leave year's balance is granted on its first day, 25 December (L12), so until then its
        // days are refused for that reason and not as a balance that ran out.
        if (portion.year > leaveYearOf(cairoToday())) push('yearNotOpen', 'hard');
        else push('balance', 'hard', `insufficient balance in ${String(portion.year)}`);
      }
    }
    return v;
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  async submit(
    ctx: AuthContext,
    input: CreateLeaveRequest,
    opts: { onBehalf: boolean },
  ): Promise<LeaveRequestDoc> {
    const employee =
      input.employeeId === undefined
        ? await this.ownEmployee(ctx)
        : await employeeRepository.findById(input.employeeId);
    if (employee === null) throw new NotFoundError('employee not found');
    if (input.employeeId !== undefined && !opts.onBehalf) {
      throw new ForbiddenError('filing for another employee requires leave.requestForOthers');
    }
    const type = await leaveTypeService.getRequestableById(input.typeId);
    const span = {
      start: toDateOnly(input.startDate),
      end: toDateOnly(input.endDate),
      halfDayStart: input.halfDayStart,
      halfDayEnd: input.halfDayEnd,
    };
    const portions = await this.portionsFor(employee, type, span);

    const violations = await this.validate(employee, type, span, portions);
    const hard = violations.filter((x) => x.severity === 'hard');
    // L8: soft rules block self-service; HR on-behalf overrides them (never hard rules).
    const blocking = opts.onBehalf ? hard : violations;
    if (blocking.length > 0) throw violationsRefusal(blocking);

    // Which path runs this request is chosen ONCE, here. It is the chain only when a rung of it is
    // staffed. A chain nobody holds takes the manager and HR path, as no chain does: on the chain
    // the request would wait, and nobody who could decide it would be told (leave design §16,
    // PXQ-1).
    // A request on that path finishes on it even if somebody staffs the chain or writes one
    // tomorrow. Two moves come later, each one way: a request on the chain whose remaining rungs
    // nobody holds goes to HR's step and keeps its trail (`decideOnChain`), and HR may hand one that
    // had no manager to the manager there is by then (`handToManager`).
    //
    // A request on the chain keeps that chain's shape because the create below pins it: the chain's
    // row and rungs are written in the same create that stamps `pendingApproval`, and the engine
    // decides the request on them whatever is done to the row afterwards (ADR-041 decision 4).
    // Without the pin an edit would lay the decisions already taken over other rungs. A request
    // routed off a chain nobody staffs stores no pin, so the pin keeps meaning the chain a request
    // ran on.
    //
    // And the engine takes over only where a chain was actually configured for this employee's
    // place. That is what makes this change migrate nothing: until an administrator writes a
    // chain, every leave request behaves exactly as it did yesterday.
    const unit = await this.unitOf(employee);
    const substitute = await this.substituteOnFiling({
      employee,
      type,
      span,
      departmentCatalogId: unit.departmentCatalogId,
      chosenId: input.substituteEmployeeId,
      onBehalf: opts.onBehalf,
    });
    const chain = await approvalService.chainFor(LEAVE_REQUEST_TYPE, unit);
    const deciders = await loadLeaveDeciders();
    const initialStatus = initialStatusFor(chain.status, deciders.of(employee).length > 0);
    const pin = initialStatus === 'pendingApproval' ? pinOf(chain) : null;
    const doc = await this.insertReserved({
      byUserId: ctx.userId,
      employee,
      type,
      ...span,
      portions,
      reason: input.reason ?? null,
      status: initialStatus,
      pin,
      recordedBy: null,
      substitute,
    });
    await this.recordFiled(doc, employee, type, [
      // The chain that applied and that nobody staffs, so a reader of the row sees why the
      // request took the manager and HR path (leave design §16.2 item 5).
      ...(chain.status === 'unstaffed'
        ? [{ field: 'unstaffedChain', old: null, new: chain.workflowId }]
        : []),
      ...(substitute === null
        ? []
        : [{ field: 'substitute', old: null, new: substituteLabel(substitute) }]),
    ]);
    await this.notifyPendingApprover(doc, employee);
    await this.notifySubstitute(doc, HrLeaveTemplates.SubstituteRequested);
    return doc;
  }

  // ── The substitute, «البديل» (leave design §17) ───────────────────────────

  /** Whether HR asks this employee to name a substitute on this leave. */
  private async asksForSubstitute(
    employee: EmployeeDoc,
    type: LeaveTypeDoc,
    departmentCatalogId: string | null,
  ): Promise<boolean> {
    return (
      leaveTypeNamesSubstitute(type) &&
      (await leaveSubstituteDepartmentService.asks(
        departmentCatalogId,
        String(employee.employment.jobTitleId),
      ))
    );
  }

  /**
   * The substitute a new request carries, or null when HR asks this employee for none; a name sent
   * then is left out, as when HR took the department off while the form was open. The employee names
   * one whenever a colleague is available. HR filing for them may leave it to the manager.
   */
  private async substituteOnFiling(p: {
    employee: EmployeeDoc;
    type: LeaveTypeDoc;
    span: LeaveSpan;
    departmentCatalogId: string | null;
    chosenId: string | undefined;
    onBehalf: boolean;
  }): Promise<LeaveSubstitute | null> {
    if (!(await this.asksForSubstitute(p.employee, p.type, p.departmentCatalogId))) return null;
    const candidates = await substituteCandidates(p.employee, p.span, 'department');
    if (p.chosenId !== undefined) {
      return namedSubstitute(this.candidateIn(candidates, p.chosenId), 'pending');
    }
    if (candidates.length > 0 && !p.onBehalf) {
      throw violationsRefusal([
        { rule: 'substituteRequired', severity: 'hard', detail: 'choose who covers' },
      ]);
    }
    return missingSubstitute();
  }

  private candidateIn(
    candidates: readonly LeaveSubstituteCandidateDto[],
    employeeId: string,
  ): LeaveSubstituteCandidateDto {
    const chosen = candidates.find((c) => c.employeeId === employeeId.toLowerCase());
    if (chosen === undefined) {
      throw violationsRefusal([
        {
          rule: 'substituteUnavailable',
          severity: 'hard',
          detail: 'not an available colleague',
        },
      ]);
    }
    return chosen;
  }

  private isPending(request: LeaveRequestDoc): boolean {
    return (LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status);
  }

  /** Whether this caller is the colleague named on the request. */
  private async isSubstitute(request: LeaveRequestDoc, ctx: AuthContext): Promise<boolean> {
    const named = request.substitute?.employeeId ?? null;
    if (named === null) return false;
    const own = await employeeRepository.findByUserIdSystem(ctx.userId);
    return own !== null && String(own._id) === String(named);
  }

  /**
   * Whether this caller may name the substitute, or another one: whoever may decide the request
   * now, and the employee's manager at every step of it («المدير نفسه يعين أو يغير البديل»). Never
   * the employee (C7), whose own choice was made on filing.
   */
  private async mayAssignSubstitute(
    request: LeaveRequestDoc,
    employee: EmployeeDoc,
    ctx: AuthContext,
    flags: LeaveCallerFlags,
  ): Promise<boolean> {
    if (request.substitute == null || !this.isPending(request)) return false;
    if (isOwnLeave(employee, ctx)) return false;
    if (await this.isSubjectManager(employee, ctx.userId)) return true;
    if (await this.approveCoversEmployee(employee, flags)) return true;
    if (request.status !== 'pendingApproval') return false;
    return (await this.trailFor(request, ctx))?.viewerMayDecide === true;
  }

  /** The pending request this caller may name a substitute on, or the refusal. */
  private async substituteTarget(
    ctx: AuthContext,
    id: string,
    flags: LeaveCallerFlags,
  ): Promise<{
    request: LeaveRequestEntity;
    employee: EmployeeDoc;
    substitute: LeaveSubstitute;
  }> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');
    const { substitute } = request;
    if (substitute == null || !this.isPending(request)) {
      throw substituteClosed('a substitute is named only on a pending request that asks for one');
    }
    if (!(await this.mayAssignSubstitute(request, employee, ctx, flags))) {
      throw new ForbiddenError('only the manager or an approver names the substitute');
    }
    return { request, employee, substitute };
  }

  /** The colleagues the manager may name on this request, from the employee's whole branch. */
  async substituteCandidatesFor(
    ctx: AuthContext,
    id: string,
    flags: LeaveCallerFlags,
  ): Promise<LeaveSubstituteCandidateDto[]> {
    const { request, employee } = await this.substituteTarget(ctx, id, flags);
    return substituteCandidates(employee, this.spanOf(request), 'branch');
  }

  /** The manager names the substitute, who then has nothing to answer. */
  async assignSubstitute(
    ctx: AuthContext,
    id: string,
    input: AssignLeaveSubstitute,
    flags: LeaveCallerFlags,
  ): Promise<void> {
    const target = await this.substituteTarget(ctx, id, flags);
    const { request, employee, substitute: before } = target;
    if (input.version !== request.__v || input.state !== before.state) {
      throw new StaleDocumentError();
    }
    const chosen = this.candidateIn(
      await substituteCandidates(employee, this.spanOf(request), 'branch'),
      input.employeeId,
    );
    const samePerson = String(before.employeeId) === chosen.employeeId;
    if (samePerson && (before.state === 'accepted' || before.state === 'assigned')) return;

    const updated = await LeaveRequestModel.findOneAndUpdate(
      {
        _id: request._id,
        status: request.status,
        __v: input.version,
        // An answer leaves the version as it was, so one given since the read above is caught here.
        'substitute.state': before.state,
        isDeleted: false,
      },
      { $set: { substitute: namedSubstitute(chosen, 'assigned') }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new StaleDocumentError();

    await auditService.record({
      entityRef: requestRef(id),
      action: 'update',
      changes: [
        {
          field: 'substitute',
          old: substituteLabel(before),
          new: substituteLabel(updated.substitute),
        },
      ],
    });
    if (!samePerson) {
      await this.notifySubstitute(request, HrLeaveTemplates.SubstituteReleased);
    }
    await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteAssigned);
  }

  /**
   * The colleague's own answer. A refusal leaves the request waiting, for the manager to name another.
   * It does not move the request's version: no answer holds the decision back, so a manager reading
   * the request while the colleague answers approves it from the page they have open.
   */
  async answerSubstitute(
    ctx: AuthContext,
    id: string,
    input: AnswerLeaveSubstitute,
  ): Promise<void> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null || !(await this.isSubstitute(request, ctx))) {
      throw new NotFoundError('leave request not found');
    }
    if (!awaitsSubstitute(request)) {
      throw substituteClosed('this request no longer waits for your answer');
    }
    const state = input.accept ? 'accepted' : 'declined';
    const updated = await LeaveRequestModel.findOneAndUpdate(
      {
        _id: request._id,
        status: { $in: [...LEAVE_PENDING_STATUSES] },
        'substitute.employeeId': request.substitute?.employeeId ?? null,
        'substitute.state': 'pending',
        isDeleted: false,
      },
      {
        $set: {
          'substitute.state': state,
          'substitute.comment': input.comment ?? null,
          'substitute.answeredAt': new Date(),
        },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new StaleDocumentError();

    await auditService.record({
      entityRef: requestRef(id),
      action: 'update',
      changes: [
        {
          field: 'substitute',
          old: substituteLabel(request.substitute),
          new: substituteLabel(updated.substitute),
        },
      ],
    });
    if (input.accept) return;
    // Told to whoever names the next one, and to the employee, whose choice it was.
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) return;
    const notice = {
      template: HrLeaveTemplates.SubstituteDeclined,
      data: { substituteName: updated.substitute?.employeeName ?? '' },
      entityRef: substituteRef(id),
    };
    await this.notifyPendingApprover(updated, employee, notice);
    await this.notifyEmployee(updated, employee, notice);
  }

  /** The pending requests that wait for this caller's answer. */
  async substituteAsks(ctx: AuthContext): Promise<LeaveRequestDoc[]> {
    const own = await employeeRepository.findByUserIdSystem(ctx.userId);
    return own === null ? [] : leaveRequestRepository.findAwaitingSubstitute(String(own._id));
  }

  /** A notice to the colleague who is expected to cover; none when nobody is, or they refused. */
  private async notifySubstitute(doc: LeaveRequestDoc, template: string): Promise<void> {
    if (!coversLeave(doc.substitute)) return;
    const colleague = await employeeRepository.findById(String(doc.substitute?.employeeId));
    if (colleague?.userId == null) return;
    await notificationsService
      .notify({
        template,
        to: { userIds: [String(colleague.userId)] },
        data: {
          employeeCode: doc.employeeCode,
          employeeName: doc.employeeName,
          startDate: dateOnlyIso(doc.startDate),
          endDate: dateOnlyIso(doc.endDate),
        },
        // Somebody replaced can open the request no longer, so theirs is read in the inbox.
        entityRef:
          template === HrLeaveTemplates.SubstituteReleased
            ? releasedRef(String(doc._id))
            : substituteRef(String(doc._id)),
      })
      .catch(() => undefined);
  }

  /**
   * The insert, the atomic reservation (R1) and the post-insert recheck (R2/C6) of a new request,
   * shared by `submit` and `recordOnBehalf` so the two paths reserve, and lose a race, alike. The
   * caller has chosen the status and the chain pin.
   */
  private async insertReserved(p: {
    byUserId: string;
    employee: EmployeeDoc;
    type: LeaveTypeDoc;
    start: Date;
    end: Date;
    halfDayStart: boolean;
    halfDayEnd: boolean;
    portions: YearPortion[];
    reason: string | null;
    status: (typeof LEAVE_PENDING_STATUSES)[number];
    pin: ApprovalChainPin | null;
    recordedBy: LeaveRecordedBy | null;
    substitute: LeaveSubstitute | null;
  }): Promise<LeaveRequestDoc> {
    const { employee, type, start, end, portions, pin } = p;
    const doc = await leaveRequestRepository.create(
      {
        ...(pin === null
          ? {}
          : {
              approvalWorkflowId: new Types.ObjectId(pin.workflowId),
              approvalChainShape: [...pin.steps],
            }),
        employeeId: employee._id,
        employeeUserId: employee.userId,
        employeeCode: employee.code,
        employeeName: employee.personal.fullNameAr,
        branchId: employee.branchId ?? null,
        departmentId: employee.departmentId ?? null,
        sectionId: employee.sectionId ?? null,
        typeId: type._id,
        typeCode: type.code,
        status: p.status,
        startDate: start,
        endDate: end,
        halfDayStart: p.halfDayStart,
        halfDayEnd: p.halfDayEnd,
        days: portions.reduce((sum, portion) => sum + portion.days, 0),
        reason: p.reason,
        recordedBy: p.recordedBy,
        substitute: p.substitute,
      },
      { by: p.byUserId },
    );

    // Atomic reservation (R1) — a stillborn request is hard-deleted, it never existed publicly.
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    try {
      await leaveBalanceService.reserveForRequest({
        employeeId: String(employee._id),
        typeId: String(type._id),
        balanceTypeId,
        negativeCapDays: type.negativeCapDays,
        portions,
        requestId: String(doc._id),
        by: p.byUserId,
      });
    } catch (error) {
      await LeaveRequestModel.deleteOne({ _id: doc._id }).exec();
      // The gate refuses only a shortfall. It names the rule `validate` names when it sees the
      // shortfall first, so a client words the two alike.
      if (error instanceof BusinessRuleError) {
        throw new BusinessRuleError(error.message, error.code, [
          { code: 'balance', message: error.message },
        ]);
      }
      throw error;
    }

    // Post-insert recheck (R2/C6): the overlap re-runs after the write, and the deterministic
    // loser self-rejects and releases.
    const conflicts = await leaveRequestRepository.findOverlapping(
      String(employee._id),
      start,
      end,
      String(doc._id),
    );
    if (conflicts.some((c) => String(c._id) < String(doc._id))) {
      await leaveBalanceService.releaseForRequest({
        employeeId: String(employee._id),
        typeId: String(type._id),
        balanceTypeId,
        portions,
        requestId: String(doc._id),
        by: p.byUserId,
        note: 'conflicting concurrent request',
      });
      await LeaveRequestModel.updateOne(
        { _id: doc._id },
        { $set: { status: 'rejected', cancelReason: 'conflicting concurrent request' } },
      ).exec();
      throw new ConflictError('a conflicting request was filed concurrently');
    }
    return doc;
  }

  /** The audit row and `hr.leave.requested` of a request just filed, on either path. */
  private async recordFiled(
    doc: LeaveRequestDoc,
    employee: EmployeeDoc,
    type: LeaveTypeDoc,
    extra: AuditChange[],
  ): Promise<void> {
    await auditService.record({
      entityRef: requestRef(String(doc._id)),
      action: 'leaveRequest',
      changes: [
        { field: 'type', old: null, new: type.code },
        {
          field: 'span',
          old: null,
          new: `${dateOnlyIso(doc.startDate)}..${dateOnlyIso(doc.endDate)} (${String(doc.days)}d)`,
        },
        { field: 'employee', old: null, new: employee.code },
        ...extra,
      ],
    });
    await emit(HrLeaveEvents.Requested, {
      requestId: String(doc._id),
      employeeId: String(employee._id),
      code: employee.code,
      typeId: String(type._id),
      startDate: doc.startDate,
      endDate: doc.endDate,
    });
  }

  /** Tells whoever decides the request now that it waits on them, or something else about it. */
  private async notifyPendingApprover(
    doc: LeaveRequestDoc,
    employee: EmployeeDoc,
    notice: LeaveNotice = { template: HrLeaveTemplates.RequestSubmitted },
  ): Promise<void> {
    const data = {
      employeeCode: doc.employeeCode,
      employeeName: doc.employeeName,
      typeCode: doc.typeCode,
      startDate: dateOnlyIso(doc.startDate),
      days: String(doc.days),
      ...notice.data,
    };
    // A request on the engine is told to the rung it is actually waiting on. Falling through to
    // the company-wide branch below would mail every HR account about a request sitting on «مدير
    // حركة المهندسين» — and would leave the man it is waiting for hearing nothing at all.
    if (doc.status === 'pendingApproval') {
      await this.notifyChainApprovers(doc, await this.unitOf(employee), { ...notice, data });
      return;
    }
    const to =
      doc.status === 'pendingManager' ? await managersOrHrNow(employee) : HR_DESK;
    await notificationsService
      .notify({
        template: notice.template,
        to,
        data,
        entityRef: notice.entityRef ?? requestRef(String(doc._id)),
      })
      .catch(() => undefined);
  }

  // ── Decide (R3/R4/R9) ─────────────────────────────────────────────────────

  /**
   * Why this caller may not decide the manager's or HR's step the request waits on, or null. `decide`
   * asks it, and so does the page (`mayDecide`). A step of the configured chain is the engine's.
   */
  private async stepRefusal(
    request: LeaveRequestDoc,
    employee: EmployeeDoc,
    ctx: AuthContext,
    flags: LeaveCallerFlags,
  ): Promise<string | null> {
    if (await this.approveCoversEmployee(employee, flags)) return null;
    if (request.status === 'pendingHr') return 'this step requires leave.approve';
    return (await this.isSubjectManager(employee, ctx.userId))
      ? null
      : 'only the current manager or HR may decide this step';
  }

  /** Whether the step the request waits on is this caller's to decide: the page's buttons go by it. */
  private async mayDecide(
    request: LeaveRequestDoc,
    employee: EmployeeDoc,
    trail: ApprovalTrailDto | null,
    ctx: AuthContext,
    flags: LeaveCallerFlags,
  ): Promise<boolean> {
    if (!this.isPending(request) || isOwnLeave(employee, ctx)) return false;
    if (request.status === 'pendingApproval') {
      return trail !== null && (trail.viewerMayDecide || trail.viewerMayOverride);
    }
    return (await this.stepRefusal(request, employee, ctx, flags)) === null;
  }

  async decide(
    ctx: AuthContext,
    id: string,
    verdict: 'approved' | 'rejected',
    input: DecideLeaveRequest,
    flags: LeaveCallerFlags,
  ): Promise<LeaveRequestDoc> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    if (!(LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status)) {
      throw new BusinessRuleError('only a pending request can be decided');
    }
    if (input.version !== request.__v) {
      throw new ConflictError('the request was modified — reload and retry');
    }
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');

    // C7 — the prohibition binds the SUBJECT: no one decides their own leave.
    if (isOwnLeave(employee, ctx)) {
      throw new ForbiddenError('you cannot decide your own leave request');
    }
    // A request the engine is running takes the engine's path whole: who may decide, which rung he
    // decides, and what that cancels are all its answers, and none of the two-desk checks below
    // apply to it. They are not merely redundant there — `isSubjectManager` would let the
    // employee's line manager decide a rung the chain never gave him. A request the chain handed
    // to HR's step is `pendingHr`, and runs on the checks below as any HR step does: one rule
    // decides HR's step however the request reached it (leave design §16.2 item 2).
    if (request.status === 'pendingApproval') {
      return this.decideOnChain(ctx, request, employee, verdict, input);
    }

    const refusal = await this.stepRefusal(request, employee, ctx, flags);
    if (refusal !== null) throw new ForbiddenError(refusal);

    const type = await leaveTypeService.getById(String(request.typeId));
    const nextStatus =
      verdict === 'rejected'
        ? 'rejected'
        : request.status === 'pendingManager' && type.approvalShape === 'managerThenHr'
          ? 'pendingHr'
          : 'approved';
    // The certificate gate: a requiresAttachment type never reaches APPROVED without one;
    // `atSubmission` types (§2) additionally hold EVERY decision step until it is attached.
    if (
      type.requiresAttachment &&
      request.attachments.length === 0 &&
      (nextStatus === 'approved' || type.attachmentStage === 'atSubmission')
    ) {
      throw new BusinessRuleError('an attachment is required before approval');
    }

    const step = request.status === 'pendingManager' ? 'manager' : 'hr';
    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: request._id, status: request.status, isDeleted: false },
      {
        $set: { status: nextStatus },
        $push: {
          approvals: {
            step,
            deciderUserId: new Types.ObjectId(ctx.userId),
            decision: verdict,
            comment: input.comment ?? null,
            at: new Date(),
          },
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new ConflictError('the request was already decided');

    await auditService.record({
      entityRef: requestRef(id),
      action: 'leaveDecision',
      changes: [
        { field: 'step', old: null, new: step },
        { field: 'decision', old: null, new: verdict },
        { field: 'status', old: request.status, new: nextStatus },
      ],
    });
    await emit(HrLeaveEvents.Decided, {
      requestId: id,
      employeeId: String(request.employeeId),
      step,
      decision: verdict,
    });

    if (nextStatus === 'rejected') {
      await this.releaseAll(updated, type, ctx.userId, 'request rejected');
      await this.notifyEmployee(updated, employee, { template: HrLeaveTemplates.RequestRejected });
      await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteReleased);
      return updated;
    }
    if (nextStatus === 'pendingHr') {
      await this.notifyPendingApprover(updated, employee);
      return updated;
    }
    await this.notifyEmployee(updated, employee, { template: HrLeaveTemplates.RequestApproved });
    await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteConfirmed);
    // R4 — synchronous catch-up: late approvals and backdated spans transition immediately.
    await this.catchUp(updated, ctx.userId);
    return (await leaveRequestRepository.findRawById(id)) ?? updated;
  }

  // ── HR hands a waiting request to the manager (§18) ───────────────────────

  /** Whether this caller may hand the employee's requests over: HR, and nobody their own (C7). */
  private async mayHandOver(
    employee: EmployeeDoc,
    ctx: AuthContext,
    flags: LeaveCallerFlags,
  ): Promise<boolean> {
    return !isOwnLeave(employee, ctx) && (await this.approveCoversEmployee(employee, flags));
  }

  /**
   * Who the request would go to; nobody when the employee has no manager who can sign in, and null
   * when it is not to be handed over at all: it is past that, its only taker is the one who would
   * hand it, or a chain is configured and staffed for the employee's place by now. That chain is the
   * path of a new request, and the manager alone would pass its other rungs by, so HR decides.
   */
  private async handOverTo(
    request: LeaveRequestDoc,
    employee: EmployeeDoc,
    ctx: AuthContext,
  ): Promise<UserDoc[] | null> {
    if (!canHandToManager(request)) return null;
    const chain = await approvalService.chainFor(LEAVE_REQUEST_TYPE, await this.unitOf(employee));
    if (chain.status === 'pending') return null;
    const accounts = await activeAccounts((await loadLeaveDeciders()).of(employee));
    return accounts.length > 0 && accounts.every(({ _id }) => String(_id) === ctx.userId)
      ? null
      : accounts;
  }

  /**
   * A request filed while the employee had no manager waits at HR's step for good (`submit`: the path
   * is chosen once). HR gives it the step it missed, once somebody is there to take it. From then on
   * it is any request at the manager's step: they decide it, HR still may, and it is reminded.
   */
  async handToManager(
    ctx: AuthContext,
    id: string,
    input: HandLeaveToManager,
    flags: LeaveCallerFlags,
  ): Promise<void> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');
    if (!(await this.mayHandOver(employee, ctx, flags))) {
      throw new ForbiddenError('only HR hands a request over, and nobody their own');
    }
    const accounts = await this.handOverTo(request, employee, ctx);
    if (accounts === null) {
      throw violationsRefusal([
        {
          rule: 'handOverClosed',
          severity: 'hard',
          detail: 'the request is not HR’s to hand over',
        },
      ]);
    }
    if (accounts.length === 0) {
      throw violationsRefusal([
        { rule: 'noManager', severity: 'hard', detail: 'nobody decides for this employee now' },
      ]);
    }
    // Asked last: a request somebody moved meanwhile has a new version too, and its reason says more.
    if (input.version !== request.__v) throw new StaleDocumentError();

    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: request._id, status: 'pendingHr', __v: input.version, isDeleted: false },
      { $set: { status: 'pendingManager' }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new StaleDocumentError();

    await auditService.record({
      entityRef: requestRef(id),
      action: 'update',
      changes: [{ field: 'status', old: 'pendingHr', new: 'pendingManager' }],
    });
    await this.notifyPendingApprover(updated, employee);
  }

  /**
   * One decision on a request the configured chain is running.
   *
   * The same certificate gate and the same post-decision work as the two-desk path — a request
   * does not stop needing its attachment because the routing changed — but every question about
   * WHO may decide, and what his decision does to the rungs below him, is the engine's.
   *
   * The write is conditional on the trail the decision was computed against (`approvalSteps` of
   * exactly that length), which is the same guard `status` gives the older path: two managers
   * pressing approve at the same moment must not both append a rung.
   *
   * A decision that leaves nobody on the rungs that remain hands the request to HR's step in that
   * same write (leave design §16.2 item 2). No entry is written for the rungs nobody reached: a
   * `skipped` there would make the engine read the chain as approved before HR decides.
   */
  private async decideOnChain(
    ctx: AuthContext,
    request: LeaveRequestDoc,
    employee: EmployeeDoc,
    verdict: 'approved' | 'rejected',
    input: DecideLeaveRequest,
  ): Promise<LeaveRequestDoc> {
    const unit = await this.unitOf(employee);

    const type = await leaveTypeService.getById(String(request.typeId));
    // The certificate gate, unchanged in meaning: a `requiresAttachment` type never reaches
    // APPROVED without one, and an `atSubmission` type holds EVERY rung until it is attached.
    // «Would this decision finish the chain» is the engine's question, so it is asked first.
    const outcome = await approvalService.decide(this.subjectOf(request, unit), ctx, {
      decision: verdict,
      comment: input.comment ?? null,
    });
    if (
      type.requiresAttachment &&
      request.attachments.length === 0 &&
      (outcome.status === 'approved' || type.attachmentStage === 'atSubmission')
    ) {
      throw new BusinessRuleError('an attachment is required before approval');
    }

    const nextStatus = statusAfterChainDecision(outcome.status);
    const updated = await LeaveRequestModel.findOneAndUpdate(
      {
        _id: request._id,
        status: 'pendingApproval',
        [`approvalSteps.${request.approvalSteps.length}`]: { $exists: false },
        isDeleted: false,
      },
      {
        $set: { status: nextStatus },
        $push: {
          approvalSteps: {
            $each: outcome.entries.map((entry) => ({
              ...entry,
              deciderUserId:
                entry.deciderUserId === null ? null : new Types.ObjectId(entry.deciderUserId),
            })),
          },
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new ConflictError('the request was already decided');

    await auditService.record({
      entityRef: requestRef(String(request._id)),
      action: 'leaveDecision',
      changes: [
        { field: 'step', old: null, new: String(outcome.stepIndex) },
        { field: 'decision', old: null, new: verdict },
        { field: 'status', old: request.status, new: nextStatus },
      ],
    });
    await emit(HrLeaveEvents.Decided, {
      requestId: String(request._id),
      employeeId: String(request.employeeId),
      step: String(outcome.stepIndex),
      decision: verdict,
    });

    if (nextStatus === 'rejected') {
      await this.releaseAll(updated, type, ctx.userId, 'request rejected');
      await this.notifyEmployee(updated, employee, { template: HrLeaveTemplates.RequestRejected });
      await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteReleased);
      return updated;
    }
    if (nextStatus === 'pendingHr') {
      // HR is told as when a manager's approval hands a request to HR, and the employee is not
      // (leave design §16.2 item 6).
      await this.notifyPendingApprover(updated, employee);
      return updated;
    }
    if (nextStatus === 'pendingApproval') {
      await this.notifyPendingApprover(updated, employee);
      return updated;
    }
    await this.notifyEmployee(updated, employee, { template: HrLeaveTemplates.RequestApproved });
    await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteConfirmed);
    // R4 — synchronous catch-up, exactly as on the other path: a late approval and a backdated
    // span transition immediately rather than waiting for the nightly drive.
    await this.catchUp(updated, ctx.userId);
    return (await leaveRequestRepository.findRawById(String(request._id))) ?? updated;
  }

  /**
   * The configured chain behind one request, and what THIS reader may do about it.
   *
   * Null for a request with no engine entries that is not on the chain — not an empty trail,
   * because those are different facts and a screen must not draw an empty chain over a request
   * that never had one.
   *
   * A request that is no longer `pendingApproval` keeps its trail and offers nobody a decision on
   * it. The engine reads only the chain, and a cancelled request's chain may still be waiting on a
   * staffed rung, or be `unstaffed`, which offers the override. On the chain the detail page shows
   * Approve and Reject whenever the trail says so, and `decide` would only refuse the click («only
   * a pending request can be decided»).
   *
   * A request the chain handed to HR's step keeps its trail the same way, with nothing offered on
   * it: HR's step is not a rung. The page shows that step in its manager and HR card and offers its
   * decision from the header's buttons, as on any manager and HR request (leave design §16.2 item 7).
   */
  async trailFor(request: LeaveRequestDoc, ctx: AuthContext): Promise<ApprovalTrailDto | null> {
    if (request.approvalSteps.length === 0 && request.status !== 'pendingApproval') return null;
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) return null;
    const trail = await approvalService.trailFor(
      this.subjectOf(request, await this.unitOf(employee)),
      ctx,
    );
    if (request.status === 'pendingApproval') return trail;
    // Off `pendingApproval` nothing waits on any rung, so the panel marks none ("waiting here now")
    // — a cancelled request's chain still reads pending or unstaffed to the engine.
    return {
      ...trail,
      currentStep: null,
      viewerMayDecide: false,
      viewerStep: null,
      viewerCovers: [],
      viewerMayOverride: false,
    };
  }

  /** Who a request on the chain waits on now, or null once it waits on nobody (`leave-request.desk.ts`). */
  async awaitedApprovers(id: string): Promise<string[] | null> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request?.status !== 'pendingApproval') return null;
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) return [];
    return approvalService.currentApprovers(this.subjectOf(request, await this.unitOf(employee)));
  }

  /** Whoever is standing on the rung the request now waits for — read live, never stored. */
  private async notifyChainApprovers(
    request: LeaveRequestDoc,
    unit: Unit,
    notice: LeaveNotice & { data: Record<string, string> },
  ): Promise<void> {
    const userIds = await approvalService.currentApprovers(this.subjectOf(request, unit));
    // Nobody to tell is not an error here. A decision no longer leaves a request `unstaffed` on the
    // chain: one with nobody on any rung that is left goes to HR's step instead (leave design
    // §16.2 item 2). The list comes back empty when a rung's holders left while the request waited
    // on it (leave design §16.3, LQ-1): it then waits for an override, which no notice reaches. The
    // request stays where it is and the screen still shows it; a thrown error would lose the
    // decision that was just written.
    if (userIds.length === 0) return;
    await notificationsService
      .notify({
        template: notice.template,
        to: { userIds },
        data: notice.data,
        entityRef: notice.entityRef ?? requestRef(String(request._id)),
      })
      .catch(() => undefined);
  }

  private async approveCoversEmployee(employee: EmployeeDoc, flags: LeaveCallerFlags): Promise<boolean> {
    if (!flags.hasApprove || flags.approveScope === null) return false;
    const covered = await employeeRepository.findById(String(employee._id), flags.approveScope);
    return covered !== null;
  }

  private async notifyEmployee(
    doc: LeaveRequestDoc,
    employee: EmployeeDoc,
    notice: LeaveNotice,
  ): Promise<void> {
    if (employee.userId === null) return;
    await notificationsService
      .notify({
        template: notice.template,
        to: { userIds: [String(employee.userId)] },
        data: {
          employeeName: doc.employeeName,
          typeCode: doc.typeCode,
          startDate: dateOnlyIso(doc.startDate),
          days: String(doc.days),
          ...notice.data,
        },
        entityRef: notice.entityRef ?? requestRef(String(doc._id)),
      })
      .catch(() => undefined);
  }

  // ── Recorded by a status officer (status officers design §4.6) ─────────────

  /**
   * «إجازة» for one day of an employee who did not punch, recorded by the status officer who
   * settles that day and approved by them in the same call (D-SO-2). The officer service calls it
   * only for a day inside the direct window (E-5), after its own checks; this module does not know
   * that module.
   *
   * It files through `submit`'s own helpers and approves as `decide` does, with these
   * differences, each for a reason:
   * - only the types `officerLeaveTypeProblem` accepts (E-9);
   * - the request is inserted `pendingHr` with no chain pin, and approved from there. This call
   *   decides it, so routing it would pin a chain that never does; and in the moment before the
   *   approval below, a `pendingHr` request covers no day and waits on no manager;
   * - `earlyReturn` refuses it (E-8). It is caught up as `decide` catches one up, so a leave for
   *   today stays `active` until tonight's job, as any leave approved for today does: the team
   *   calendar and fleet's availability count `active` and not `completed`;
   * - no approver is told it awaits their decision, because it awaits none.
   *
   * `recordedBy: 'manager'` is the employee's manager on the org chart, on a day no group covers
   * (reporting lines Q-RL-2): the same call, but their approval is the manager's step alone. The
   * request stays `pendingHr`, HR is told, and `decide` finishes it as it finishes any other.
   */
  async recordOnBehalf(
    ctx: AuthContext,
    input: {
      employeeId: string;
      typeId: string;
      date: Date;
      reason: string;
      recordedBy: LeaveRecordedBy;
    },
  ): Promise<LeaveRequestDoc> {
    // 1 — the employee and the active type, which must be one an officer records (E-9).
    const employee = await employeeRepository.findById(input.employeeId);
    if (employee === null) throw new NotFoundError('employee not found');
    // C7, as `decide` holds it: this call approves the leave, and nobody approves their own.
    if (employee.userId !== null && String(employee.userId) === ctx.userId) {
      throw new ForbiddenError('you cannot decide your own leave request');
    }
    const type = await leaveTypeService.getActiveById(input.typeId);
    const problem = officerLeaveTypeProblem(type, employee.personal.gender);
    if (problem !== null) {
      throw new BusinessRuleError(
        `this leave type cannot be recorded on the employee's behalf: ${problem}`,
        ErrorCodes.BUSINESS_RULE_VIOLATION,
        [{ code: problem, message: problem }],
      );
    }

    // 2 — one full day, and its countable days.
    const date = toDateOnly(input.date);
    // The leave is approved and completed in this call (7), which a day still to come cannot be.
    if (date.getTime() > cairoToday().getTime()) {
      throw new BusinessRuleError(
        "a leave is recorded on the employee's behalf only for a day that has come",
      );
    }
    const span = { start: date, end: date, halfDayStart: false, halfDayEnd: false };
    const portions = await this.portionsFor(employee, type, span);

    // 3 — every hard rule refuses. Soft rules do not block, as for HR filing on the employee's
    // behalf (L8).
    const violations = await this.validate(employee, type, span, portions);
    const blocking = violations.filter((x) => x.severity === 'hard');
    if (blocking.length > 0) throw violationsRefusal(blocking);

    // 4 — inserted `pendingHr` with no pin, reserved, and rechecked.
    const doc = await this.insertReserved({
      byUserId: ctx.userId,
      employee,
      type,
      ...span,
      portions,
      reason: input.reason,
      status: 'pendingHr',
      pin: null,
      recordedBy: input.recordedBy,
      // The day has come and the officer settles it: there is nobody to choose.
      substitute: null,
    });

    // 5 — filed like any request, so every leave on the bus reads requested → decided → started
    // → ended for rule and automation consumers.
    await this.recordFiled(doc, employee, type, [
      { field: 'recordedBy', old: null, new: input.recordedBy },
    ]);

    if (input.recordedBy === 'manager') return this.approvedByManager(ctx, doc, employee);

    // 6 — approved by the officer with a guarded update, as `decide` approves.
    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: doc._id, status: 'pendingHr', isDeleted: false },
      {
        $set: { status: 'approved' },
        $push: {
          approvals: {
            step: 'officer',
            deciderUserId: new Types.ObjectId(ctx.userId),
            decision: 'approved',
            // The officer's reason is the request's own (`reason`); the step repeats nothing.
            comment: null,
            at: new Date(),
          },
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new ConflictError('the request was already decided');

    await auditService.record({
      entityRef: requestRef(String(doc._id)),
      action: 'leaveDecision',
      changes: [
        { field: 'step', old: null, new: 'officer' },
        { field: 'decision', old: null, new: 'approved' },
        { field: 'status', old: 'pendingHr', new: 'approved' },
      ],
    });
    await emit(HrLeaveEvents.Decided, {
      requestId: String(doc._id),
      employeeId: String(employee._id),
      step: 'officer',
      decision: 'approved',
    });
    await this.notifyEmployee(updated, employee, { template: HrLeaveTemplates.RequestApproved });

    // 7 — active (attendance recomputes the day to leave), and completed (the reserved day is
    // consumed) when the day has passed; today's completes in tonight's job.
    await this.catchUp(updated, ctx.userId);
    return (await leaveRequestRepository.findRawById(String(doc._id))) ?? updated;
  }

  /** The manager's step on a request they recorded themselves: written, and HR told it is theirs. */
  private async approvedByManager(
    ctx: AuthContext,
    doc: LeaveRequestDoc,
    employee: EmployeeDoc,
  ): Promise<LeaveRequestDoc> {
    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: doc._id, status: 'pendingHr', isDeleted: false },
      {
        $push: {
          approvals: {
            step: 'manager',
            deciderUserId: new Types.ObjectId(ctx.userId),
            decision: 'approved',
            comment: null,
            at: new Date(),
          },
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new ConflictError('the request was already decided');
    await auditService.record({
      entityRef: requestRef(String(doc._id)),
      action: 'leaveDecision',
      changes: [
        { field: 'step', old: null, new: 'manager' },
        { field: 'decision', old: null, new: 'approved' },
      ],
    });
    await emit(HrLeaveEvents.Decided, {
      requestId: String(doc._id),
      employeeId: String(employee._id),
      step: 'manager',
      decision: 'approved',
    });
    await this.notifyPendingApprover(updated, employee);
    return updated;
  }

  /**
   * The leave types a status officer may record for this employee (status officers design §4.3,
   * E-9). The same test `recordOnBehalf` refuses by, so the dialog offers nothing the write
   * refuses; filtered here, so the officer is never sent the employee's gender.
   */
  async typesRecordableFor(employee: EmployeeDoc): Promise<LeaveTypeDoc[]> {
    const types = await leaveTypeService.list();
    return types.filter((type) => officerLeaveTypeProblem(type, employee.personal.gender) === null);
  }

  // ── Lifecycle: activate / complete / early return (R4/R5) ─────────────────

  /**
   * R4 — an approved request whose start has come is activated now, and completed now when its
   * end has passed, rather than waiting for the nightly drive. A leave that ends today stays
   * `active` for tonight's job. Shared by both decision paths and the status officer's.
   */
  private async catchUp(doc: LeaveRequestDoc, byUserId: string): Promise<void> {
    const today = cairoToday();
    if (toDateOnly(doc.startDate).getTime() <= today.getTime()) {
      const activated = await this.activate(doc, byUserId);
      if (activated !== null && toDateOnly(doc.endDate).getTime() < today.getTime()) {
        await this.complete(activated, null);
      }
    }
  }

  /** approved → active at the start date; drives `leaveStart` for status-affecting types. */
  private async activate(doc: LeaveRequestDoc, byUserId: string | null): Promise<LeaveRequestEntity | null> {
    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: doc._id, status: 'approved', isDeleted: false },
      { $set: { status: 'active' }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) return null;

    const type = await leaveTypeService.getById(String(doc.typeId));
    const affects =
      type.affectsEmployeeStatus &&
      (type.statusThresholdDays === null || doc.days > type.statusThresholdDays);
    const today = cairoToday();
    const fullyPast = toDateOnly(doc.endDate).getTime() < today.getTime();
    let outcome: 'applied' | 'failed' | 'skipped' = 'skipped';
    if (affects && !fullyPast) {
      const actor = byUserId ?? this.lastApprover(updated) ?? String(updated.createdBy ?? doc.employeeId);
      try {
        await employeeActionService.driveLeaveAction(
          actor,
          String(doc.employeeId),
          'leaveStart',
          toDateOnly(doc.startDate),
          `leave ${doc.typeCode} (${String(doc._id)})`,
        );
        outcome = 'applied';
      } catch (error) {
        outcome = 'failed';
        logger.warn({ err: error, requestId: String(doc._id) }, 'leaveStart drive failed (R5)');
        await notificationsService
          .notify({
            template: HrLeaveTemplates.LongLeaveStarted,
            to: { permission: 'leave.approve', scope: 'organization' },
            data: {
              employeeCode: doc.employeeCode,
              typeCode: doc.typeCode,
              detail: 'status drive FAILED — employee status unchanged',
            },
            entityRef: requestRef(String(doc._id)),
          })
          .catch(() => undefined);
      }
    }
    updated.statusDriveOutcome = outcome;
    await updated.save();

    await emit(HrLeaveEvents.Started, this.spanPayload(updated));
    if (affects && outcome === 'applied') {
      await notificationsService
        .notify({
          template: HrLeaveTemplates.LongLeaveStarted,
          to: { permission: 'leave.approve', scope: 'organization' },
          data: { employeeCode: doc.employeeCode, typeCode: doc.typeCode, detail: 'started' },
          entityRef: requestRef(String(doc._id)),
        })
        .catch(() => undefined);
    }
    return updated;
  }

  private lastApprover(doc: LeaveRequestDoc): string | null {
    const last = doc.approvals[doc.approvals.length - 1];
    return last === undefined ? null : String(last.deciderUserId);
  }

  private spanOf(doc: LeaveRequestDoc): LeaveSpan {
    return {
      start: toDateOnly(doc.startDate),
      end: toDateOnly(doc.endDate),
      halfDayStart: doc.halfDayStart,
      halfDayEnd: doc.halfDayEnd,
    };
  }

  private spanPayload(doc: LeaveRequestDoc): Record<string, unknown> {
    return {
      requestId: String(doc._id),
      employeeId: String(doc.employeeId),
      code: doc.employeeCode,
      typeId: String(doc.typeId),
      startDate: doc.startDate,
      endDate: doc.endDate,
      halfDayStart: doc.halfDayStart,
      halfDayEnd: doc.halfDayEnd,
    };
  }

  /**
   * active → completed: reservation becomes dated consumption (+`paidBreakdown`, R7); an early
   * return consumes the truncated span and releases the remainder; `leaveEnd` drives the
   * status back when `leaveStart` had applied.
   */
  private async complete(doc: LeaveRequestEntity, actualReturnDate: Date | null): Promise<void> {
    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: doc._id, status: 'active', isDeleted: false },
      {
        $set: { status: 'completed', actualReturnDate },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) return;

    const type = await leaveTypeService.getById(String(doc.typeId));
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    const span = this.spanOf(doc);
    const fullPortions = await this.portionsFiled(String(doc._id), type, span);

    let consumedPortions = fullPortions;
    if (actualReturnDate !== null) {
      const lastLeaveDay = addDays(toDateOnly(actualReturnDate), -1);
      consumedPortions =
        lastLeaveDay.getTime() < span.start.getTime()
          ? []
          : await this.portionsFiled(String(doc._id), type, {
              ...span,
              end: lastLeaveDay,
              halfDayEnd: false,
            });
    }
    await leaveBalanceService.consumeForRequest({
      employeeId: String(doc.employeeId),
      type,
      balanceTypeId,
      portions: consumedPortions,
      requestId: String(doc._id),
      by: this.lastApprover(updated),
    });
    if (actualReturnDate !== null) {
      const releasePortions: YearPortion[] = fullPortions
        .map((full) => {
          const consumed = consumedPortions.find((c) => c.year === full.year);
          return { ...full, days: full.days - (consumed?.days ?? 0) };
        })
        .filter((p) => p.days > 0);
      await leaveBalanceService.releaseForRequest({
        employeeId: String(doc.employeeId),
        typeId: String(doc.typeId),
        balanceTypeId,
        portions: releasePortions,
        requestId: String(doc._id),
        by: this.lastApprover(updated),
        note: 'early return',
      });
    }

    if (updated.statusDriveOutcome === 'applied') {
      const returnDate = actualReturnDate ?? addDays(span.end, 1);
      const actor = this.lastApprover(updated) ?? String(updated.createdBy ?? doc.employeeId);
      try {
        await employeeActionService.driveLeaveAction(
          actor,
          String(doc.employeeId),
          'leaveEnd',
          toDateOnly(returnDate),
          `return from ${doc.typeCode} (${String(doc._id)})`,
        );
      } catch (error) {
        logger.warn({ err: error, requestId: String(doc._id) }, 'leaveEnd drive failed (R5)');
      }
    }
    await emit(HrLeaveEvents.Ended, this.spanPayload(updated));
  }

  async earlyReturn(
    ctx: AuthContext,
    id: string,
    input: ReturnLeaveRequest,
    flags: LeaveCallerFlags,
  ): Promise<LeaveRequestDoc> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    if (request.status !== 'active') {
      throw new BusinessRuleError('only an active leave can be returned from');
    }
    // A leave recorded from the absences page answers a day nobody came (status officers design
    // E-8), whoever recorded it. One for today is `active` until tonight's job, and attendance never
    // reads a return date, so a return would give the day back to the balance while the day still
    // reads as leave.
    if (request.recordedBy != null) {
      throw new BusinessRuleError('a leave recorded for an absence cannot be returned from');
    }
    if (input.version !== request.__v) {
      throw new ConflictError('the request was modified — reload and retry');
    }
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');
    const isManager = await this.isSubjectManager(employee, ctx.userId);
    if (!isManager && !(await this.approveCoversEmployee(employee, flags))) {
      throw new ForbiddenError('only the manager or HR records an early return');
    }
    const returnDate = toDateOnly(input.actualReturnDate);
    if (
      returnDate.getTime() <= toDateOnly(request.startDate).getTime() - 1 ||
      returnDate.getTime() > addDays(toDateOnly(request.endDate), 1).getTime()
    ) {
      throw new BusinessRuleError('the return date must fall within the leave span');
    }
    await this.complete(request, returnDate);
    await auditService.record({
      entityRef: requestRef(id),
      action: 'update',
      changes: [{ field: 'actualReturnDate', old: null, new: dateOnlyIso(returnDate) }],
    });
    const result = await leaveRequestRepository.findRawById(id);
    return result ?? request;
  }

  // ── Cancel ────────────────────────────────────────────────────────────────

  async cancel(
    ctx: AuthContext,
    id: string,
    input: CancelLeaveRequest,
    flags: LeaveCallerFlags,
  ): Promise<LeaveRequestDoc> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    if (input.version !== request.__v) {
      throw new ConflictError('the request was modified — reload and retry');
    }
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');

    const isRequester =
      (request.employeeUserId !== null && String(request.employeeUserId) === ctx.userId) ||
      (request.createdBy !== null && String(request.createdBy) === ctx.userId);
    const pending = (LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status);
    if (pending) {
      if (!isRequester && !(await this.approveCoversEmployee(employee, flags))) {
        throw new ForbiddenError('only the requester or HR cancels a pending request');
      }
    } else if (request.status === 'approved') {
      const notStarted = toDateOnly(request.startDate).getTime() > cairoToday().getTime();
      if (!notStarted) {
        throw new BusinessRuleError('a started leave closes via early return, not cancellation');
      }
      const isManager = await this.isSubjectManager(employee, ctx.userId);
      if (!isManager && !flags.canCancelApproved) {
        throw new ForbiddenError('cancelling an approved request requires leave.cancelApproved');
      }
    } else {
      throw new BusinessRuleError('only pending or approved-not-started requests can be cancelled');
    }

    const updated = await LeaveRequestModel.findOneAndUpdate(
      { _id: request._id, status: request.status, isDeleted: false },
      { $set: { status: 'cancelled', cancelReason: input.reason ?? null }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) throw new ConflictError('the request changed — reload and retry');

    const type = await leaveTypeService.getById(String(request.typeId));
    await this.releaseAll(updated, type, ctx.userId, 'request cancelled');
    await auditService.record({
      entityRef: requestRef(id),
      action: 'leaveCancellation',
      changes: [
        { field: 'status', old: request.status, new: 'cancelled' },
        { field: 'reason', old: null, new: input.reason ?? null },
      ],
    });
    await emit(HrLeaveEvents.Cancelled, {
      requestId: id,
      employeeId: String(request.employeeId),
    });
    await notificationsService
      .notify({
        template: HrLeaveTemplates.RequestCancelled,
        to: await managersOrHrNow(employee),
        data: { employeeCode: request.employeeCode, typeCode: request.typeCode },
        entityRef: requestRef(id),
      })
      .catch(() => undefined);
    await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteReleased);
    return updated;
  }

  private async releaseAll(
    doc: LeaveRequestDoc,
    type: LeaveTypeDoc,
    byUserId: string | null,
    note: string,
  ): Promise<void> {
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    if (balanceTypeId === null) return;
    const portions = await this.portionsFiled(String(doc._id), type, this.spanOf(doc));
    await leaveBalanceService.releaseForRequest({
      employeeId: String(doc.employeeId),
      typeId: String(doc.typeId),
      balanceTypeId,
      portions,
      requestId: String(doc._id),
      by: byUserId,
      note,
    });
  }

  // ── Attachments ───────────────────────────────────────────────────────────

  /**
   * The request a file may be attached to by this caller, or the refusal: only while it is pending,
   * and only by its requester, the employee's manager or an approver whose scope covers the
   * employee. The Files authorizer asks the same question for a write (`leave-request.file-access`).
   */
  async attachTarget(
    ctx: AuthContext,
    id: string,
    flags: LeaveCallerFlags,
  ): Promise<LeaveRequestEntity> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    if (!(LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status)) {
      throw new BusinessRuleError('attachments are added while the request is pending');
    }
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee === null) throw new NotFoundError('employee not found');
    const isRequester =
      (request.employeeUserId !== null && String(request.employeeUserId) === ctx.userId) ||
      (request.createdBy !== null && String(request.createdBy) === ctx.userId);
    const isManager = await this.isSubjectManager(employee, ctx.userId);
    if (!isRequester && !isManager && !(await this.approveCoversEmployee(employee, flags))) {
      throw new ForbiddenError('only the requester, manager or HR attaches documents');
    }
    return request;
  }

  async attach(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
    flags: LeaveCallerFlags,
  ): Promise<LeaveRequestDoc> {
    const request = await this.attachTarget(ctx, id, flags);
    const categoryId = await resolveLeaveAttachmentsCategoryId();
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'leaveRequest',
        // The id as the database spells it (the route takes A-F too): the listing matches on it.
        entityId: String(request._id),
        categoryId,
        displayName: binary.originalName,
        visibility: 'private',
        tags: [],
      },
      binary,
    );
    request.attachments.push(file._id as Types.ObjectId);
    request.increment();
    await request.save();
    await auditService.record({
      entityRef: requestRef(id),
      action: 'update',
      changes: [{ field: 'attachments', old: null, new: String(file._id) }],
    });
    return request;
  }

  /**
   * The request's files, in the order they were attached, for whoever may open the request — the
   * visibility matrix of `getById`, nothing wider. A file since removed or archived through the
   * platform is left out. A file the listing does not cover — replaced through the platform, so it
   * is no longer the latest of its group — is read by id, as the purchase request reads its own.
   */
  async attachments(
    ctx: AuthContext,
    id: string,
    flags: LeaveCallerFlags,
    viewScope: ScopeSelector | null,
  ): Promise<FileDoc[]> {
    const request = await this.getById(id, ctx, flags, viewScope);
    if (request.attachments.length === 0) return [];
    const page = await fileService.list(
      {
        moduleId: 'hr',
        entityType: 'leaveRequest',
        entityId: String(request._id),
        page: 1,
        pageSize: MAX_PAGE_SIZE,
        sortDir: 'asc',
      },
      filesUnscoped(ctx),
      ctx,
    );
    const listed = new Map(page.items.map((file) => [String(file._id), file]));
    const files: FileDoc[] = [];
    for (const attached of request.attachments) {
      const fileId = String(attached);
      const file = listed.get(fileId) ?? (await this.attachedById(ctx, fileId));
      if (file !== null) files.push(file);
    }
    return files;
  }

  /** An attached file the listing did not cover, read by id; null when it is not available. */
  private async attachedById(ctx: AuthContext, fileId: string): Promise<FileDoc | null> {
    try {
      const file = await fileService.getById(fileId, undefined, ctx);
      return file.status === 'active' ? file : null;
    } catch {
      return null;
    }
  }

  /**
   * One attached file's bytes, for whoever may open the request. The file must be on THIS request;
   * it is read through `readEntityOwnedBuffer`, which refuses a file still being scanned or found
   * infected (422) and asks the Files authorizer again.
   */
  async attachmentContent(
    ctx: AuthContext,
    id: string,
    fileId: string,
    flags: LeaveCallerFlags,
    viewScope: ScopeSelector | null,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    const request = await this.getById(id, ctx, flags, viewScope);
    const wanted = String(new Types.ObjectId(fileId));
    if (!request.attachments.some((attached) => String(attached) === wanted)) {
      throw new NotFoundError('attachment not found');
    }
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, wanted);
    if (doc.status !== 'active') throw new NotFoundError('attachment not found');
    return { buffer, mime: doc.mime, fileName: doc.originalName };
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  async list(
    query: ListLeaveRequestsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<LeaveRequestDoc>> {
    return leaveRequestRepository.listRequests(query, scope);
  }

  async getById(id: string, ctx: AuthContext, flags: LeaveCallerFlags, viewScope: ScopeSelector | null): Promise<LeaveRequestDoc> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    // Visibility matrix (R9): requester · current manager · leave.view within scope.
    const isRequester =
      (request.employeeUserId !== null && String(request.employeeUserId) === ctx.userId) ||
      (request.createdBy !== null && String(request.createdBy) === ctx.userId);
    if (isRequester) return request;
    const employee = await employeeRepository.findById(String(request.employeeId));
    if (employee !== null && (await this.isSubjectManager(employee, ctx.userId))) return request;
    if (viewScope !== null) {
      const visible = await leaveRequestRepository.findById(id, viewScope);
      if (visible !== null) return request;
    }
    if (await this.approveCoversEmployee(employee ?? ({ _id: request.employeeId } as EmployeeDoc), flags)) {
      return request;
    }
    throw new NotFoundError('leave request not found');
  }

  /**
   * The request as its page opens it. The colleague named to cover it opens it too, and only what
   * `toSubstituteLeaveRequestDto` sends them; `getById` stays the reader's rule alone, because the
   * request's files are read by it.
   */
  async openFor(
    ctx: AuthContext,
    id: string,
    flags: LeaveCallerFlags,
    viewScope: ScopeSelector | null,
  ): Promise<{
    request: LeaveRequestDoc;
    viewer: LeaveRequestViewerDto;
    /** The configured chain's; null for the substitute. */
    trail: ApprovalTrailDto | null;
  }> {
    const request = await leaveRequestRepository.findRawById(id);
    if (request === null) throw new NotFoundError('leave request not found');
    const isSubstitute = await this.isSubstitute(request, ctx);
    const reads = await this.getById(id, ctx, flags, viewScope).then(
      () => true,
      (error: unknown) => {
        if (isSubstitute && error instanceof NotFoundError) return false;
        throw error;
      },
    );
    const employee = await employeeRepository.findById(String(request.employeeId));
    // The one read that pays for the chain, because it is the one with buttons on it.
    const trail = reads ? await this.trailFor(request, ctx) : null;
    return {
      request,
      trail,
      viewer: {
        as: reads ? 'reader' : 'substitute',
        mayDecide:
          reads &&
          employee !== null &&
          (await this.mayDecide(request, employee, trail, ctx, flags)),
        mayAnswerSubstitute: isSubstitute && awaitsSubstitute(request),
        mayAssignSubstitute:
          employee !== null && (await this.mayAssignSubstitute(request, employee, ctx, flags)),
        handsTo:
          reads && employee !== null && (await this.mayHandOver(employee, ctx, flags))
            ? ((await this.handOverTo(request, employee, ctx))?.map(accountName) ?? null)
            : null,
      },
    };
  }

  async pendingApprovals(ctx: AuthContext, flags: LeaveCallerFlags): Promise<LeaveRequestDoc[]> {
    const deciders = await loadLeaveDeciders();
    const managerQueue = await leaveRequestRepository.findPendingManagerFor(
      await deciders.decidedBy(ctx.userId),
    );
    const hrQueue =
      flags.hasApprove && flags.approveScope !== null
        ? await leaveRequestRepository.findPendingScoped(flags.approveScope)
        : [];
    const seen = new Set<string>();
    const merged: LeaveRequestDoc[] = [];
    for (const doc of [...managerQueue, ...hrQueue]) {
      const key = String(doc._id);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(doc);
      }
    }
    return merged.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async calendar(from: Date, to: Date, scope: ScopeSelector): Promise<LeaveRequestDoc[]> {
    return leaveRequestRepository.findSpansInRange(toDateOnly(from), toDateOnly(to), scope);
  }

  /**
   * Migration §12 ③ — employees left `onLeave` by pre-module manual actions, with no leave
   * request: HR records a retroactive request or ends the leave; the module never guesses.
   */
  async unreconciled(scope: ScopeSelector): Promise<UnreconciledLeaveDto[]> {
    const onLeave = await employeeRepository.listEmployees({
      filter: { status: ['onLeave'] },
      page: 1,
      pageSize: 200,
      scope,
    });
    const covered = await leaveRequestRepository.employeeIdsWithOpenLeave(
      onLeave.items.map((e) => String(e._id)),
    );
    return onLeave.items
      .filter((e) => !covered.has(String(e._id)))
      .map((e) => ({
        employeeId: String(e._id),
        code: e.code,
        fullNameAr: e.personal.fullNameAr,
      }));
  }

  async eligibility(
    employee: EmployeeDoc,
    query: { typeId: string; start: Date; end: Date; halfDayStart: boolean; halfDayEnd: boolean },
  ): Promise<LeaveEligibilityDto> {
    const type = await leaveTypeService.getRequestableById(query.typeId);
    const span = {
      start: toDateOnly(query.start),
      end: toDateOnly(query.end),
      halfDayStart: query.halfDayStart,
      halfDayEnd: query.halfDayEnd,
    };
    const portions = await this.portionsFor(employee, type, span);
    const days = portions.reduce((sum, p) => sum + p.days, 0);
    const violations = await this.validate(employee, type, span, portions);
    const balanceTypeId = leaveTypeService.resolveBalanceTypeId(type);
    let available: number | null = null;
    if (balanceTypeId !== null) {
      available = await leaveBalanceService.availableFor(
        String(employee._id),
        balanceTypeId,
        portions[0]?.year ?? leaveYearOf(span.start),
      );
    }
    const { departmentCatalogId } = await this.unitOf(employee);
    return {
      days,
      available,
      balanceAfter: available === null ? null : available - days,
      violations,
      substitute: (await this.asksForSubstitute(employee, type, departmentCatalogId))
        ? { candidates: await substituteCandidates(employee, span, 'department') }
        : null,
    };
  }

  // ── Event subscribers (§1.4, C1-R) ────────────────────────────────────────

  /** Exit settlement (R12): terminate open leave, release, expire balances. */
  async onEmployeeExited(employeeId: string): Promise<void> {
    const employee = await employeeRepository.findById(employeeId);
    const exitDate = employee?.exit?.effectiveDate ?? new Date();
    const open = await leaveRequestRepository.findOpenForEmployee(employeeId);
    for (const request of open) {
      const type = await leaveTypeService.getById(String(request.typeId));
      if (request.status === 'active') {
        const cutoff = toDateOnly(exitDate);
        await this.complete(
          request,
          cutoff.getTime() <= toDateOnly(request.endDate).getTime() ? cutoff : null,
        );
      } else {
        const updated = await LeaveRequestModel.findOneAndUpdate(
          { _id: request._id, status: request.status },
          { $set: { status: 'cancelled', cancelReason: 'employee exited' }, $inc: { __v: 1 } },
          { returnDocument: 'after' },
        ).exec();
        if (updated !== null) {
          await this.releaseAll(updated, type, null, 'employee exited');
          await this.notifySubstitute(updated, HrLeaveTemplates.SubstituteReleased);
          await emit(HrLeaveEvents.Cancelled, {
            requestId: String(request._id),
            employeeId: String(request.employeeId),
          });
        }
      }
    }
    await leaveBalanceService.expireAllFor(employeeId, 'employee exited');
  }

  /** C1-R backfill: requests filed before the employee's login existed gain their owner. */
  async onLoginLinked(employeeId: string, userId: string): Promise<void> {
    await LeaveRequestModel.updateMany(
      { employeeId: new Types.ObjectId(employeeId), employeeUserId: null },
      { $set: { employeeUserId: new Types.ObjectId(userId) } },
    ).exec();
  }

  // ── Scheduler entries (§10) ───────────────────────────────────────────────

  async activateDueStarted(): Promise<number> {
    const due = await leaveRequestRepository.findDueToActivate(cairoToday());
    let count = 0;
    for (const request of due) {
      try {
        if ((await this.activate(request, null)) !== null) count += 1;
      } catch (error) {
        logger.warn({ err: error, requestId: String(request._id) }, 'leave activation failed');
      }
    }
    return count;
  }

  async completeDueEnded(): Promise<number> {
    const today = cairoToday();
    const due = await leaveRequestRepository.findDueToComplete(today);
    let count = 0;
    for (const request of due) {
      try {
        await this.complete(request, null);
        count += 1;
      } catch (error) {
        logger.warn({ err: error, requestId: String(request._id) }, 'leave completion failed');
      }
    }
    // Day-before return reminders: active leave ending today → the return is tomorrow.
    const endingToday = await LeaveRequestModel.find({
      status: 'active',
      endDate: today,
      isDeleted: false,
    })
      .lean<LeaveRequestDoc[]>()
      .exec();
    const deciders = await loadLeaveDeciders();
    for (const request of endingToday) {
      const employee = await employeeRepository.findById(String(request.employeeId));
      await notificationsService
        .notify({
          template: HrLeaveTemplates.ReturnDue,
          to: managersOrHr(deciders, employee),
          data: { employeeCode: request.employeeCode, typeCode: request.typeCode },
          entityRef: requestRef(String(request._id)),
        })
        .catch(() => undefined);
    }
    return count;
  }

  async remindPendingApprovals(): Promise<number> {
    const days = await settingsService.resolve<number>(
      HrLeaveSettingKeys.ApprovalReminderDays,
      ORG_SUBJECT,
    );
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const stale = await leaveRequestRepository.findPendingSince(cutoff);
    const deciders = await loadLeaveDeciders();
    for (const request of stale) {
      const employee = await employeeRepository.findById(String(request.employeeId));
      const to = request.status === 'pendingManager' ? managersOrHr(deciders, employee) : HR_DESK;
      await notificationsService
        .notify({
          template: HrLeaveTemplates.ApprovalReminder,
          to,
          data: {
            employeeCode: request.employeeCode,
            typeCode: request.typeCode,
            days: String(request.days),
          },
          entityRef: requestRef(String(request._id)),
        })
        .catch(() => undefined);
    }
    return stale.length;
  }
}

export const leaveRequestService = new LeaveRequestService();
