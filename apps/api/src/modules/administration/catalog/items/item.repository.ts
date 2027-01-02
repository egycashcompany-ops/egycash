import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { collectionReady } from '../../shared/collection-ready';
import { floorFrom, highestCodePipeline, ITEM_CODE_SERIES } from '../../shared/document-number';
import { AdministrationItemModel, type AdministrationItemDoc } from './item.model';

/** Every live row but `exceptId` — the row being edited never clashes with itself. */
const others = (exceptId: string | undefined): QueryFilter<AdministrationItemDoc> =>
  exceptId === undefined ? {} : { _id: { $ne: new Types.ObjectId(exceptId) } };

/** What a posting reads of an item (`item-posting-facts.ts`). */
type ItemPostingRow = Pick<
  AdministrationItemDoc,
  '_id' | 'unitId' | 'stockTracked' | 'isActive' | 'minQty'
>;

class AdministrationItemRepository extends BaseRepository<AdministrationItemDoc> {
  /** Awaited before every write: `ux_name_key` and `ux_barcode` are what two racing writes meet. */
  readonly ensureCollection = collectionReady(AdministrationItemModel);

  constructor() {
    super(AdministrationItemModel, {}); // organization-wide master data, no scoping (§7.1)
  }

  /** The live item whose folded name is `nameKey`, if any — the early duplicate answer. */
  async findLiveByNameKey(
    nameKey: string,
    exceptId?: string,
  ): Promise<AdministrationItemDoc | null> {
    return this.findOne({ nameKey, ...others(exceptId) });
  }

  /**
   * The live item holding `barcode`. Never asked before a write — `ux_barcode` is the barcode's
   * only check — but after one it refused, to name the field that clashed.
   */
  async findLiveByBarcode(
    barcode: string,
    exceptId?: string,
  ): Promise<AdministrationItemDoc | null> {
    return this.findOne({ barcode, ...others(exceptId) });
  }

  /**
   * The number of the highest code ever given, retired and deleted rows included — a code is never
   * reused — and 0 before the first: the item counter's floor (§2.8).
   */
  async highestCodeNumber(): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestCodePipeline(ITEM_CODE_SERIES))
      .exec();
    return floorFrom(ITEM_CODE_SERIES, rows);
  }

  /** What a posting asks of the items it names, on its session if it has one yet, retired ones included. */
  async postingFacts(
    ids: readonly string[],
    session: ClientSession | null,
  ): Promise<ItemPostingRow[]> {
    return this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select('unitId stockTracked isActive minQty')
      .session(session)
      .lean<ItemPostingRow[]>()
      .exec();
  }

  /**
   * The version of each of `ids` raised by one, in the posting that moved it for the first time.
   * Nothing else of the item changes, so it keeps the instant and the hand of its last edit.
   */
  async markFirstMoved(ids: readonly string[], session: ClientSession): Promise<void> {
    if (ids.length === 0) return;
    await this.model
      .updateMany(
        { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } },
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      )
      .exec();
  }
}

export const administrationItemRepository = new AdministrationItemRepository();
