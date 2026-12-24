// «رخصة مزاولة المهنة» — the professional-licence register (SEC-2, design §3.1/§5.1/§5.2).
//
// The row that answers «فين رخصة فلان؟». SEC-2a prints the packet's letters; this says which step
// the extraction is on, and the five steps are the answer the owner's free-text column never gave.
//
// FOUR RULES, and each one is here rather than in the schema because each needs something the
// request cannot see:
//
//   1. THE CHAIN. A move is checked against `PROFESSIONAL_LICENCE_TRANSITIONS` — forward one step,
//      back one as a correction, and refused only from the two steps the station holds. The schema
//      cannot check it: it does not know the state the licence is leaving.
//   2. A REASON, for a refusal and for a step backwards. Both are what somebody asks about later,
//      and «مرفوضة» with no reason is a dead end on a register whose purpose is saying where a
//      licence is stuck.
//   3. ONE LIVE CYCLE PER PERSON. A cycle ends when the licence is issued and lapsed, or refused;
//      the next extraction is a NEW row, which is what keeps the refused attempt readable beside
//      the one that replaced it.
//   4. THE HOLDER IS READ, NEVER STORED — the same posture the weapon register takes (ADR-003).
//      Two facts are taken from the answer and denormalized: the CODE the register sorts and the
//      BRANCH the read is scoped by.
//
// AND ONE THING IT DOES NOT DO: it never stores «منتهية». `expired` is derived from `expiresAt`
// against the Cairo day the row is read on (§9 Q3), so it cannot be stale.
import { Types, type QueryFilter } from 'mongoose';
import {
  PROFESSIONAL_LICENCE_TRANSITIONS,
  cairoYmd,
  mayMoveLicenceTo,
  ymdOf,
  ymdToUtcDate,
  type ListSecurityProfessionalLicencesQuery,
  type MoveSecurityProfessionalLicence,
  type OpenSecurityProfessionalLicence,
  type Paginated,
  type ProfessionalLicenceStatus,
  type SecurityProfessionalLicenceDto,
  type UpdateSecurityProfessionalLicence,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  getDirectoryEmployees,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { publishAuditedChange } from '../../../platform/realtime';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { diffChanges } from '../../../shared/utils/diff';
import { registerSearchPattern } from '../../../shared/utils/register-search';
import { mayActForBranch } from '../shared/branch-scope';
import {
  type ProfessionalLicenceDocument,
  type SecurityProfessionalLicenceDoc,
} from './licence.model';
import { securityProfessionalLicenceRepository } from './licence.repository';

export const PROFESSIONAL_LICENCE_VIEW = 'professionalLicence.view';
export const PROFESSIONAL_LICENCE_CREATE = 'professionalLicence.create';
export const PROFESSIONAL_LICENCE_EDIT = 'professionalLicence.edit';

const entityRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'professionalLicence',
  entityId: id,
});

/** What the audit trail records — the row, without the ids it would only repeat. */
const snapshot = (doc: SecurityProfessionalLicenceDoc) => ({
  employeeCode: doc.employeeCode,
  licenceNumber: doc.licenceNumber,
  status: doc.status,
  kind: doc.kind,
  issuedAt: doc.issuedAt === null ? null : ymdOf(doc.issuedAt),
  renewedAt: doc.renewedAt === null ? null : ymdOf(doc.renewedAt),
  expiresAt: doc.expiresAt === null ? null : ymdOf(doc.expiresAt),
  policeStation: doc.policeStation,
  notes: doc.notes,
});

/**
 * Is this cycle OVER — so a fresh one may be opened for the person?
 *
 * Refused, or issued and lapsed. An issued licence with NO expiry on file is still live: the
 * register cannot say it has ended, and opening a second cycle against it would put two live
 * extractions on one guard. The same reading the weapon register gives a dateless licence.
 *
 * Pure, and pinned by its spec, because it is the whole of rule 3 and the one line that decides
 * whether the register collects history or duplicates.
 */
export const cycleIsOver = (
  doc: Pick<SecurityProfessionalLicenceDoc, 'status' | 'expiresAt'>,
  today: string,
): boolean => {
  if (doc.status === 'rejected') return true;
  if (doc.status !== 'issued') return false;
  return doc.expiresAt !== null && ymdOf(doc.expiresAt) < today;
};

/** A move that walks the chain backwards — one of the two that must say why. */
export const movesBackwards = (
  from: ProfessionalLicenceStatus,
  to: ProfessionalLicenceStatus,
): boolean => {
  const order = Object.keys(PROFESSIONAL_LICENCE_TRANSITIONS) as ProfessionalLicenceStatus[];
  // `rejected` sits last in the vocabulary but is not "after" `issued`; a move INTO it is the
  // refusal rather than a step, and `reason` is demanded for it in its own right.
  if (to === 'rejected' || from === 'rejected') return false;
  return order.indexOf(to) < order.indexOf(from);
};

const dateOrNull = (value: string | null | undefined, current: Date | null): Date | null => {
  if (value === undefined) return current;
  return value === null ? null : ymdToUtcDate(value);
};

export const toProfessionalLicenceDto = (
  doc: SecurityProfessionalLicenceDoc,
  employeeNameAr: string | null,
  today: string,
): SecurityProfessionalLicenceDto => ({
  id: String(doc._id),
  employeeId: String(doc.employeeId),
  employeeCode: doc.employeeCode,
  employeeNameAr,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  licenceNumber: doc.licenceNumber,
  status: doc.status,
  kind: doc.kind,
  issuedAt: doc.issuedAt === null ? null : ymdOf(doc.issuedAt),
  renewedAt: doc.renewedAt === null ? null : ymdOf(doc.renewedAt),
  expiresAt: doc.expiresAt === null ? null : ymdOf(doc.expiresAt),
  policeStation: doc.policeStation,
  documents: doc.documents.map((entry) => ({
    letterId: String(entry.letterId),
    kind: entry.kind,
    fileId: entry.fileId === null ? null : String(entry.fileId),
    at: entry.at.toISOString(),
  })),
  notes: doc.notes,
  // Derived, never stored (§9 Q3): a licence whose expiry is behind today's Cairo day.
  expired: doc.expiresAt !== null && ymdOf(doc.expiresAt) < today,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
  version: doc.__v,
});

/**
 * The holder, as every write needs them.
 *
 * An id HR does not know is a bad REFERENCE, so 400 with the field named (API Standards §5); a
 * person who has LEFT is a mistake about a person, so 422.
 */
const requireHolder = async (employeeId: string): Promise<DirectoryEmployee> => {
  const person = await getDirectoryEmployee(employeeId);
  if (person === null) {
    throw new ValidationError([
      { field: 'body.employeeId', code: 'UNKNOWN', message: `employee ${employeeId} not found` },
    ]);
  }
  return person;
};

class SecurityProfessionalLicenceService {
  /** Open a licence cycle for somebody — the clerk's own «فتح ملف». */
  async open(
    input: OpenSecurityProfessionalLicence,
    ctx: AuthContext,
  ): Promise<SecurityProfessionalLicenceDoc> {
    const person = await requireHolder(input.employeeId);
    if (!mayActForBranch(ctx, PROFESSIONAL_LICENCE_CREATE, person.branchId)) {
      throw new ForbiddenError(`${PROFESSIONAL_LICENCE_CREATE} does not reach this employee`);
    }
    if (person.status === 'exited') {
      throw new BusinessRuleError('this employee has left the company');
    }
    const today = cairoYmd(new Date());
    const current = await securityProfessionalLicenceRepository.currentForEmployee(
      input.employeeId,
    );
    if (current !== null && !cycleIsOver(current, today)) {
      // Rule 3. Two live cycles on one guard would make «فين رخصة فلان؟» ambiguous, which is the
      // one question this register exists to answer.
      throw new BusinessRuleError(
        `employee ${person.code} already has a licence cycle in progress`,
      );
    }
    const doc = await securityProfessionalLicenceRepository.create(
      {
        employeeId: new Types.ObjectId(input.employeeId),
        employeeCode: person.code,
        branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
        status: 'notStarted',
        ...(input.notes === undefined ? {} : { notes: input.notes }),
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    this.signal(doc);
    return doc;
  }

  /**
   * The same thing on appointment, with nobody pressing anything (§5.1).
   *
   * «بعد تعيين الموظف على طول» — the file opens itself, empty, in `notStarted`. Idempotent (a
   * second event finds the cycle and leaves it), silent about a person who already has one, and it
   * NEVER THROWS: this runs inside HR's event handling, and an employee must not fail to be
   * created because the security module could not open a folder.
   */
  async openOnHire(employeeId: string): Promise<void> {
    try {
      const existing = await securityProfessionalLicenceRepository.currentForEmployee(employeeId);
      if (existing !== null) return;
      const person = await getDirectoryEmployee(employeeId);
      if (person === null || person.status === 'exited') return;
      const doc = await securityProfessionalLicenceRepository.create(
        {
          employeeId: new Types.ObjectId(employeeId),
          employeeCode: person.code,
          branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
          status: 'notStarted',
        },
        { by: null },
      );
      await auditService.record({
        entityRef: entityRef(String(doc._id)),
        action: 'create',
        changes: [{ field: 'openedOnHire', old: null, new: person.code }],
      });
    } catch (error) {
      logger.error({ err: error, employeeId }, 'opening the security licence file on hire failed');
    }
  }

  /** The row's own fields: the stage's dates, the station, the notes. Never the status. */
  async update(
    id: string,
    input: UpdateSecurityProfessionalLicence,
    ctx: AuthContext,
  ): Promise<SecurityProfessionalLicenceDoc> {
    const scope = scopeSelector(ctx, PROFESSIONAL_LICENCE_EDIT);
    const before = await securityProfessionalLicenceRepository.getById(id, scope);
    if (!mayActForBranch(ctx, PROFESSIONAL_LICENCE_EDIT, before.branchId?.toString() ?? null)) {
      throw new ForbiddenError(`${PROFESSIONAL_LICENCE_EDIT} does not reach this licence`);
    }
    const set: Partial<SecurityProfessionalLicenceDoc> = {
      ...(input.licenceNumber === undefined ? {} : { licenceNumber: input.licenceNumber }),
      ...(input.kind === undefined ? {} : { kind: input.kind }),
      ...(input.policeStation === undefined ? {} : { policeStation: input.policeStation }),
      ...(input.notes === undefined ? {} : { notes: input.notes }),
      issuedAt: dateOrNull(input.issuedAt, before.issuedAt),
      renewedAt: dateOrNull(input.renewedAt, before.renewedAt),
      expiresAt: dateOrNull(input.expiresAt, before.expiresAt),
    };
    const updated = await securityProfessionalLicenceRepository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    this.signal(updated);
    return updated;
  }

  /** One step along the chain — the rule the whole register rests on. */
  async move(
    id: string,
    input: MoveSecurityProfessionalLicence,
    ctx: AuthContext,
  ): Promise<SecurityProfessionalLicenceDoc> {
    const scope = scopeSelector(ctx, PROFESSIONAL_LICENCE_EDIT);
    const before = await securityProfessionalLicenceRepository.getById(id, scope);
    if (!mayActForBranch(ctx, PROFESSIONAL_LICENCE_EDIT, before.branchId?.toString() ?? null)) {
      throw new ForbiddenError(`${PROFESSIONAL_LICENCE_EDIT} does not reach this licence`);
    }
    // Rule 1 — 422, not 400: the request is well formed, and what refuses it is the state the
    // licence is in (API Standards).
    if (!mayMoveLicenceTo(before.status, input.status)) {
      throw new BusinessRuleError(`a licence at ${before.status} cannot move to ${input.status}`);
    }
    // Rule 2 — a refusal and a correction both have to say why.
    const needsReason = input.status === 'rejected' || movesBackwards(before.status, input.status);
    if (needsReason && (input.reason ?? '').trim() === '') {
      throw new ValidationError([
        {
          field: 'body.reason',
          code: 'REQUIRED',
          message:
            input.status === 'rejected'
              ? 'say why the station refused it'
              : 'say why the licence is going back a step',
        },
      ]);
    }
    const updated = await securityProfessionalLicenceRepository.updateById(
      id,
      { status: input.status },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [
        { field: 'status', old: before.status, new: input.status },
        ...(input.reason === undefined ? [] : [{ field: 'reason', old: null, new: input.reason }]),
      ],
    });
    this.signal(updated);
    return updated;
  }

  /**
   * SEC-2a's letter, filed against this person's live cycle.
   *
   * Called by the letters feature as each letter is produced, so the packet assembles itself: the
   * clerk picks people and presses «تحرير», and the four papers appear on the cycles they belong
   * to. Nothing to do for somebody with no live cycle — a letter can be produced for anybody, and
   * a cycle is not created as a side effect of printing.
   */
  async attachLetter(
    employeeId: string,
    letter: { id: string; kind: ProfessionalLicenceDocument['kind']; fileId: string | null },
  ): Promise<void> {
    try {
      const current = await securityProfessionalLicenceRepository.currentForEmployee(employeeId);
      if (current === null || cycleIsOver(current, cairoYmd(new Date()))) return;
      if (current.documents.some((entry) => String(entry.letterId) === letter.id)) return;
      await securityProfessionalLicenceRepository.pushDocument(String(current._id), {
        letterId: new Types.ObjectId(letter.id),
        kind: letter.kind,
        fileId: letter.fileId === null ? null : new Types.ObjectId(letter.fileId),
        at: new Date(),
      });
    } catch (error) {
      // The letter stands on its own; only the link is missing, and the clerk can see the letter
      // in its own register either way.
      logger.error({ err: error, employeeId, letter: letter.id }, 'linking the letter failed');
    }
  }

  async list(
    query: ListSecurityProfessionalLicencesQuery,
    ctx: AuthContext,
  ): Promise<Paginated<SecurityProfessionalLicenceDto>> {
    const clauses: QueryFilter<SecurityProfessionalLicenceDoc>[] = [];
    if (query.status !== undefined) clauses.push({ status: query.status });
    if (query.kind !== undefined) clauses.push({ kind: query.kind });
    if (query.branchId !== undefined) {
      clauses.push({ branchId: new Types.ObjectId(query.branchId) });
    }
    if (query.expiringBefore !== undefined) {
      // On or before that day, and only rows that HAVE an expiry: a cycle still being extracted
      // carries none, and saying so is what documents the intent.
      clauses.push({ expiresAt: { $ne: null, $lte: ymdToUtcDate(query.expiringBefore) } });
    }
    const pattern = query.search === undefined ? null : registerSearchPattern(query.search);
    if (pattern !== null) {
      clauses.push({ $or: [{ employeeCode: pattern }, { licenceNumber: pattern }] });
    }

    const page = await securityProfessionalLicenceRepository.list({
      filter: clauses.length === 0 ? {} : { $and: clauses },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy === 'code' ? 'employeeCode' : query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['employeeCode', 'expiresAt', 'status', 'createdAt'],
      scope: scopeSelector(ctx, PROFESSIONAL_LICENCE_VIEW),
    });
    return { items: await this.withNames(page.items), meta: page.meta };
  }

  /** Every cycle of one person, newest first — their file, and the history behind it. */
  async listByEmployee(
    employeeId: string,
    ctx: AuthContext,
  ): Promise<SecurityProfessionalLicenceDto[]> {
    return this.withNames(
      await securityProfessionalLicenceRepository.listByEmployee(
        employeeId,
        scopeSelector(ctx, PROFESSIONAL_LICENCE_VIEW),
      ),
    );
  }

  async get(id: string, ctx: AuthContext): Promise<SecurityProfessionalLicenceDto> {
    const doc = await securityProfessionalLicenceRepository.getById(
      id,
      scopeSelector(ctx, PROFESSIONAL_LICENCE_VIEW),
    );
    const [dto] = await this.withNames([doc]);
    return dto as SecurityProfessionalLicenceDto;
  }

  /** The holders' names, once for the whole page — never stored on the row (ADR-003). */
  private async withNames(
    docs: readonly SecurityProfessionalLicenceDoc[],
  ): Promise<SecurityProfessionalLicenceDto[]> {
    const today = cairoYmd(new Date());
    if (docs.length === 0) return [];
    const people = await getDirectoryEmployees(docs.map((doc) => String(doc.employeeId)));
    return docs.map((doc) =>
      toProfessionalLicenceDto(doc, people.get(String(doc.employeeId))?.fullNameAr ?? null, today),
    );
  }

  /** The register refreshes for whoever may read it — with the branch as well as without. */
  private signal(doc: SecurityProfessionalLicenceDoc): void {
    publishAuditedChange({
      entityRef: entityRef(String(doc._id)),
      action: 'update',
      at: new Date().toISOString(),
      ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
    });
  }
}

export const securityProfessionalLicenceService = new SecurityProfessionalLicenceService();
