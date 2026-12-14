// Data access for status-officer groups. A leaf: the service, the grant sync and the officer reads
// all read through it.
import { Types, type UpdateQuery } from 'mongoose';
import { StatusOfficerGroupModel, type StatusOfficerGroupDoc } from './group.model';

const LIVE = { isDeleted: false } as const;

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

export const statusOfficerGroupRepository = {
  /** Every live group, by name — the settings tab lists them all; there are tens, not thousands. */
  async listLive(): Promise<StatusOfficerGroupDoc[]> {
    return StatusOfficerGroupModel.find(LIVE)
      .sort({ name: 1 })
      .lean<StatusOfficerGroupDoc[]>()
      .exec();
  },

  /** The live, ACTIVE groups — the only ones that select anybody or grant anything. */
  async listActive(): Promise<StatusOfficerGroupDoc[]> {
    return StatusOfficerGroupModel.find({ ...LIVE, isActive: true })
      .sort({ name: 1 })
      .lean<StatusOfficerGroupDoc[]>()
      .exec();
  },

  /** The live, active groups that name this EMPLOYEE as an officer. */
  async activeForOfficer(employeeId: string): Promise<StatusOfficerGroupDoc[]> {
    if (!Types.ObjectId.isValid(employeeId)) return [];
    return StatusOfficerGroupModel.find({
      ...LIVE,
      isActive: true,
      officerEmployeeIds: oid(employeeId),
    })
      .sort({ name: 1 })
      .lean<StatusOfficerGroupDoc[]>()
      .exec();
  },

  /** Is this employee an officer of at least one live, active group? What the grant follows. */
  async isOfficerAnywhere(employeeId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(employeeId)) return false;
    const found = await StatusOfficerGroupModel.exists({
      ...LIVE,
      isActive: true,
      officerEmployeeIds: oid(employeeId),
    });
    return found !== null;
  },

  /** Every employee an active group names — the boot reconcile's population. */
  async allOfficerIds(): Promise<string[]> {
    const ids = await StatusOfficerGroupModel.distinct('officerEmployeeIds', {
      ...LIVE,
      isActive: true,
    }).exec();
    return ids.map((id) => String(id));
  },

  async findById(id: string): Promise<StatusOfficerGroupDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return StatusOfficerGroupModel.findOne({ _id: oid(id), ...LIVE })
      .lean<StatusOfficerGroupDoc>()
      .exec();
  },

  async create(
    input: Omit<
      StatusOfficerGroupDoc,
      | '_id'
      | '__v'
      | 'createdAt'
      | 'updatedAt'
      | 'schemaVersion'
      | 'isDeleted'
      | 'deletedAt'
      | 'deletedBy'
    >,
  ): Promise<StatusOfficerGroupDoc> {
    const doc = await StatusOfficerGroupModel.create(input);
    return doc.toObject() as StatusOfficerGroupDoc;
  },

  /**
   * Update at a known version. `null` when the row moved underneath the caller (or is gone), which
   * the service answers with a stale-document conflict rather than overwriting an edit it never saw.
   */
  async updateAtVersion(
    id: string,
    version: number,
    patch: UpdateQuery<StatusOfficerGroupDoc>,
  ): Promise<StatusOfficerGroupDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return StatusOfficerGroupModel.findOneAndUpdate(
      { _id: oid(id), ...LIVE, __v: version },
      { ...patch, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    )
      .lean<StatusOfficerGroupDoc>()
      .exec();
  },

  /** Soft delete: a decision recorded through a group keeps pointing at a row that still exists. */
  async softDelete(id: string, by: string): Promise<StatusOfficerGroupDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return StatusOfficerGroupModel.findOneAndUpdate(
      { _id: oid(id), ...LIVE },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: oid(by), updatedBy: oid(by) } },
      { returnDocument: 'after' },
    )
      .lean<StatusOfficerGroupDoc>()
      .exec();
  },

  /** Is another live group already called this (folded)? */
  async nameTaken(nameKey: string, exceptId?: string): Promise<boolean> {
    const found = await StatusOfficerGroupModel.exists({
      ...LIVE,
      nameKey,
      ...(exceptId === undefined || !Types.ObjectId.isValid(exceptId)
        ? {}
        : { _id: { $ne: oid(exceptId) } }),
    });
    return found !== null;
  },
};
