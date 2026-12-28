// Registered phone data access (D13). The branch axis is the EMPLOYEE's, as on a punch.
import { Types, type QueryFilter } from 'mongoose';
import { type MobileDeviceStatus, type Paginated } from '@ecms/contracts';
import { type BaseDocFields } from '../../../../shared/base/base.model';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { MobileDeviceModel, type MobileDeviceDoc } from './mobile-device.model';

export interface MobileDeviceListFilter {
  status?: MobileDeviceStatus | undefined;
  employeeId?: string | undefined;
  /**
   * The employees a search (`q`, code or name) resolved to — resolved by the caller against the
   * employee registry, so this collection never holds a copy of anybody's name. An empty list
   * matches nothing; absent means no search.
   */
  employeeIds?: readonly string[] | undefined;
}

/** Which one-phone rule refused a registration (the unique indexes on the model). */
export type MobileDeviceDuplicate = 'activeEmployee' | 'credential' | 'key';

/** The fields a registration writes — everything but what the base model stamps. */
export type NewMobileDevice = Omit<MobileDeviceDoc, keyof BaseDocFields | 'status'>;

/**
 * The rule an `E11000` names, by its key: `ux_active_employee` (the person already has an active
 * phone), `ux_credentialId`, `ux_active_keyId` (the phone is another employee's registered
 * phone). Null for anything that is not a duplicate of these.
 */
export const mobileDeviceDuplicateOf = (error: unknown): MobileDeviceDuplicate | null => {
  if (typeof error !== 'object' || error === null) return null;
  const { code, keyPattern } = error as { code?: unknown; keyPattern?: unknown };
  if (code !== 11000 || typeof keyPattern !== 'object' || keyPattern === null) return null;
  const fields = Object.keys(keyPattern);
  if (fields.length !== 1) return null;
  switch (fields[0]) {
    case 'employeeId':
      return 'activeEmployee';
    case 'credentialId':
      return 'credential';
    case 'keyId':
      return 'key';
    default:
      return null;
  }
};

class MobileDeviceRepository extends BaseRepository<MobileDeviceDoc> {
  constructor() {
    // The axis is the employee's branch at registration: a branch reader sees the phones of the
    // people they reach. Declared, because an undeclared axis widens silently (BaseRepository).
    super(MobileDeviceModel, { branchField: 'employeeBranchId', softDelete: true });
  }

  /**
   * The person's active phone, or null. A System read: the caller is the person's own request
   * (the employee is resolved from the token, never from the body) or the punch itself.
   */
  async findActiveForEmployeeSystem(employeeId: string): Promise<MobileDeviceDoc | null> {
    return MobileDeviceModel.findOne({
      employeeId: new Types.ObjectId(employeeId),
      status: 'active',
      isDeleted: false,
    })
      .lean<MobileDeviceDoc>()
      .exec();
  }

  /** Everybody with a phone registered now. Unscoped: the caller narrows by its own read. */
  async registeredEmployeeIdsSystem(): Promise<string[]> {
    const ids = await MobileDeviceModel.distinct('employeeId', {
      status: 'active',
      isDeleted: false,
    }).exec();
    return ids.map(String);
  }

  /**
   * A phone registered by its owner, `active` at once. The unique indexes decide a race and a
   * reuse — two registrations at the same moment, a key or credential some phone already holds —
   * and the answer names which rule refused, so the caller can say «you already have a phone»
   * apart from «this credential is taken». (`create` would fold all three into one conflict.)
   */
  async createActive(
    doc: NewMobileDevice,
    by: string,
  ): Promise<{ created: MobileDeviceDoc } | { duplicate: MobileDeviceDuplicate }> {
    const actor = new Types.ObjectId(by);
    try {
      const [created] = await MobileDeviceModel.create([
        { ...doc, status: 'active', createdBy: actor, updatedBy: actor },
      ]);
      if (created === undefined) throw new Error('mobile device create returned no document');
      return { created: created.toObject<MobileDeviceDoc>() };
    } catch (error) {
      const duplicate = mobileDeviceDuplicateOf(error);
      if (duplicate !== null) return { duplicate };
      throw error;
    }
  }

  /**
   * The key of the browser a registered phone confirmed itself in takes the place of the one the
   * registration held, with the name that browser gives the phone. Answers the registration as it
   * was at that moment (of two confirmations at once, each names the key it replaced itself). Null
   * when HR has removed the phone meanwhile; `duplicate` when the key is another active
   * registration's.
   */
  async rebindKey(
    id: Types.ObjectId | string,
    key: Pick<MobileDeviceDoc, 'keyId' | 'publicKey' | 'label'>,
    by: string,
  ): Promise<{ replaced: MobileDeviceDoc } | { duplicate: MobileDeviceDuplicate } | null> {
    try {
      const replaced = await MobileDeviceModel.findOneAndUpdate(
        { _id: new Types.ObjectId(String(id)), status: 'active', isDeleted: false },
        { $set: { ...key, updatedBy: new Types.ObjectId(by) } },
        { returnDocument: 'before' },
      )
        .lean<MobileDeviceDoc>()
        .exec();
      return replaced === null ? null : { replaced };
    } catch (error) {
      const duplicate = mobileDeviceDuplicateOf(error);
      if (duplicate !== null) return { duplicate };
      throw error;
    }
  }

  /** Every phone the person has registered, newest first — active and revoked alike. */
  async listForEmployeeSystem(employeeId: string): Promise<MobileDeviceDoc[]> {
    return MobileDeviceModel.find({ employeeId: new Types.ObjectId(employeeId), isDeleted: false })
      .sort({ registeredAt: -1, _id: -1 })
      .lean<MobileDeviceDoc[]>()
      .exec();
  }

  /** HR's list: one status tab, a person, or a search — newest registration first. */
  async listFiltered(
    filter: MobileDeviceListFilter,
    page: { page: number; pageSize: number },
    scope: ScopeSelector,
  ): Promise<Paginated<MobileDeviceDoc>> {
    const clauses: QueryFilter<MobileDeviceDoc>[] = [];
    if (filter.status !== undefined) clauses.push({ status: filter.status });
    if (filter.employeeId !== undefined) {
      clauses.push({ employeeId: new Types.ObjectId(filter.employeeId) });
    }
    if (filter.employeeIds !== undefined) {
      clauses.push({ employeeId: { $in: filter.employeeIds.map((id) => new Types.ObjectId(id)) } });
    }
    return this.list({
      filter: clauses.length === 0 ? {} : { $and: clauses },
      page: page.page,
      pageSize: page.pageSize,
      sortBy: 'registeredAt',
      sortDir: 'desc',
      sortableFields: ['registeredAt'],
      scope,
    });
  }

  /**
   * HR removes an active phone. Atomic on the status: a phone already removed is not removed
   * twice (null), and two HR clicks cannot both record a reason. The employee may then register a
   * new phone — the one-active rule no longer holds this row.
   */
  async revoke(
    id: string,
    input: { by: string | null; reason: string; at: Date },
  ): Promise<MobileDeviceDoc | null> {
    const by = input.by === null ? null : new Types.ObjectId(input.by);
    return MobileDeviceModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), status: 'active', isDeleted: false },
      {
        $set: {
          status: 'revoked',
          revokedAt: input.at,
          revokedBy: by,
          reason: input.reason,
          updatedBy: by,
        },
      },
      { returnDocument: 'after' },
    )
      .lean<MobileDeviceDoc>()
      .exec();
  }

  /**
   * The authenticator's counter after a verified fingerprint — written even when a later check
   * refuses the punch, because the authenticator has already moved on.
   */
  async updateCounter(id: Types.ObjectId | string, counter: number): Promise<void> {
    await MobileDeviceModel.updateOne(
      { _id: new Types.ObjectId(String(id)) },
      { $set: { counter } },
    ).exec();
  }

  /** The last accepted punch the phone signed — HR's «last punch» column. */
  async touchLastPunch(id: Types.ObjectId | string, at: Date): Promise<void> {
    await MobileDeviceModel.updateOne(
      { _id: new Types.ObjectId(String(id)) },
      { $set: { lastPunchAt: at } },
    ).exec();
  }
}

export const mobileDeviceRepository = new MobileDeviceRepository();
