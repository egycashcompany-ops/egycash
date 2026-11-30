// «رخص السلاح» — the weapon-licence register (SEC-3, ADR-042).
//
// The first thing this module STORES. Everything SEC-1 showed was HR's, read through the directory;
// a weapon licence is the security department's own record, and ADR-042 is where that was settled.
//
// Three things this service is careful about:
//
// THE HOLDER IS READ, NEVER STORED. `employeeId` names somebody in HR's collection, which this
// module may not reach (ADR-003). So every write resolves them through the platform directory, and
// takes two facts from the answer: the CODE the register prints and the BRANCH the read is scoped
// by. Both are denormalized onto the row and refreshed on every write — the model header says why.
//
// THE HALVES ARE KEPT CLEAN. A company-held licence carries «مؤمنة/مؤقتة», an issue date and a
// renewal date; a personal one carries «إعفاء ق م» and «تم التجديد». The EXPIRY is both halves'
// (the contract header says why — 123 personal licences in the live data carry one). The contract
// refuses the wrong half at the edge; here, when a clerk CORRECTS the ownership of an existing
// row, the half that no longer applies is cleared — otherwise the row would keep «إعفاء ق م» for a
// company weapon, and a report counting exemptions would count it.
//
// A WRITE IS JUDGED ON THE HOLDER'S BRANCH, not on the row's. They are the same thing by
// construction (the branch IS the holder's), and saying it this way means the check happens before
// anything is written rather than after.
import { Types, type FilterQuery } from 'mongoose';
import {
  ymdOf,
  ymdToUtcDate,
  type CreateSecurityWeaponLicense,
  type ListSecurityWeaponLicensesQuery,
  type Paginated,
  type UpdateSecurityWeaponLicense,
  type SecurityWeaponLicenseDto,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  getDirectoryEmployees,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { publishAuditedChange } from '../../../platform/realtime';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { keyReachesBranch, scopeSelector, type AuthContext } from '../../../shared/types';
import { diffChanges } from '../../../shared/utils/diff';
import { registerSearchPattern } from '../../../shared/utils/register-search';
import { type SecurityWeaponLicenseDoc } from './weapon-license.model';
import { securityWeaponLicenseRepository } from './weapon-license.repository';

export const WEAPON_LICENSE_VIEW = 'weaponLicense.view';
export const WEAPON_LICENSE_CREATE = 'weaponLicense.create';
export const WEAPON_LICENSE_EDIT = 'weaponLicense.edit';
export const WEAPON_LICENSE_DELETE = 'weaponLicense.delete';

const entityRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'weaponLicense',
  entityId: id,
});

/** What the audit trail records — the stored row, without the ids it would only repeat. */
const snapshot = (doc: SecurityWeaponLicenseDoc) => ({
  employeeCode: doc.employeeCode,
  ownership: doc.ownership,
  weaponRef: doc.weaponRef,
  notes: doc.notes,
  kind: doc.kind,
  issuedAt: doc.issuedAt === null ? null : ymdOf(doc.issuedAt),
  renewedAt: doc.renewedAt === null ? null : ymdOf(doc.renewedAt),
  expiresAt: doc.expiresAt === null ? null : ymdOf(doc.expiresAt),
  militaryExemption: doc.militaryExemption,
  renewed: doc.renewed,
});

/** `null`/`undefined` both mean "no date on file"; anything else is a 'YYYY-MM-DD' the contract passed. */
const dateOrNull = (ymd: string | null | undefined): Date | null =>
  ymd === null || ymd === undefined ? null : ymdToUtcDate(ymd);

const flagOrNull = (value: boolean | null | undefined): boolean | null => value ?? null;

/**
 * Exported: the row as the half that owns it, with the OTHER half nulled.
 *
 * One function for create and update, so a corrected ownership cannot leave a stale date behind in
 * one path and not the other. Pure, and its spec pins exactly that.
 */
export const halvesOf = (
  input: Pick<
    CreateSecurityWeaponLicense,
    'ownership' | 'kind' | 'issuedAt' | 'renewedAt' | 'expiresAt' | 'militaryExemption' | 'renewed'
  >,
): Pick<
  SecurityWeaponLicenseDoc,
  'kind' | 'issuedAt' | 'renewedAt' | 'expiresAt' | 'militaryExemption' | 'renewed'
> =>
  input.ownership === 'company'
    ? {
        kind: input.kind ?? null,
        issuedAt: dateOrNull(input.issuedAt),
        renewedAt: dateOrNull(input.renewedAt),
        expiresAt: dateOrNull(input.expiresAt),
        militaryExemption: null,
        renewed: null,
      }
    : {
        kind: null,
        issuedAt: null,
        renewedAt: null,
        // KEPT, not nulled: the expiry belongs to both halves (the contract header says why), so
        // correcting a licence from company to personal must not throw its expiry away.
        expiresAt: dateOrNull(input.expiresAt),
        militaryExemption: flagOrNull(input.militaryExemption),
        renewed: flagOrNull(input.renewed),
      };

/**
 * May this caller write a licence for somebody HR places in this branch?
 *
 * `keyReachesBranch` is the platform's own rule — the grant must reach the branch AS A WHOLE, the
 * test IT's places apply to a write. Delegated rather than recomputed from a scope selector: that
 * selector carries the caller's HOME branch whatever their scope, so comparing against it would
 * quietly let an `own`-scoped grant write for everybody in their own branch.
 *
 * A branchless employee — HR has placed them nowhere — is reachable only by an organization-wide
 * grant. The alternative would be letting any branch's clerk write them, which is the open
 * direction, and this module's posture is the closed one.
 */
const mayWriteForBranch = (ctx: AuthContext, grant: string, branchId: string | null): boolean => {
  if (branchId === null) return ctx.permissions[grant] === 'organization';
  return keyReachesBranch(ctx, grant, branchId);
};

/**
 * The holder, as every write needs them: the person, their code and their branch.
 *
 * An id HR does not know is a bad REFERENCE, so 400 with the field named (API Standards §5 — the
 * precedent IT's places set for an unknown branch), not 422: nothing about the company's rules was
 * violated, the request simply names nobody.
 */
const requireHolder = async (employeeId: string): Promise<DirectoryEmployee> => {
  const person = await getDirectoryEmployee(employeeId);
  if (person === null) {
    throw new ValidationError([
      { field: 'body.employeeId', code: 'UNKNOWN', message: 'employee not found' },
    ]);
  }
  return person;
};

/**
 * Every refresh signal names the row's branch: a branch-scoped `weaponLicense.view` holder joins
 * only their branches' rooms, and a licence filed under no branch announces itself to the
 * organization-wide room alone (the posture IT's places take).
 */
const signalLicence = (doc: SecurityWeaponLicenseDoc): void => {
  publishAuditedChange({
    entityRef: entityRef(String(doc._id)),
    action: 'update',
    at: new Date().toISOString(),
    ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
  });
};

/** Doc → DTO. The name is passed in: it is not this collection's to know (ADR-042 §2). */
export const toSecurityWeaponLicenseDto = (
  doc: SecurityWeaponLicenseDoc,
  employeeNameAr: string | null,
): SecurityWeaponLicenseDto => ({
  id: String(doc._id),
  employeeId: String(doc.employeeId),
  employeeCode: doc.employeeCode,
  employeeNameAr,
  ownership: doc.ownership,
  weaponRef: doc.weaponRef,
  notes: doc.notes,
  kind: doc.kind,
  issuedAt: doc.issuedAt === null ? null : ymdOf(doc.issuedAt),
  renewedAt: doc.renewedAt === null ? null : ymdOf(doc.renewedAt),
  expiresAt: doc.expiresAt === null ? null : ymdOf(doc.expiresAt),
  militaryExemption: doc.militaryExemption,
  renewed: doc.renewed,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

class SecurityWeaponLicenseService {
  /**
   * The register: one page, each row carrying the holder's name.
   *
   * The name is resolved through ONE directory read for the whole page, never one per row. A person
   * the directory cannot answer for shows a null name and keeps their row — a licence is a fact
   * about a weapon, and dropping the row because a name could not be printed would hide it.
   */
  async list(
    query: ListSecurityWeaponLicensesQuery,
    ctx: AuthContext,
  ): Promise<Paginated<SecurityWeaponLicenseDto>> {
    const clauses: FilterQuery<SecurityWeaponLicenseDoc>[] = [];
    if (query.ownership !== undefined) clauses.push({ ownership: query.ownership });
    if (query.kind !== undefined) clauses.push({ kind: query.kind });
    if (query.employeeId !== undefined) {
      clauses.push({ employeeId: new Types.ObjectId(query.employeeId) });
    }
    if (query.branchId !== undefined) {
      clauses.push({ branchId: new Types.ObjectId(query.branchId) });
    }
    if (query.expiringBefore !== undefined) {
      // On or before that day, and only rows that HAVE an expiry: a personal licence carries none,
      // and `{$lte: date}` would not match a null anyway — saying it is what documents the intent.
      clauses.push({ expiresAt: { $ne: null, $lte: ymdToUtcDate(query.expiringBefore) } });
    }
    const pattern = query.search === undefined ? null : registerSearchPattern(query.search);
    if (pattern !== null) {
      clauses.push({ $or: [{ employeeCode: pattern }, { weaponRef: pattern }] });
    }
    const page = await securityWeaponLicenseRepository.list({
      filter: clauses.length === 0 ? {} : { $and: clauses },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['expiresAt', 'createdAt'],
      scope: scopeSelector(ctx, WEAPON_LICENSE_VIEW),
    });
    return { items: await this.withNames(page.items), meta: page.meta };
  }

  /** Every licence of one person — the weapon section of their security file. */
  async listByEmployee(employeeId: string, ctx: AuthContext): Promise<SecurityWeaponLicenseDto[]> {
    const docs = await securityWeaponLicenseRepository.listByEmployee(
      employeeId,
      scopeSelector(ctx, WEAPON_LICENSE_VIEW),
    );
    return this.withNames(docs);
  }

  async get(id: string, ctx: AuthContext): Promise<SecurityWeaponLicenseDto> {
    const doc = await securityWeaponLicenseRepository.getById(
      id,
      scopeSelector(ctx, WEAPON_LICENSE_VIEW),
    );
    const holderId = String(doc.employeeId);
    const people = await getDirectoryEmployees([holderId]);
    return toSecurityWeaponLicenseDto(doc, people.get(holderId)?.fullNameAr ?? null);
  }

  /**
   * File a licence for somebody.
   *
   * Refused for an employee who has LEFT (422): the department extracts a licence for a guard who
   * works here, and a request to extract one for a leaver is a mistake about a person, not about a
   * field. Editing an existing row is NOT refused — a licence an exited employee held is still a
   * fact the register records, and so is the backfill's copy of it (which never comes through here).
   */
  async create(
    input: CreateSecurityWeaponLicense,
    ctx: AuthContext,
  ): Promise<SecurityWeaponLicenseDto> {
    const person = await requireHolder(input.employeeId);
    if (!mayWriteForBranch(ctx, WEAPON_LICENSE_CREATE, person.branchId)) {
      throw new ForbiddenError('weaponLicense.create does not reach this employee’s branch');
    }
    if (person.status === 'exited') {
      throw new BusinessRuleError('this employee has left the company');
    }
    const doc = await securityWeaponLicenseRepository.create(
      {
        employeeId: new Types.ObjectId(input.employeeId),
        employeeCode: person.code,
        branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
        ownership: input.ownership,
        weaponRef: input.weaponRef ?? null,
        notes: input.notes ?? null,
        ...halvesOf(input),
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    signalLicence(doc);
    return this.oneWithName(doc, person);
  }

  /**
   * Correct a licence. The holder never changes (the contract takes no `employeeId`), so the
   * denormalized code and branch are REFRESHED from the directory rather than recomputed from the
   * input: a holder who has since changed branch is corrected here, which is the bargain the model
   * header names.
   */
  async update(
    id: string,
    input: UpdateSecurityWeaponLicense,
    ctx: AuthContext,
  ): Promise<SecurityWeaponLicenseDto> {
    const before = await securityWeaponLicenseRepository.getById(id);
    const holderId = String(before.employeeId);
    // Judged on the branch the row is filed under AND the one the holder is in now, so a row that
    // has drifted cannot be edited by somebody neither branch's grant reaches.
    const person = await getDirectoryEmployee(holderId);
    const filedBranch = before.branchId === null ? null : String(before.branchId);
    if (
      !mayWriteForBranch(ctx, WEAPON_LICENSE_EDIT, filedBranch) ||
      !mayWriteForBranch(ctx, WEAPON_LICENSE_EDIT, person?.branchId ?? filedBranch)
    ) {
      throw new ForbiddenError('weaponLicense.edit does not reach this employee’s branch');
    }
    const updated = await securityWeaponLicenseRepository.updateById(
      id,
      {
        ...(person === null
          ? {}
          : {
              employeeCode: person.code,
              branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
            }),
        ownership: input.ownership,
        weaponRef: input.weaponRef ?? null,
        notes: input.notes ?? null,
        ...halvesOf(input),
      },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    signalLicence(updated);
    return this.oneWithName(updated, person);
  }

  /**
   * Withdraw a licence from the register — a soft delete, like every business record here: a weapon
   * licence that was wrongly filed is removed from the register, and the trail of it filed and
   * withdrawn stays.
   */
  async remove(id: string, ctx: AuthContext): Promise<void> {
    const before = await securityWeaponLicenseRepository.getById(id);
    const filedBranch = before.branchId === null ? null : String(before.branchId);
    if (!mayWriteForBranch(ctx, WEAPON_LICENSE_DELETE, filedBranch)) {
      throw new ForbiddenError('weaponLicense.delete does not reach this employee’s branch');
    }
    await securityWeaponLicenseRepository.softDeleteById(id, { by: ctx.userId });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: diffChanges(snapshot(before), {}),
    });
    signalLicence(before);
  }

  /** One row whose holder is already in hand — no second directory read. */
  private oneWithName(
    doc: SecurityWeaponLicenseDoc,
    person: DirectoryEmployee | null,
  ): SecurityWeaponLicenseDto {
    return toSecurityWeaponLicenseDto(doc, person?.fullNameAr ?? null);
  }

  /** ONE directory read for the whole page, whatever its length. */
  private async withNames(
    docs: readonly SecurityWeaponLicenseDoc[],
  ): Promise<SecurityWeaponLicenseDto[]> {
    if (docs.length === 0) return [];
    const people = await getDirectoryEmployees([
      ...new Set(docs.map((doc) => String(doc.employeeId))),
    ]);
    return docs.map((doc) =>
      toSecurityWeaponLicenseDto(doc, people.get(String(doc.employeeId))?.fullNameAr ?? null),
    );
  }
}

export const securityWeaponLicenseService = new SecurityWeaponLicenseService();
