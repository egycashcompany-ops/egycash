// The two gate logs (SEC-5, design §3.3, §3.4, §5.4).
//
// ONE ROW, OPENED AND CLOSED. A visit opens when somebody walks in and closes when they walk out;
// an equipment movement opens when a machine leaves and closes when it comes back. Not two rows
// that something pairs up afterwards — which is what makes the module's two hardest questions
// into ordinary filters:
//
//   · «من بالداخل الآن» — the open visits;
//   · «تحت الإصلاح» — the open movements whose exit reason was `repair` (§9 Q5). There is no state
//     for anybody to forget to update, so the report cannot go stale.
//
// WHAT A GUARD TYPES AND WHAT THE SYSTEM FILLS IN. A guard on a gate at two in the morning types a
// name and ticks a box. The serial, the Cairo day, the timestamps, the branch and the names behind
// every id are this service's job — a form that asked for a running number would get a guess.
//
// NAMES ARE RESOLVED FOR READING, never stored. The guard, the authorizing officer and the
// responsible employee are directory ids on the row; their names come from the seam when the sheet
// is read, so a person who marries and changes their name is not two people in the gate book.
import {
  cairoYmd,
  type CloseSecurityEquipmentMovement,
  type CloseSecurityVisitorVisit,
  type ListSecurityEquipmentMovementsQuery,
  type ListSecurityVisitorVisitsQuery,
  type OpenSecurityEquipmentMovement,
  type OpenSecurityVisitorVisit,
  SecurityEvents,
  type Paginated,
  type SecurityEquipmentMovementDto,
  type SecurityVisitorVisitDto,
  type UpdateSecurityVisitorVisit,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../platform/audit';
import { getDirectoryEmployees, getSelfDirectoryEmployee } from '../../../platform/directory';
import { emit } from '../../../platform/kernel/event-bus';
import { departmentRepository } from '../../../platform/organization';
import { publishAuditedChange } from '../../../platform/realtime';
import { BusinessRuleError, ForbiddenError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { mayActForBranch } from '../shared/branch-scope';
import { nextSerial } from '../shared/serial';
import { type SecurityEquipmentMovementDoc, type SecurityVisitorVisitDoc } from './gate-log.model';
import {
  securityEquipmentMovementRepository,
  securityVisitorVisitRepository,
} from './gate-log.repository';

const VISIT_VIEW = 'visitorVisit.view';
const VISIT_CREATE = 'visitorVisit.create';
const VISIT_EDIT = 'visitorVisit.edit';
const EQUIPMENT_VIEW = 'equipmentMovement.view';
const EQUIPMENT_CREATE = 'equipmentMovement.create';
const EQUIPMENT_EDIT = 'equipmentMovement.edit';

const visitRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'securityVisitorVisit',
  entityId: id,
});
const movementRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'securityEquipmentMovement',
  entityId: id,
});

const oid = (id: string | null | undefined): Types.ObjectId | null =>
  id === null || id === undefined ? null : new Types.ObjectId(id);

/**
 * THE BRANCH A ROW BELONGS TO, and the one rule this service has of its own.
 *
 * A gate book is a branch's. An entry names its branch explicitly or takes the writer's own, and
 * either way the writer's grant must reach it — otherwise a clerk in one branch could file visits
 * into another branch's book, which is the only way to put a stranger's name somewhere nobody
 * responsible for that gate would ever look.
 */
const branchFor = (ctx: AuthContext, grant: string, asked: string | undefined): string | null => {
  const branchId = asked ?? ctx.branchId ?? null;
  if (!mayActForBranch(ctx, grant, branchId)) {
    throw new ForbiddenError(`${grant} does not reach this branch`);
  }
  return branchId;
};

/**
 * WHO THE GUARD IS, when the form did not say.
 *
 * The writer's own employee record, through the seam — `AuthContext` carries a USER id and the gate
 * book wants an EMPLOYEE, and the two are linked on HR's side (ADR-017). Null when the writer has
 * no employee record at all (an administrator, an integration), which is honest: the row then says
 * nobody was named rather than naming the wrong person.
 */
const guardOf = async (
  ctx: AuthContext,
  asked: string | undefined,
): Promise<Types.ObjectId | null> => {
  if (asked !== undefined) return new Types.ObjectId(asked);
  const self = await getSelfDirectoryEmployee(ctx.userId);
  return self === null ? null : new Types.ObjectId(self.employeeId);
};

/**
 * What a sheet prints for one person: the name HR answers with, and the code it keys on.
 *
 * Both, because a name is not an identity — «محمد أحمد» is several guards — and the code is the
 * only thing on the row a reader can check against the roster. Neither is stored: they are read
 * through the seam per page, so a guard who marries is not two people in the gate book.
 */
type Person = { nameAr: string; code: string };

/** Every name and code a sheet prints, in one read per page rather than one per row. */
const namesOf = async (
  employeeIds: readonly (Types.ObjectId | null)[],
  departmentIds: readonly (Types.ObjectId | null)[],
): Promise<{ people: Map<string, Person>; departments: Map<string, string> }> => {
  const ids = [...new Set(employeeIds.filter((id) => id !== null).map(String))];
  const depts = [...new Set(departmentIds.filter((id) => id !== null).map(String))];
  const [people, rows] = await Promise.all([
    ids.length === 0 ? new Map() : getDirectoryEmployees(ids),
    depts.length === 0 ? [] : departmentRepository.findByIdsSystem(depts),
  ]);
  return {
    people: new Map(
      [...people].map(([id, person]) => [id, { nameAr: person.fullNameAr, code: person.code }]),
    ),
    departments: new Map(rows.map((row) => [String(row._id), row.name.ar])),
  };
};

const visitDto = (
  doc: SecurityVisitorVisitDoc,
  people: Map<string, Person>,
  departments: Map<string, string>,
): SecurityVisitorVisitDto => ({
  id: String(doc._id),
  serial: doc.serial,
  visitorName: doc.visitorName,
  visitDate: doc.visitDate,
  enteredAt: doc.enteredAt.toISOString(),
  exitedAt: doc.exitedAt === null ? null : doc.exitedAt.toISOString(),
  reason: doc.reason,
  departmentId: doc.departmentId === null ? null : String(doc.departmentId),
  departmentName:
    doc.departmentId === null ? null : (departments.get(String(doc.departmentId)) ?? null),
  cardHeld: doc.cardHeld,
  guardEmployeeId: doc.guardEmployeeId === null ? null : String(doc.guardEmployeeId),
  guardName:
    doc.guardEmployeeId === null ? null : (people.get(String(doc.guardEmployeeId))?.nameAr ?? null),
  guardCode:
    doc.guardEmployeeId === null ? null : (people.get(String(doc.guardEmployeeId))?.code ?? null),
  exitGuardEmployeeId: doc.exitGuardEmployeeId === null ? null : String(doc.exitGuardEmployeeId),
  exitGuardName:
    doc.exitGuardEmployeeId === null
      ? null
      : (people.get(String(doc.exitGuardEmployeeId))?.nameAr ?? null),
  branchId: doc.branchId === null ? null : String(doc.branchId),
  createdAt: doc.createdAt.toISOString(),
  version: doc.__v ?? 0,
});

const movementDto = (
  doc: SecurityEquipmentMovementDoc,
  people: Map<string, Person>,
  departments: Map<string, string>,
): SecurityEquipmentMovementDto => ({
  id: String(doc._id),
  serial: doc.serial,
  equipmentName: doc.equipmentName,
  movementDate: doc.movementDate,
  direction: doc.direction,
  movedAt: doc.movedAt.toISOString(),
  returnedAt: doc.returnedAt === null ? null : doc.returnedAt.toISOString(),
  exitReason: doc.exitReason,
  reason: doc.reason,
  departmentId: doc.departmentId === null ? null : String(doc.departmentId),
  departmentName:
    doc.departmentId === null ? null : (departments.get(String(doc.departmentId)) ?? null),
  authorizedBy: doc.authorizedBy === null ? null : String(doc.authorizedBy),
  authorizedByName:
    doc.authorizedBy === null ? null : (people.get(String(doc.authorizedBy))?.nameAr ?? null),
  authorizedByCode:
    doc.authorizedBy === null ? null : (people.get(String(doc.authorizedBy))?.code ?? null),
  responsibleEmployeeId:
    doc.responsibleEmployeeId === null ? null : String(doc.responsibleEmployeeId),
  responsibleName:
    doc.responsibleEmployeeId === null
      ? null
      : (people.get(String(doc.responsibleEmployeeId))?.nameAr ?? null),
  cardHeld: doc.cardHeld,
  guardEmployeeId: doc.guardEmployeeId === null ? null : String(doc.guardEmployeeId),
  guardName:
    doc.guardEmployeeId === null ? null : (people.get(String(doc.guardEmployeeId))?.nameAr ?? null),
  guardCode:
    doc.guardEmployeeId === null ? null : (people.get(String(doc.guardEmployeeId))?.code ?? null),
  branchId: doc.branchId === null ? null : String(doc.branchId),
  createdAt: doc.createdAt.toISOString(),
  version: doc.__v ?? 0,
});

export const securityGateLogService = {
  // ── «حركة الزوار» ──────────────────────────────────────────────────────────────────────────────

  async openVisit(
    ctx: AuthContext,
    input: OpenSecurityVisitorVisit,
  ): Promise<SecurityVisitorVisitDto> {
    const branchId = branchFor(ctx, VISIT_CREATE, input.branchId);
    const enteredAt = input.enteredAt === undefined ? new Date() : new Date(input.enteredAt);
    // The Cairo day, not the server's: a visitor who walks in at 00:30 Cairo belongs on today's
    // sheet, and UTC would still call it yesterday for another hour and a half.
    const visitDate = input.visitDate ?? cairoYmd(enteredAt);
    const serial = await nextSerial('visitor', branchId, Number(visitDate.slice(0, 4)));
    const doc = await securityVisitorVisitRepository.create(
      {
        serial,
        visitorName: input.visitorName,
        visitDate,
        enteredAt,
        exitedAt: null,
        reason: input.reason ?? null,
        departmentId: oid(input.departmentId),
        cardHeld: input.cardHeld,
        // The guard who is writing, unless they named somebody else — on a handover the clerk
        // entering the backlog is not the guard who was on the gate.
        guardEmployeeId: await guardOf(ctx, input.guardEmployeeId),
        exitGuardEmployeeId: null,
        branchId: oid(branchId),
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: visitRef(String(doc._id)),
      action: 'create',
      changes: [{ field: 'visitor', old: null, new: `#${String(serial)}` }],
    });
    // Best-effort (§6): the dashboard's counters react, and a visitor at the gate is not held up
    // because a counter could not be nudged.
    await emit(SecurityEvents.VisitorEntered, {
      visitId: String(doc._id),
      branchId,
      at: enteredAt.toISOString(),
    }).catch(() => undefined);
    this.signalVisit(doc);
    return this.oneVisit(doc);
  },

  /**
   * Close a visit — the second write of the one row (§5.4).
   *
   * A visit that is already closed is a 422 and not a silent overwrite: the second guard pressing
   * it is telling the system something it believes, and «already left at 19:40» is the useful
   * answer. Overwriting would lose when they actually went.
   */
  async closeVisit(
    ctx: AuthContext,
    id: string,
    input: CloseSecurityVisitorVisit,
  ): Promise<SecurityVisitorVisitDto> {
    const scope = scopeSelector(ctx, VISIT_EDIT);
    const before = await securityVisitorVisitRepository.getById(id, scope);
    if (before.exitedAt !== null) {
      throw new BusinessRuleError('this visit is already closed');
    }
    const exitedAt = input.exitedAt === undefined ? new Date() : new Date(input.exitedAt);
    if (exitedAt.getTime() < before.enteredAt.getTime()) {
      // Not a pedantic check: a guard typing yesterday's time on today's sheet would put a visit
      // of negative length in the log, and «how long was he inside» is an incident question.
      throw new BusinessRuleError('a visitor cannot leave before they arrived');
    }
    const updated = await securityVisitorVisitRepository.updateById(
      id,
      {
        exitedAt,
        ...(input.cardHeld === undefined ? {} : { cardHeld: input.cardHeld }),
        exitGuardEmployeeId: await guardOf(ctx, input.exitGuardEmployeeId),
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: visitRef(id),
      action: 'update',
      changes: [{ field: 'exitedAt', old: null, new: exitedAt.toISOString() }],
    });
    await emit(SecurityEvents.VisitorExited, {
      visitId: id,
      branchId: updated.branchId === null ? null : String(updated.branchId),
      at: exitedAt.toISOString(),
    }).catch(() => undefined);
    this.signalVisit(updated);
    return this.oneVisit(updated);
  },

  /** Correct a row — the name as it was misheard, the department, the card. */
  async updateVisit(
    ctx: AuthContext,
    id: string,
    input: UpdateSecurityVisitorVisit,
  ): Promise<SecurityVisitorVisitDto> {
    const scope = scopeSelector(ctx, VISIT_EDIT);
    const { version, ...rest } = input;
    const updated = await securityVisitorVisitRepository.updateById(
      id,
      {
        ...(rest.visitorName === undefined ? {} : { visitorName: rest.visitorName }),
        ...(rest.reason === undefined ? {} : { reason: rest.reason }),
        ...(rest.departmentId === undefined ? {} : { departmentId: oid(rest.departmentId) }),
        ...(rest.cardHeld === undefined ? {} : { cardHeld: rest.cardHeld }),
        ...(rest.guardEmployeeId === undefined
          ? {}
          : { guardEmployeeId: oid(rest.guardEmployeeId) }),
      },
      { by: ctx.userId, version, scope },
    );
    await auditService.record({ entityRef: visitRef(id), action: 'update', changes: [] });
    this.signalVisit(updated);
    return this.oneVisit(updated);
  },

  async listVisits(
    ctx: AuthContext,
    query: ListSecurityVisitorVisitsQuery,
  ): Promise<Paginated<SecurityVisitorVisitDto>> {
    const page = await securityVisitorVisitRepository.listPage(
      query,
      scopeSelector(ctx, VISIT_VIEW),
    );
    const { people, departments } = await namesOf(
      page.items.flatMap((doc) => [doc.guardEmployeeId, doc.exitGuardEmployeeId]),
      page.items.map((doc) => doc.departmentId),
    );
    return { items: page.items.map((doc) => visitDto(doc, people, departments)), meta: page.meta };
  },

  async getVisit(ctx: AuthContext, id: string): Promise<SecurityVisitorVisitDto> {
    return this.oneVisit(
      await securityVisitorVisitRepository.getById(id, scopeSelector(ctx, VISIT_VIEW)),
    );
  },

  async oneVisit(doc: SecurityVisitorVisitDoc): Promise<SecurityVisitorVisitDto> {
    const { people, departments } = await namesOf(
      [doc.guardEmployeeId, doc.exitGuardEmployeeId],
      [doc.departmentId],
    );
    return visitDto(doc, people, departments);
  },

  signalVisit(doc: SecurityVisitorVisitDoc): void {
    publishAuditedChange({
      entityRef: visitRef(String(doc._id)),
      action: 'update',
      at: new Date().toISOString(),
      ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
    });
  },

  // ── «حركة الأجهزة» ─────────────────────────────────────────────────────────────────────────────

  async openMovement(
    ctx: AuthContext,
    input: OpenSecurityEquipmentMovement,
  ): Promise<SecurityEquipmentMovementDto> {
    const branchId = branchFor(ctx, EQUIPMENT_CREATE, input.branchId);
    const movedAt = input.movedAt === undefined ? new Date() : new Date(input.movedAt);
    const movementDate = input.movementDate ?? cairoYmd(movedAt);
    const serial = await nextSerial('equipment', branchId, Number(movementDate.slice(0, 4)));
    const doc = await securityEquipmentMovementRepository.create(
      {
        serial,
        equipmentName: input.equipmentName,
        movementDate,
        direction: input.direction,
        movedAt,
        returnedAt: null,
        exitReason: input.exitReason ?? null,
        reason: input.reason ?? null,
        departmentId: oid(input.departmentId),
        authorizedBy: oid(input.authorizedBy),
        responsibleEmployeeId: oid(input.responsibleEmployeeId),
        cardHeld: input.cardHeld,
        guardEmployeeId: await guardOf(ctx, input.guardEmployeeId),
        branchId: oid(branchId),
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: movementRef(String(doc._id)),
      action: 'create',
      changes: [{ field: 'equipment', old: null, new: `#${String(serial)} ${input.direction}` }],
    });
    await emit(SecurityEvents.EquipmentMoved, {
      movementId: String(doc._id),
      branchId,
      direction: input.direction,
      at: movedAt.toISOString(),
    }).catch(() => undefined);
    this.signalMovement(doc);
    return this.oneMovement(doc);
  },

  /**
   * The machine came back.
   *
   * Only an `out` can be closed: an arrival is already where it is going, and «returning» one
   * would mean the machine left — which the log would then be saying twice, in opposite
   * directions, about the same row. The guard taking it back in is recorded, as on a visit.
   */
  async closeMovement(
    ctx: AuthContext,
    id: string,
    input: CloseSecurityEquipmentMovement,
  ): Promise<SecurityEquipmentMovementDto> {
    const scope = scopeSelector(ctx, EQUIPMENT_EDIT);
    const before = await securityEquipmentMovementRepository.getById(id, scope);
    if (before.direction !== 'out') {
      throw new BusinessRuleError('only equipment that went out can be returned');
    }
    if (before.returnedAt !== null) {
      throw new BusinessRuleError('this equipment has already been returned');
    }
    const returnedAt = input.returnedAt === undefined ? new Date() : new Date(input.returnedAt);
    if (returnedAt.getTime() < before.movedAt.getTime()) {
      throw new BusinessRuleError('equipment cannot come back before it left');
    }
    const updated = await securityEquipmentMovementRepository.updateById(
      id,
      {
        returnedAt,
        ...(input.guardEmployeeId === undefined
          ? {}
          : { guardEmployeeId: oid(input.guardEmployeeId) }),
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: movementRef(id),
      action: 'update',
      changes: [{ field: 'returnedAt', old: null, new: returnedAt.toISOString() }],
    });
    await emit(SecurityEvents.EquipmentMoved, {
      movementId: id,
      branchId: updated.branchId === null ? null : String(updated.branchId),
      direction: 'in',
      at: returnedAt.toISOString(),
    }).catch(() => undefined);
    this.signalMovement(updated);
    return this.oneMovement(updated);
  },

  async listMovements(
    ctx: AuthContext,
    query: ListSecurityEquipmentMovementsQuery,
  ): Promise<Paginated<SecurityEquipmentMovementDto>> {
    const page = await securityEquipmentMovementRepository.listPage(
      query,
      scopeSelector(ctx, EQUIPMENT_VIEW),
    );
    const { people, departments } = await namesOf(
      page.items.flatMap((doc) => [
        doc.guardEmployeeId,
        doc.authorizedBy,
        doc.responsibleEmployeeId,
      ]),
      page.items.map((doc) => doc.departmentId),
    );
    return {
      items: page.items.map((doc) => movementDto(doc, people, departments)),
      meta: page.meta,
    };
  },

  async getMovement(ctx: AuthContext, id: string): Promise<SecurityEquipmentMovementDto> {
    return this.oneMovement(
      await securityEquipmentMovementRepository.getById(id, scopeSelector(ctx, EQUIPMENT_VIEW)),
    );
  },

  async oneMovement(doc: SecurityEquipmentMovementDoc): Promise<SecurityEquipmentMovementDto> {
    const { people, departments } = await namesOf(
      [doc.guardEmployeeId, doc.authorizedBy, doc.responsibleEmployeeId],
      [doc.departmentId],
    );
    return movementDto(doc, people, departments);
  },

  signalMovement(doc: SecurityEquipmentMovementDoc): void {
    publishAuditedChange({
      entityRef: movementRef(String(doc._id)),
      action: 'update',
      at: new Date().toISOString(),
      ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
    });
  },
};
