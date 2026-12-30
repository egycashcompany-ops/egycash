// «اسم الشهرة» — the nicknames, read by employee (docs/12-planning/atm-crew-board.md §27).
import { Types } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { isDuplicateKeyError } from '../../../shared/base/index-sync';
import { AtmCrewNicknameModel, type AtmCrewNicknameDoc } from './crew-nickname.model';

/** Ids as the query takes them; an id that is not one names nobody. */
const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

class AtmCrewNicknameRepository extends BaseRepository<AtmCrewNicknameDoc> {
  constructor() {
    // A fact about a person, read by employee, as the role is; the service decides who may read it.
    super(AtmCrewNicknameModel, {});
  }

  /** employeeId → «اسم الشهرة», one read for a whole list. A person with none is absent. */
  async namesOf(employeeIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const ids = objectIds(employeeIds);
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ employeeId: { $in: ids }, isDeleted: false })
      .select({ employeeId: 1, nickname: 1 })
      .lean<Pick<AtmCrewNicknameDoc, 'employeeId' | 'nickname'>[]>()
      .exec();
    return new Map(
      rows.flatMap((row): [string, string][] =>
        row.nickname === null ? [] : [[String(row.employeeId), row.nickname]],
      ),
    );
  }

  /**
   * Set one person's nickname, or take it back (null) — last write wins, as the role's does (DA-13).
   * Answers the row before the write (null when it is new) and the row's id.
   */
  async upsert(
    employeeId: string,
    nickname: string | null,
    branchId: string,
    by: string,
  ): Promise<{ before: AtmCrewNicknameDoc | null; id: string }> {
    const userId = new Types.ObjectId(by);
    const filter = { employeeId: new Types.ObjectId(employeeId), isDeleted: false };
    const write = (): Promise<AtmCrewNicknameDoc | null> =>
      this.model
        .findOneAndUpdate(
          filter,
          {
            $set: { nickname, branchId: new Types.ObjectId(branchId), updatedBy: userId },
            $setOnInsert: { createdBy: userId },
            $inc: { __v: 1 },
          },
          { upsert: true, returnDocument: 'before', setDefaultsOnInsert: true },
        )
        .lean<AtmCrewNicknameDoc>()
        .exec();
    // Two desks naming one person for the first time together: the second insert is refused by
    // `ux_employee`, and the row it lost to is there now, so the same write is an update of it.
    const before = await write().catch((error: unknown) => {
      if (!isDuplicateKeyError(error)) throw error;
      return write();
    });
    if (before !== null) return { before, id: String(before._id) };
    const created = await this.model
      .findOne(filter)
      .select({ _id: 1 })
      .lean<Pick<AtmCrewNicknameDoc, '_id'>>()
      .exec();
    if (created === null) throw new Error('a nickname just written is not found');
    return { before, id: String(created._id) };
  }
}

export const atmCrewNicknameRepository = new AtmCrewNicknameRepository();
