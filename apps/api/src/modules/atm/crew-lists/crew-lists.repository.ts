// The three lists of ATM's crews — sectors, their lines and the types (docs/12-planning/
// atm-crew-lists.md §4). Company reference data: which branch a caller may read or change is the
// service's question, asked of each sector's branch.
import { Types, type ClientSession, type Model } from 'mongoose';
import { type BaseDocFields } from '../../../shared/base/base.model';
import { BaseRepository } from '../../../shared/base/base.repository';
import { AtmCrewLineModel, type AtmCrewLineDoc } from './crew-line.model';
import { AtmCrewSectorModel, type AtmCrewSectorDoc } from './crew-sector.model';
import { AtmCrewTypeModel, type AtmCrewTypeDoc } from './crew-type.model';

type Placed = BaseDocFields & { sortOrder: number };

const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  [...new Set(ids)].map((id) => new Types.ObjectId(id));

/** A list kept in a dragged order: every place a number, the creation order breaking a tie. */
class OrderedRepository<T extends Placed> extends BaseRepository<T> {
  constructor(model: Model<T>) {
    super(model, {});
  }

  /** The live documents matching `filter`, in their order, stopped ones included. */
  async inOrder(filter: Record<string, unknown> = {}, session?: ClientSession): Promise<T[]> {
    return this.model
      .find({ ...filter, isDeleted: false })
      .sort({ sortOrder: 1, _id: 1 })
      .session(session ?? null)
      .lean<T[]>()
      .exec();
  }

  async liveByIds(ids: readonly string[]): Promise<T[]> {
    return ids.length === 0 ? [] : this.inOrder({ _id: { $in: objectIds(ids) } });
  }

  /** The place after the last one. */
  async nextPlace(filter: Record<string, unknown> = {}, session?: ClientSession): Promise<number> {
    const last = await this.model
      .findOne({ ...filter, isDeleted: false })
      .sort({ sortOrder: -1 })
      .select({ sortOrder: 1 })
      .session(session ?? null)
      .lean<{ sortOrder: number }>()
      .exec();
    return last === null ? 0 : last.sortOrder + 1;
  }

  /** Give each document its place. No version moves: an order is nobody's edit of the document. */
  async place(places: readonly { id: Types.ObjectId; at: number }[], by: string): Promise<void> {
    if (places.length === 0) return;
    const updatedBy = new Types.ObjectId(by);
    await this.model.bulkWrite(
      places.map(({ id, at }) => ({
        updateOne: { filter: { _id: id }, update: { $set: { sortOrder: at, updatedBy } } },
      })) as Parameters<Model<T>['bulkWrite']>[0],
    );
  }
}

class AtmCrewSectorRepository extends OrderedRepository<AtmCrewSectorDoc> {
  constructor() {
    super(AtmCrewSectorModel);
  }
  /** The sectors of these branches and those with no branch, in order. */
  async ofBranches(branchIds: readonly string[]): Promise<AtmCrewSectorDoc[]> {
    return this.inOrder({ branchId: { $in: [null, ...objectIds(branchIds)] } });
  }
}

class AtmCrewLineRepository extends OrderedRepository<AtmCrewLineDoc> {
  constructor() {
    super(AtmCrewLineModel);
  }
  async ofSectors(
    sectorIds: readonly string[],
    session?: ClientSession,
  ): Promise<AtmCrewLineDoc[]> {
    return sectorIds.length === 0
      ? []
      : this.inOrder({ sectorId: { $in: objectIds(sectorIds) } }, session);
  }
  /** Take these keys off the sector's other lines: a name now used again is no longer a former one. */
  async forgetKeys(
    sectorId: Types.ObjectId,
    keys: readonly string[],
    session: ClientSession,
  ): Promise<void> {
    await this.model
      .updateMany(
        { sectorId, isDeleted: false, formerKeys: { $in: [...keys] } },
        { $pull: { formerKeys: { $in: [...keys] } } },
        { session },
      )
      .exec();
  }
}

export const atmCrewSectorRepository = new AtmCrewSectorRepository();
export const atmCrewLineRepository = new AtmCrewLineRepository();
export const atmCrewTypeRepository = new OrderedRepository<AtmCrewTypeDoc>(AtmCrewTypeModel);
