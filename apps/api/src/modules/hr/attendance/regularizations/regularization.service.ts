// Regularization service (v1.1 §7, D7 as ruled). Routes authenticate; THIS is what authorizes —
// the Leave R9 shape: the manager step by relationship, the HR step by permission, the subject
// barred from deciding their own request whatever they hold (C7).
//
// Applying an approval is the ADR-027 move, never a row edit: the proposal becomes two punches
// sourced `regularization` (AT-D2 / D12.3 — an approved correction no longer borrows the word
// «manual») and written for the work date, every previously-active punch attributed to the day is
// superseded by the new in-punch (`correctionEffect`), and the day is recomputed, with any
// neighbouring day the correction took a scan from. On a FROZEN day the evidence is still recorded
// and the request is stamped `postFreeze` — but the row is not recomputed and not touched. The
// correction reaches pay only as a forward payroll adjustment somebody records by hand for a later
// month (P-HR-04), never as a restatement; no code reads the stamp and no code makes that hop
// automatically.
import { Types, type HydratedDocument } from 'mongoose';
import {
  ErrorCodes,
  HrAttendanceEvents,
  HrAttendanceTemplates,
  type AttendanceRegularizationDto,
  type CreateAttendanceRegularization,
  type DecideAttendanceRegularization,
  type ListAttendanceRegularizationsQuery,
  type Paginated,
} from '@ecms/contracts';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { notificationsService } from '../../../../platform/notifications';
import { addDays, dateOnlyIso, toDateOnly } from '../../shared/business-date';
import { employeeRepository, type EmployeeDoc } from '../../employee-management/employees';
import { loadReportingRoutes } from '../../reporting-lines';
import { AttendancePunchModel, punchRepository, type AttendancePunchDoc } from '../punches';
import {
  AttendanceDayModel,
  dayRecordService,
  scanReaderFor,
  type EnginePunch,
  type ScanReader,
} from '../day-records';
import {
  AttendanceRegularizationModel,
  byClientRequestId,
  regularizationIndexesReady,
  type AttendanceRegularizationDoc,
} from './regularization.model';
import { regularizationRepository } from './regularization.repository';
import { decisionProblem, nextStatus, stepOf } from './regularization-rules';
import {
  CORRECTION_NEIGHBOURS,
  correctionEffect,
  dateOfCorrection,
  datesAround,
  sameDuty,
} from './correction-scans';

const entityRef = (id: string) => ({
  moduleId: 'hr',
  entityType: 'attendanceRegularization',
  entityId: id,
});

/** The same request as a notice names it: to whoever decides it, and to the employee answered. */
const noticeRef = (id: string, about: 'ToDecide' | 'Answer') => ({
  ...entityRef(id),
  entityType: `attendanceRegularization${about}`,
});

/** Caller capabilities, computed by the controller from effective permissions (the Leave idiom). */
export interface RegularizationCallerFlags {
  canRequest: boolean;
  canDecide: boolean;
}

/**
 * A filing's answer: the request, and whether this send found one already filed with its
 * `clientRequestId` (200) rather than creating it (201).
 */
export interface RegularizationFiling {
  doc: AttendanceRegularizationDoc;
  replayed: boolean;
}

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

export const toRegularizationDto = (
  doc: AttendanceRegularizationDoc,
): AttendanceRegularizationDto => ({
  id: String(doc._id),
  employeeId: String(doc.employeeId),
  workDate: dateOnlyIso(doc.workDate),
  proposedInAt: doc.proposedInAt.toISOString(),
  proposedOutAt: doc.proposedOutAt.toISOString(),
  reason: doc.reason,
  status: doc.status,
  postFreeze: doc.postFreeze,
  direct: doc.direct,
  managerDecidedBy: doc.managerDecidedBy === null ? null : String(doc.managerDecidedBy),
  managerDecidedAt: doc.managerDecidedAt === null ? null : doc.managerDecidedAt.toISOString(),
  managerComment: doc.managerComment,
  hrDecidedBy: doc.hrDecidedBy === null ? null : String(doc.hrDecidedBy),
  hrDecidedAt: doc.hrDecidedAt === null ? null : doc.hrDecidedAt.toISOString(),
  hrComment: doc.hrComment,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

type Proposal = Pick<AttendanceRegularizationDoc, 'workDate' | 'proposedInAt' | 'proposedOutAt'>;

/** The two punches an approval writes, as the day engine will read them. */
const declaredPunches = (proposal: Proposal): (EnginePunch & { workDate: Date | null })[] =>
  (['in', 'out'] as const).map((direction) => ({
    at: direction === 'in' ? proposal.proposedInAt : proposal.proposedOutAt,
    direction,
    source: 'regularization',
    branchIdAtPunch: null,
    workDate: proposal.workDate,
  }));

/** A stored punch as the day engine reads it, with its id. */
const asScan = (p: AttendancePunchDoc): EnginePunch & { id: Types.ObjectId | null } => ({
  id: p._id,
  at: p.at,
  direction: p.direction,
  source: p.source,
  branchIdAtPunch: p.branchIdAtPunch === null ? null : String(p.branchIdAtPunch),
  workDate: p.workDate ?? null,
});

class RegularizationService {
  /**
   * File a request. Self-service: the subject is the caller's own linked employee, gated on
   * `attendance.requestRegularization`. HR direct (D7): `employeeId` names someone else, gated
   * on `attendance.decideRegularization`, and the request applies IMMEDIATELY — one act, with
   * the mandatory reason carried into the audit trail.
   *
   * A repeated `clientRequestId` (offline-mode design §3.11) answers with the request it already
   * filed — to the same filer, whatever has been decided since — and is refused (409) to anyone
   * else. Without one, filing is what it always was. The contract never lets a direct edit carry
   * one, so a decision is never replayed.
   */
  async create(
    ctx: AuthContext,
    flags: RegularizationCallerFlags,
    input: CreateAttendanceRegularization,
  ): Promise<RegularizationFiling> {
    // 1. A repeat is answered before any rule (§3.7 rule 4): since the first send the caller may
    //    have lost the permission, and the day now has a pending request — this one — or a
    //    decision. The index a repeat stands on is built first, so it exists before the first
    //    insert that carries an id.
    const { clientRequestId } = input;
    if (clientRequestId !== undefined) {
      await regularizationIndexesReady();
      const existing = await this.findByClientRequestId(clientRequestId);
      if (existing !== null) return this.repeated(existing, ctx);
    }

    const own = await employeeRepository.findByUserIdSystem(ctx.userId);
    const isDirect =
      input.employeeId !== undefined && (own === null || input.employeeId !== String(own._id));

    let subject: EmployeeDoc;
    if (isDirect) {
      if (!flags.canDecide) {
        throw new ForbiddenError('filing for another employee requires attendance.decideRegularization');
      }
      const found = await employeeRepository.findById(input.employeeId as string);
      if (found === null) throw new NotFoundError('employee not found');
      subject = found;
    } else {
      if (!flags.canRequest) {
        throw new ForbiddenError('filing a regularization requires attendance.requestRegularization');
      }
      if (own === null) {
        throw new BusinessRuleError('your account is not linked to an employee record');
      }
      subject = own;
    }

    const { workDate } = await this.dayOf(subject, input);
    const pending = await AttendanceRegularizationModel.find({
      employeeId: subject._id,
      status: { $in: ['pendingManager', 'pendingHr'] },
      isDeleted: false,
    }).exec();
    // The same day, or the same duty: scans that came since can have settled it on the day beside.
    const typed = { from: input.proposedInAt, to: input.proposedOutAt };
    const open = pending.find(
      (row) =>
        row.workDate.getTime() === workDate.getTime() ||
        sameDuty({ from: row.proposedInAt, to: row.proposedOutAt }, typed),
    );
    if (open !== undefined) {
      // 2. The pending request is this very filing — a resend that overlapped its first send,
      //    which landed after step 1 looked: the repeat, answered as step 1 would have, never 422.
      if (clientRequestId !== undefined && open.clientRequestId === clientRequestId) {
        return this.repeated(open.toObject() as AttendanceRegularizationDoc, ctx);
      }
      throw new BusinessRuleError('a regularization for this day is already pending');
    }

    // The Leave precedent for the missing-manager deadlock: no manager ⇒ straight to the HR step.
    const routes = await loadReportingRoutes();
    const initialStatus = routes.deciders(subject).length > 0 ? 'pendingManager' : 'pendingHr';

    let doc: HydratedDocument<AttendanceRegularizationDoc>;
    try {
      doc = await AttendanceRegularizationModel.create({
        employeeId: subject._id,
        workDate,
        proposedInAt: input.proposedInAt,
        proposedOutAt: input.proposedOutAt,
        reason: input.reason,
        status: isDirect ? 'pendingHr' : initialStatus,
        direct: isDirect,
        branchId: subject.employment.branchId,
        clientRequestId: clientRequestId ?? null,
        createdBy: new Types.ObjectId(ctx.userId),
        updatedBy: new Types.ObjectId(ctx.userId),
      });
    } catch (error) {
      // 3. Two sends of one filing raced past steps 1 and 2, and the other one's insert won
      //    `ux_clientRequestId`: answer with the request it filed, as step 1 would have.
      if (clientRequestId !== undefined && isDuplicateKey(error)) {
        const raced = await this.findByClientRequestId(clientRequestId);
        if (raced !== null) return this.repeated(raced, ctx);
      }
      throw error;
    }

    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'attendanceRegularization',
      changes: [
        { field: 'employeeId', old: null, new: String(subject._id) },
        { field: 'workDate', old: null, new: dateOnlyIso(workDate) },
        { field: 'reason', old: null, new: doc.reason },
        { field: 'direct', old: null, new: String(isDirect) },
      ],
    });
    await emit(HrAttendanceEvents.RegularizationRequested, {
      regularizationId: String(doc._id),
      employeeId: String(subject._id),
      workDate: dateOnlyIso(workDate),
      status: doc.status,
    });
    // Nobody is asked about a direct edit: it is decided below, in the same act.
    if (!isDirect) await this.notifyAwaiting(subject, doc);

    // D7 direct edit: HR's own filing decides the HR step in the same act — the two-step chain
    // is for requests, and the direct edit is its sanctioned, audited bypass.
    if (isDirect) {
      const decided = await this.decide(
        ctx,
        { canRequest: flags.canRequest, canDecide: true },
        String(doc._id),
        { verdict: 'approve', comment: `HR direct edit: ${input.reason}`, version: doc.__v },
      );
      return { doc: decided, replayed: false };
    }
    return { doc: doc.toObject() as AttendanceRegularizationDoc, replayed: false };
  }

  /**
   * The request a client request id already filed — over every row, as the unique index counts
   * them: an id once filed is that request's, whoever asks and whatever has happened to it since.
   * Read through `ux_clientRequestId` (`byClientRequestId`), never by scanning the collection: it
   * runs before any permission check, for every filing that carries an id.
   */
  private async findByClientRequestId(
    clientRequestId: string,
  ): Promise<AttendanceRegularizationDoc | null> {
    return AttendanceRegularizationModel.findOne(byClientRequestId(clientRequestId))
      .lean<AttendanceRegularizationDoc>()
      .exec();
  }

  /** A request id already filed: the same filer gets their request, anyone else a 409. */
  private repeated(doc: AttendanceRegularizationDoc, ctx: AuthContext): RegularizationFiling {
    if (String(doc.createdBy) !== ctx.userId) {
      throw new ConflictError(
        'another user already filed a regularization with this clientRequestId',
        ErrorCodes.ATTENDANCE_REGULARIZATION_REQUEST_REUSED,
      );
    }
    return { doc, replayed: true };
  }

  /**
   * The scoped list behind the AT-6 queue screen. `attendance.decideRegularization` at branch
   * scope sees its branch; at organization scope, everything. There is no `own` reading here —
   * `listMine` is that read, resolved from the login link rather than from a filter.
   */
  async list(
    query: ListAttendanceRegularizationsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<AttendanceRegularizationDoc>> {
    return regularizationRepository.listRegularizations(query, scope);
  }

  /** ESS: my own requests — own by construction (the day-record `/me` posture). */
  async listMine(
    userId: string,
    query: ListAttendanceRegularizationsQuery,
  ): Promise<Paginated<AttendanceRegularizationDoc>> {
    const own = await employeeRepository.findByUserIdSystem(userId);
    if (own === null) throw new NotFoundError('no employee is linked to this login');
    return regularizationRepository.listRegularizations({
      ...query,
      employeeId: String(own._id),
    });
  }

  /**
   * The decision worklist, unioned exactly the way Leave's approvals inbox unions it (R9): the
   * requests this caller decides awaiting the MANAGER step, plus — for a decideRegularization holder —
   * everything awaiting the HR step within their scope. A holder also sees the manager step
   * (the deadlock escape), and deciding it still lands on `pendingHr`, never on `approved`.
   */
  async pendingDecisions(
    ctx: AuthContext,
    flags: RegularizationCallerFlags,
    scope: ScopeSelector,
  ): Promise<AttendanceRegularizationDoc[]> {
    const routes = await loadReportingRoutes();
    const reports = await employeeRepository.employedIdsWhere(routes.decidedBy(ctx.userId));
    const managerQueue =
      reports.length === 0 ? [] : await regularizationRepository.findPendingManagerFor(reports);
    const hrQueue = flags.canDecide ? await regularizationRepository.findPendingScoped(scope) : [];

    const seen = new Set<string>();
    const merged: AttendanceRegularizationDoc[] = [];
    for (const doc of [...managerQueue, ...hrQueue]) {
      const key = String(doc._id);
      // A caller never decides their own request (C7) — so it never sits in their worklist.
      if (seen.has(key) || String(doc.createdBy) === ctx.userId) continue;
      seen.add(key);
      merged.push(doc);
    }
    return merged.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async decide(
    ctx: AuthContext,
    flags: RegularizationCallerFlags,
    id: string,
    input: DecideAttendanceRegularization,
  ): Promise<AttendanceRegularizationDoc> {
    const doc = await AttendanceRegularizationModel.findOne({ _id: id, isDeleted: false }).exec();
    if (doc === null) throw new NotFoundError('regularization not found');
    const subject = await employeeRepository.findById(String(doc.employeeId));
    if (subject === null) throw new NotFoundError('employee not found');

    const problem = decisionProblem({
      status: doc.status,
      isSubject: subject.userId !== null && String(subject.userId) === ctx.userId,
      isManager: (await loadReportingRoutes()).deciders(subject).includes(ctx.userId),
      canDecide: flags.canDecide,
    });
    if (problem !== null) throw new ForbiddenError(problem);

    const step = stepOf(doc.status) as 'manager' | 'hr';
    const target = nextStatus(doc.status, input.verdict);

    // Status-conditional + version-conditional: a concurrent decision loses cleanly.
    const decidedFields =
      step === 'manager'
        ? {
            managerDecidedBy: new Types.ObjectId(ctx.userId),
            managerDecidedAt: new Date(),
            managerComment: input.comment ?? null,
          }
        : {
            hrDecidedBy: new Types.ObjectId(ctx.userId),
            hrDecidedAt: new Date(),
            hrComment: input.comment ?? null,
          };
    // Asked again at the last step: the scans that came since may say another date, or that there is
    // none, and a request filed before the date was checked may name the wrong one.
    const day = target === 'approved' ? await this.dayOf(subject, doc) : null;
    const updated = await AttendanceRegularizationModel.findOneAndUpdate(
      { _id: doc._id, status: doc.status, __v: input.version, isDeleted: false },
      {
        $set: {
          status: target,
          ...decidedFields,
          ...(day === null ? {} : { workDate: day.workDate }),
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) {
      throw new BusinessRuleError('the request changed under you — reload and retry');
    }

    let postFreeze = false;
    if (day !== null) {
      postFreeze = await this.apply(ctx, updated, day.reader);
      if (postFreeze) {
        await AttendanceRegularizationModel.updateOne(
          { _id: updated._id },
          { $set: { postFreeze: true } },
        ).exec();
        updated.postFreeze = true;
      }
    }

    await auditService.record({
      entityRef: entityRef(String(updated._id)),
      action: 'attendanceRegularizationDecision',
      changes: [
        { field: 'step', old: null, new: step },
        { field: 'verdict', old: null, new: input.verdict },
        { field: 'status', old: doc.status, new: updated.status },
        ...(dateOnlyIso(updated.workDate) === dateOnlyIso(doc.workDate)
          ? []
          : [
              {
                field: 'workDate',
                old: dateOnlyIso(doc.workDate),
                new: dateOnlyIso(updated.workDate),
              },
            ]),
        ...(postFreeze ? [{ field: 'postFreeze', old: 'false', new: 'true' }] : []),
      ],
    });
    await emit(HrAttendanceEvents.RegularizationDecided, {
      regularizationId: String(updated._id),
      employeeId: String(updated.employeeId),
      workDate: dateOnlyIso(updated.workDate),
      step,
      verdict: input.verdict,
      status: updated.status,
      postFreeze,
    });
    // The manager's approval hands it to HR, who are told now: they were not when it was filed.
    if (updated.status === 'pendingHr') await this.notifyAwaiting(subject, updated);
    await this.notifyDecided(subject, updated);
    return updated.toObject() as AttendanceRegularizationDoc;
  }

  /** The requester withdraws while pending. */
  async cancel(
    ctx: AuthContext,
    id: string,
    version: number,
  ): Promise<AttendanceRegularizationDoc> {
    const doc = await AttendanceRegularizationModel.findOne({ _id: id, isDeleted: false }).exec();
    if (doc === null) throw new NotFoundError('regularization not found');
    if (String(doc.createdBy) !== ctx.userId) {
      throw new ForbiddenError('only the requester may cancel');
    }
    if (stepOf(doc.status) === null) {
      throw new BusinessRuleError('only a pending request can be cancelled');
    }
    const updated = await AttendanceRegularizationModel.findOneAndUpdate(
      { _id: doc._id, status: doc.status, __v: version, isDeleted: false },
      { $set: { status: 'cancelled', cancelledAt: new Date() }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    ).exec();
    if (updated === null) {
      throw new BusinessRuleError('the request changed under you — reload and retry');
    }
    await auditService.record({
      entityRef: entityRef(String(updated._id)),
      action: 'attendanceRegularizationDecision',
      changes: [{ field: 'status', old: doc.status, new: 'cancelled' }],
    });
    return updated.toObject() as AttendanceRegularizationDoc;
  }

  /**
   * The day a proposal is for (`dateOfCorrection`), and how that day and its neighbours are read.
   * Refused when there is no such day without losing another duty, and when the day could not hold
   * both times: approved, it would show neither, or half.
   */
  private async dayOf(
    subject: EmployeeDoc,
    { workDate: filedFor, proposedInAt, proposedOutAt }: Proposal,
  ): Promise<{ workDate: Date; reader: ScanReader }> {
    const reader = await scanReaderFor(
      subject,
      datesAround(proposedInAt).flatMap((date) => [
        date,
        ...CORRECTION_NEIGHBOURS.map((offset) => addDays(date, offset)),
      ]),
    );
    const scans = (
      await punchRepository.listForWindow(subject._id, reader.window.from, reader.window.to)
    ).map(asScan);
    const workDate = dateOfCorrection(
      toDateOnly(filedFor),
      { from: proposedInAt, to: proposedOutAt },
      reader.shiftOn,
      (date) => reader.shows(date, scans),
    );
    if (workDate === null) {
      throw new BusinessRuleError(
        'the day of these times already shows another complete duty, and another has the day beside it',
      );
    }
    const declared = declaredPunches({ workDate, proposedInAt, proposedOutAt });
    if (reader.read(workDate, declared).length !== 2) {
      throw new BusinessRuleError(
        'the proposed times do not fit in one day — check the dates of both',
      );
    }
    return { workDate, reader };
  }

  /**
   * Apply an approved proposal, the ADR-027 way. Returns true when the day was frozen — evidence
   * recorded, row untouched, correction flows forward.
   */
  private async apply(
    ctx: AuthContext,
    doc: AttendanceRegularizationDoc,
    { window, read }: ScanReader,
  ): Promise<boolean> {
    const by = new Types.ObjectId(ctx.userId);
    // The proposal declares the day's punch truth: the scans that are this day's, as the engine
    // reads them, are superseded by the new in-punch. The night before and the night after end and
    // begin hours away and keep theirs.
    const active = await punchRepository.listForWindow(doc.employeeId, window.from, window.to);
    const scans = active.map(asScan);
    const { replaced, changed } = correctionEffect(
      doc.workDate,
      scans,
      declaredPunches(doc).map((p) => ({ ...p, id: null })),
      read,
    );

    const note = `regularization ${String(doc._id)}`;
    const [inPunch] = await AttendancePunchModel.create([
      {
        employeeId: doc.employeeId,
        at: doc.proposedInAt,
        direction: 'in',
        source: 'regularization',
        deviceId: null,
        branchIdAtPunch: doc.branchId,
        importBatchId: null,
        note,
        recordedBy: by,
        workDate: doc.workDate,
        createdBy: by,
        updatedBy: by,
      },
    ]);
    await AttendancePunchModel.create([
      {
        employeeId: doc.employeeId,
        at: doc.proposedOutAt,
        direction: 'out',
        source: 'regularization',
        deviceId: null,
        branchIdAtPunch: doc.branchId,
        importBatchId: null,
        note,
        recordedBy: by,
        workDate: doc.workDate,
        createdBy: by,
        updatedBy: by,
      },
    ]);
    if (replaced.length > 0 && inPunch !== undefined) {
      await AttendancePunchModel.updateMany(
        { _id: { $in: replaced.map((p) => p.id) }, supersededBy: null },
        { $set: { supersededBy: inPunch._id } },
      ).exec();
    }
    // A date that read one of those scans says something else now. `computeDay` refuses a frozen one.
    for (const date of changed) await dayRecordService.computeDay(String(doc.employeeId), date);

    const day = await AttendanceDayModel.findOne({
      employeeId: doc.employeeId,
      workDate: doc.workDate,
      isDeleted: false,
    })
      .select({ frozenAt: 1 })
      .lean<{ frozenAt: Date | null }>()
      .exec();
    if (day !== null && day.frozenAt !== null) return true;

    await dayRecordService.computeDay(String(doc.employeeId), doc.workDate);
    return false;
  }

  /** Tell whoever decides the step the request is on: its deciders, or HR. */
  private async notifyAwaiting(
    subject: EmployeeDoc,
    doc: AttendanceRegularizationDoc,
  ): Promise<void> {
    const deciders =
      doc.status === 'pendingManager'
        ? await loadReportingRoutes().then(
            (routes) => routes.deciders(subject),
            () => [],
          )
        : [];
    const to =
      deciders.length > 0
        ? { userIds: deciders }
        : ({ permission: 'attendance.decideRegularization', scope: 'organization' } as const);
    await notificationsService
      .notify({
        template: HrAttendanceTemplates.RegularizationSubmitted,
        to,
        data: { code: subject.code, workDate: dateOnlyIso(doc.workDate) },
        entityRef: noticeRef(String(doc._id), 'ToDecide'),
      })
      .catch(() => undefined);
  }

  private async notifyDecided(
    subject: EmployeeDoc,
    doc: AttendanceRegularizationDoc,
  ): Promise<void> {
    if (subject.userId === null) return;
    if (doc.status !== 'approved' && doc.status !== 'rejected') return;
    await notificationsService
      .notify({
        template: HrAttendanceTemplates.RegularizationDecided,
        to: { userIds: [String(subject.userId)] },
        data: { workDate: dateOnlyIso(doc.workDate), status: doc.status },
        entityRef: noticeRef(String(doc._id), 'Answer'),
      })
      .catch(() => undefined);
  }
}

export const regularizationService = new RegularizationService();
