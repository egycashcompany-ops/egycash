// «القادة والأخصائيون» — the roles, read by employee (docs/12-planning/atm-crew-board.md §9.1).
import { Types } from 'mongoose';
import { type AtmCrewRoleChoice } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { AtmCrewRoleModel, type AtmCrewRoleDoc } from './crew-role.model';

/** Ids as the query takes them; an id that is not one names nobody. */
const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

class AtmCrewRoleRepository extends BaseRepository<AtmCrewRoleDoc> {
  constructor() {
    // A role is a fact about a person, read by employee; the service decides who may read it.
    super(AtmCrewRoleModel, {});
  }

  /** The live roles of these people — one read for a whole board. A person with none is absent. */
  async findByEmployees(employeeIds: readonly string[]): Promise<AtmCrewRoleDoc[]> {
    const ids = objectIds(employeeIds);
    if (ids.length === 0) return [];
    return this.model
      .find({ employeeId: { $in: ids }, isDeleted: false })
      .lean<AtmCrewRoleDoc[]>()
      .exec();
  }

  /** One person's live role, or null. */
  async findByEmployee(employeeId: string): Promise<AtmCrewRoleDoc | null> {
    return this.model
      .findOne({ employeeId: new Types.ObjectId(employeeId), isDeleted: false })
      .lean<AtmCrewRoleDoc>()
      .exec();
  }

  /**
   * Set one person's role — last write wins, as «متطلبات الطاقم» does (DA-13). Answers the row
   * before the write (null when it is new) and after it.
   */
  async upsert(
    employeeId: string,
    role: AtmCrewRoleChoice,
    branchId: string,
    by: string,
  ): Promise<{ before: AtmCrewRoleDoc | null; after: AtmCrewRoleDoc }> {
    const userId = new Types.ObjectId(by);
    const filter = { employeeId: new Types.ObjectId(employeeId), isDeleted: false };
    const before = await this.model
      .findOneAndUpdate(
        filter,
        {
          $set: { role, branchId: new Types.ObjectId(branchId), updatedBy: userId },
          $setOnInsert: { createdBy: userId },
          $inc: { __v: 1 },
        },
        { upsert: true, returnDocument: 'before', setDefaultsOnInsert: true },
      )
      .lean<AtmCrewRoleDoc>()
      .exec();
    const after = await this.model.findOne(filter).lean<AtmCrewRoleDoc>().exec();
    if (after === null) throw new Error('a role just written is not found');
    return { before, after };
  }
}

export const atmCrewRoleRepository = new AtmCrewRoleRepository();
