// «عهدة السلاح» — the weapon register and its custody (SEC-7).
//
// THE CURRENT HOLDER IS DERIVED, EVERY TIME. There is no `holderId` on the row: `openHandover`
// below reads the one entry with no return, and every DTO is built from that. The alternative —
// a denormalized holder kept in step by the two write paths — is the one that silently stops
// agreeing with the history the moment a third path touches the array.
//
// A HANDOVER IS DATED BY THE EVENT, NOT BY THE TYPING. `at` comes from the request, because the
// first thing this register will be asked to hold is a sheet dated 2021 entered in 2026. A
// register that stamped `new Date()` would turn every historical handover into this morning's and
// tell the reader a weapon has been out for a day when it has been out for five years.
//
// THE WEAPON'S BRANCH IS WHAT SCOPES IT, not the holder's. A weapon is an asset with a place: it
// is kept at a branch, it is handed to somebody there, and a branch-scoped reader is responsible
// for the weapons at their branch. That is why `branchId` lives on the weapon and the scope check
// reads it — the holder's own branch is checked too on a handover, so neither side can be used to
// move a weapon out of a reader's reach.
//
// `employeeCode` IS DENORMALIZED at handover and the NAME IS NOT, exactly as the weapon-licence
// register does it: the code is what the register prints and sorts, the name is resolved per page
// through the platform directory (ADR-003 — this module may not read HR's collection).
import { Types } from 'mongoose';
import {
  ymdOf,
  ymdToUtcDate,
  type CreateSecurityWeapon,
  type HandOverSecurityWeapon,
  type ListSecurityWeaponsQuery,
  type Paginated,
  type ReturnSecurityWeapon,
  type SecurityWeaponDetailDto,
  type SecurityWeaponDto,
  type SecurityWeaponFilterOptionsDto,
  type SecurityWeaponHandoverDto,
  type SecurityWeaponHolderDto,
  type UpdateSecurityWeapon,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  getDirectoryEmployees,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { publishAuditedChange } from '../../../platform/realtime';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { mayActForBranch } from '../shared/branch-scope';
import { diffChanges } from '../../../shared/utils/diff';
import { type SecurityWeaponDoc, type SecurityWeaponHandover } from './weapon.model';
import { securityWeaponRepository } from './weapon.repository';

export const WEAPON_VIEW = 'weapon.view';
export const WEAPON_CREATE = 'weapon.create';
export const WEAPON_EDIT = 'weapon.edit';
export const WEAPON_DELETE = 'weapon.delete';
/**
 * Handing a weapon to a man is NOT `weapon.edit`.
 *
 * Correcting a typo in «البيان» and putting a pistol in somebody's hand are different acts with
 * different consequences, and a company that wants a clerk to keep the register tidy without
 * letting them move weapons has no way to say so if both sit behind one key.
 */
export const WEAPON_HANDOVER = 'weapon.handover';

const entityRef = (id: string) => ({ moduleId: 'security', entityType: 'weapon', entityId: id });

/** The one entry nobody has returned — the weapon's current custody, or null in the safe. */
const openHandover = (doc: SecurityWeaponDoc): SecurityWeaponHandover | null =>
  doc.handovers.find((h) => h.returnedAt === null) ?? null;

/** What the audit trail records. The handovers have their own entries; this is the weapon. */
const snapshot = (doc: SecurityWeaponDoc) => ({
  serial: doc.serial,
  model: doc.model,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  notes: doc.notes,
});

const toHandoverDto = (
  h: SecurityWeaponHandover,
  nameAr: string | null,
): SecurityWeaponHandoverDto => ({
  employeeId: String(h.employeeId),
  employeeCode: h.employeeCode,
  employeeNameAr: nameAr,
  at: ymdOf(h.at),
  returnedAt: h.returnedAt === null ? null : ymdOf(h.returnedAt),
  note: h.note,
  returnNote: h.returnNote,
});

const toHolderDto = (
  h: SecurityWeaponHandover,
  nameAr: string | null,
): SecurityWeaponHolderDto => ({
  employeeId: String(h.employeeId),
  employeeCode: h.employeeCode,
  employeeNameAr: nameAr,
  since: ymdOf(h.at),
  note: h.note,
});

/** Doc → DTO. The holder's name is passed in: it is not this collection's to know. */
export const toSecurityWeaponDto = (
  doc: SecurityWeaponDoc,
  names: Map<string, string>,
): SecurityWeaponDto => {
  const open = openHandover(doc);
  return {
    id: String(doc._id),
    serial: doc.serial,
    model: doc.model,
    branchId: doc.branchId === null ? null : String(doc.branchId),
    notes: doc.notes,
    holder: open === null ? null : toHolderDto(open, names.get(String(open.employeeId)) ?? null),
    state: open === null ? 'free' : 'held',
    handoverCount: doc.handovers.length,
    version: doc.__v,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
};

/**
 * The person a handover names, as the write needs them: the id, the code and the branch.
 *
 * An id HR does not know is a bad REFERENCE, so 400 with the field named (API Standards §5, the
 * precedent the weapon-licence register set), not 422: nothing about the company's rules was
 * violated — the request simply names nobody.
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

/** Every refresh signal names the weapon's branch, so a branch-scoped reader hears only theirs. */
const signalWeapon = (doc: SecurityWeaponDoc): void => {
  publishAuditedChange({
    entityRef: entityRef(String(doc._id)),
    action: 'update',
    at: new Date().toISOString(),
    ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
  });
};

class SecurityWeaponService {
  /** Resolve a page's holder names in ONE directory read, never one per row. */
  private async namesFor(docs: readonly SecurityWeaponDoc[]): Promise<Map<string, string>> {
    const ids = new Set<string>();
    for (const doc of docs) for (const h of doc.handovers) ids.add(String(h.employeeId));
    if (ids.size === 0) return new Map();
    const people = await getDirectoryEmployees([...ids]);
    return new Map([...people].map(([id, person]) => [id, person.fullNameAr]));
  }

  /**
   * The register: one page of weapons, each with the man holding it now.
   *
   * A holder the directory cannot answer for KEEPS THEIR ROW with a null name. The row is a fact
   * about a weapon, and hiding it because a name could not be printed would lose the weapon.
   */
  async list(
    query: ListSecurityWeaponsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<SecurityWeaponDto>> {
    const { items, total } = await securityWeaponRepository.search({
      search: query.search,
      models: query.model,
      branchIds: query.branchId,
      state: query.state,
      holderEmployeeId: query.holderEmployeeId,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      page: query.page,
      pageSize: query.pageSize,
      scope: scopeSelector(ctx, WEAPON_VIEW),
    });
    const names = await this.namesFor(items);
    return {
      items: items.map((doc) => toSecurityWeaponDto(doc, names)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems: total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  /** One weapon and its whole life — newest handover first, which is how a history is read. */
  async get(id: string, ctx: AuthContext): Promise<SecurityWeaponDetailDto> {
    const doc = await securityWeaponRepository.getById(id, scopeSelector(ctx, WEAPON_VIEW));
    const names = await this.namesFor([doc]);
    return {
      ...toSecurityWeaponDto(doc, names),
      handovers: [...doc.handovers]
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .map((h) => toHandoverDto(h, names.get(String(h.employeeId)) ?? null)),
    };
  }

  async filterOptions(ctx: AuthContext): Promise<SecurityWeaponFilterOptionsDto> {
    return securityWeaponRepository.filterOptions(scopeSelector(ctx, WEAPON_VIEW));
  }

  /**
   * Enter a weapon into the register.
   *
   * The duplicate serial is refused HERE as well as by the unique index, so the clerk is told
   * «السلاح ده مسجل» rather than being handed a write error — and the index remains the guarantee
   * for the race the check cannot close.
   */
  async create(input: CreateSecurityWeapon, ctx: AuthContext): Promise<SecurityWeaponDto> {
    const branchId = input.branchId ?? null;
    if (!mayActForBranch(ctx, WEAPON_CREATE, branchId)) {
      throw new ForbiddenError('weapon.create does not reach this branch');
    }
    const existing = await securityWeaponRepository.findBySerialSystem(input.serial);
    if (existing !== null) {
      throw new BusinessRuleError('a weapon with this serial is already in the register');
    }
    const doc = await securityWeaponRepository.create(
      {
        serial: input.serial,
        model: input.model,
        branchId: branchId === null ? null : new Types.ObjectId(branchId),
        notes: input.notes ?? null,
        handovers: [],
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    signalWeapon(doc);
    return toSecurityWeaponDto(doc, new Map());
  }

  /**
   * Correct the register. The SERIAL is not editable — the contract does not carry it, and the
   * header there says why: a changed serial is a different weapon, and everything hanging off the
   * row would follow the new number without anybody deciding that.
   */
  async update(
    id: string,
    input: UpdateSecurityWeapon,
    ctx: AuthContext,
  ): Promise<SecurityWeaponDto> {
    const before = await securityWeaponRepository.getById(id);
    const filed = before.branchId === null ? null : String(before.branchId);
    const next = input.branchId === undefined ? filed : (input.branchId ?? null);
    // BOTH branches: a weapon cannot be edited by somebody who reaches neither where it is kept
    // now nor where it is being moved to.
    if (!mayActForBranch(ctx, WEAPON_EDIT, filed) || !mayActForBranch(ctx, WEAPON_EDIT, next)) {
      throw new ForbiddenError('weapon.edit does not reach this branch');
    }
    const updated = await securityWeaponRepository.updateById(
      id,
      {
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.branchId === undefined
          ? {}
          : { branchId: next === null ? null : new Types.ObjectId(next) }),
        ...(input.notes === undefined ? {} : { notes: input.notes ?? null }),
      },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    signalWeapon(updated);
    const names = await this.namesFor([updated]);
    return toSecurityWeaponDto(updated, names);
  }

  /**
   * Hand the weapon to somebody.
   *
   * REFUSED WHILE SOMEBODY ELSE HAS IT (422). A weapon is one object: it cannot be in two hands,
   * and silently closing the previous custody would record a return that nobody performed. The
   * clerk takes it back first, which is the same order the armoury follows.
   *
   * Refused for a leaver, the same way a weapon licence is: handing a weapon to somebody who no
   * longer works here is a mistake about a person, not about a field.
   */
  async handOver(
    id: string,
    input: HandOverSecurityWeapon,
    ctx: AuthContext,
  ): Promise<SecurityWeaponDto> {
    const before = await securityWeaponRepository.getById(id);
    const person = await requireHolder(input.employeeId);
    const filed = before.branchId === null ? null : String(before.branchId);
    // The weapon's branch AND the man's: neither can be used to move a weapon past a reader.
    if (
      !mayActForBranch(ctx, WEAPON_HANDOVER, filed) ||
      !mayActForBranch(ctx, WEAPON_HANDOVER, person.branchId)
    ) {
      throw new ForbiddenError('weapon.handover does not reach this branch');
    }
    if (person.status === 'exited') {
      throw new BusinessRuleError('this employee has left the company');
    }
    if (openHandover(before) !== null) {
      throw new BusinessRuleError('this weapon is already held — take it back first');
    }
    const at = ymdToUtcDate(input.at);
    const handovers: SecurityWeaponHandover[] = [
      ...before.handovers,
      {
        employeeId: new Types.ObjectId(input.employeeId),
        employeeCode: person.code,
        at,
        returnedAt: null,
        note: input.note ?? null,
        returnNote: null,
      },
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    const updated = await securityWeaponRepository.updateById(
      id,
      { handovers },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(
        { holder: openHandover(before)?.employeeCode ?? null },
        { holder: person.code, since: input.at },
      ),
    });
    signalWeapon(updated);
    const names = await this.namesFor([updated]);
    return toSecurityWeaponDto(updated, names);
  }

  /**
   * Take it back into the safe. The entry STAYS, closed with its return date — that is the whole
   * point of keeping handovers as a history rather than as a field.
   */
  async takeBack(
    id: string,
    input: ReturnSecurityWeapon,
    ctx: AuthContext,
  ): Promise<SecurityWeaponDto> {
    const before = await securityWeaponRepository.getById(id);
    const filed = before.branchId === null ? null : String(before.branchId);
    if (!mayActForBranch(ctx, WEAPON_HANDOVER, filed)) {
      throw new ForbiddenError('weapon.handover does not reach this branch');
    }
    const open = openHandover(before);
    if (open === null) {
      throw new BusinessRuleError('this weapon is not held by anybody');
    }
    const returnedAt = ymdToUtcDate(input.at);
    // A return BEFORE the handover would make the register say the weapon came back before it
    // went out. Refused rather than clamped: one of the two dates is wrong and only a human knows
    // which.
    if (returnedAt.getTime() < open.at.getTime()) {
      throw new BusinessRuleError('the return is earlier than the handover');
    }
    const handovers = before.handovers.map((h) =>
      h.returnedAt === null ? { ...h, returnedAt, returnNote: input.note ?? null } : h,
    );
    const updated = await securityWeaponRepository.updateById(
      id,
      { handovers },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges({ holder: open.employeeCode }, { holder: null, returnedAt: input.at }),
    });
    signalWeapon(updated);
    const names = await this.namesFor([updated]);
    return toSecurityWeaponDto(updated, names);
  }

  /**
   * Withdraw a weapon from the register — sold, destroyed, or entered by mistake.
   *
   * REFUSED WHILE SOMEBODY HOLDS IT (422): a weapon that is out with a man is not a row to tidy
   * away, and a register that let it vanish would lose the only record of who has it. Take it
   * back first. Withdrawing frees the serial, which is how a mistyped one is corrected.
   */
  async remove(id: string, ctx: AuthContext): Promise<void> {
    const before = await securityWeaponRepository.getById(id);
    const filed = before.branchId === null ? null : String(before.branchId);
    if (!mayActForBranch(ctx, WEAPON_DELETE, filed)) {
      throw new ForbiddenError('weapon.delete does not reach this branch');
    }
    if (openHandover(before) !== null) {
      throw new BusinessRuleError('this weapon is held — take it back before withdrawing it');
    }
    await securityWeaponRepository.softDeleteById(id, { by: ctx.userId });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: diffChanges(snapshot(before), {}),
    });
    signalWeapon(before);
  }
}

export const securityWeaponService = new SecurityWeaponService();
