import { Types, type Model, type QueryFilter } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { collectionReady } from '../../../shared/base/collection-ready';
import { type MarketingListRowDoc } from './list-row.model';

export class MarketingListRepository<D extends MarketingListRowDoc> extends BaseRepository<D> {
  /** Awaited before every write: `ux_name_key` is the only guard two racing creates meet. */
  readonly ensureCollection: () => Promise<void>;

  constructor(listModel: Model<D>) {
    super(listModel, {}); // the whole company's, so no scope field
    this.ensureCollection = collectionReady(listModel);
  }

  /** Does a live row other than `exceptId` hold this folded name? */
  async nameIsTaken(nameKey: string, exceptId: string | undefined): Promise<boolean> {
    const others = exceptId === undefined ? {} : { _id: { $ne: new Types.ObjectId(exceptId) } };
    return this.exists({ nameKey, ...others } as unknown as QueryFilter<D>);
  }

  /** Every live row, the retired ones too, in the list's own order. */
  async allLive(): Promise<D[]> {
    return this.model
      .find(this.baseFilter(undefined, {}))
      .sort({ sortOrder: 1, 'name.ar': 1 })
      .lean<D[]>()
      .exec();
  }

  /** Every active row: a list is short, and its caller compares them all. */
  async allActive(): Promise<D[]> {
    return this.model
      .find(this.baseFilter(undefined, { isActive: true } as unknown as QueryFilter<D>))
      .lean<D[]>()
      .exec();
  }
}
