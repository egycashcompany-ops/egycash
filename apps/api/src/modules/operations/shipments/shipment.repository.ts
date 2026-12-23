import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  OPERATIONS_SHIPMENT_STATUSES,
  type OperationsShipmentType,
  type Paginated,
} from '@ecms/contracts';
import { BaseRepository, type ListParams } from '../../../shared/base/base.repository';
import { OperationsShipmentModel, type OperationsShipmentDoc } from './shipment.model';

/**
 * Which union a board read means — the two screens that answer "which shipments belong to these
 * days" answer it differently since Round 8:
 *
 *   · `day`     — THE DAY BOARD: daily shipments COLLECTED on the days, plus secured shipments due
 *                 for DELIVERY on them, whatever their stage («اليوم التشغيلى هيظهر فيها اليومى
 *                 والمحصنة اللى اليوم بتاعها فى اليوم اللى هتخرج فيه»). The legacy board kept only
 *                 the secured ones already out of the vault (`status: [1,3]`, Q10); the owner asked
 *                 for every one due that day, so the desk sees today's محصنات from the moment they
 *                 are booked, coloured by their stage.
 *   · `history` — THE HISTORY and the deleted list: the same dailies, plus secured shipments whose
 *                 COLLECTION or DELIVERY date falls in the range, whatever their stage
 *                 («المفروض الشاشة اللى احنا عملينها history تكون شحنات ومحصنات»).
 */
export type BoardUnion = 'day' | 'history';

/**
 * The union as one filter, shared by the read and the count so the count can never measure a
 * different set than the rows it stands in for. Each branch of the `$or` is served by its own index:
 * `ix_type_collection_date` for the collection-date ones, `ix_type_delivery_date_status` (its
 * `{shipmentType, deliveryDate}` prefix) for the delivery-date one. A secured shipment both collected
 * and delivered in a history range matches two branches and is still ONE document — `$or` is a
 * filter, not a concatenation, so it is listed and counted once.
 *
 * `type` (Round 12) keeps one half of the union — «سجل الخزينة» is the history of the محصنات alone.
 * It drops the other type's BRANCHES rather than adding a condition beside them, so each branch left
 * is still the exact one its index serves, and the count measures the filtered set — the cap is
 * judged on what is shown.
 */
const boardFilter = (
  from: Date,
  toExclusive: Date,
  union: BoardUnion,
  deleted = false,
  type?: OperationsShipmentType,
): QueryFilter<OperationsShipmentDoc> => {
  const range = { $gte: from, $lt: toExclusive };
  const branches: QueryFilter<OperationsShipmentDoc>[] = [
    // The days' collection runs.
    { shipmentType: 'daily', collectionDate: range },
    // Secured shipments due out in the range — any stage.
    { shipmentType: 'secured', deliveryDate: range },
    // …and, over a history, the secured ones collected in it too.
    ...(union === 'history' ? [{ shipmentType: 'secured' as const, collectionDate: range }] : []),
  ];
  return {
    // `deleted` reads the SAME union over the rows that were deleted from those days — the
    // deleted shipments list («اعملى ايقون اقدر اجيب منه اللى اتمسح»). One filter for both, so a row
    // listed there is exactly a row that comes back onto that history when it is restored.
    isDeleted: deleted,
    $or: type === undefined ? branches : branches.filter((b) => b.shipmentType === type),
  };
};

/** What a count over many days' boards reads of a shipment. */
export type OperationsShipmentFacts = Pick<
  OperationsShipmentDoc,
  '_id' | 'shipmentType' | 'status' | 'collectionDate' | 'deliveryDate'
>;

/** Every status a secured shipment can hold before the desk closes it — the open backlog. */
const OPEN_SECURED_STATUSES = OPERATIONS_SHIPMENT_STATUSES.filter((s) => s !== 'completed');

/**
 * THE SECURED SCREEN's set: every secured shipment not completed and not deleted — the legacy
 * `/mohsana` backlog `{type:"محصنة", status:{$ne:1}, deleted:0}` (:657), no date filter. Spelled as
 * an `$in` of the open statuses rather than `$ne`, so `ix_type_status_created` serves both the
 * match and the newest-first order.
 */
const openSecuredFilter: QueryFilter<OperationsShipmentDoc> = {
  isDeleted: false,
  shipmentType: 'secured',
  status: { $in: OPEN_SECURED_STATUSES },
};

/**
 * The secured shipments the vault has not received yet — status draft, not deleted — or, with
 * `collectedBy` (a UTC midnight: the Cairo day "today" stored the date-only way), the receive
 * queue's DEFAULT set (Round 13): the drafts whose collection day has come (on or before it), the
 * ones with a pickup recorded whatever their day (yellow — somebody has it in hand), and the
 * pre-Round-10 rows with no record at all (the service decides those by their pickup leg).
 *
 * `{ pickup: { $ne: null } }` is "a record is written": Mongo reads a missing field as null, so the
 * rows without the field are the third branch's alone. Every branch rides `ix_type_status_created`'s
 * `{shipmentType, status}` prefix, as the whole set did.
 */
const securedDraftFilter = (collectedBy?: Date): QueryFilter<OperationsShipmentDoc> => ({
  isDeleted: false,
  shipmentType: 'secured',
  status: 'draft',
  ...(collectedBy === undefined
    ? {}
    : {
        $or: [
          { collectionDate: { $lte: collectedBy } },
          { pickup: { $ne: null } },
          { pickup: { $exists: false } },
        ],
      }),
});

/**
 * «صرف الخزينة» (Round 10) — every secured shipment IN THE VAULT, or only those whose delivery date
 * is `day` (a UTC midnight — the stored form). Without a day it is served by
 * `ix_type_status_created`; with one, by `ix_type_delivery_date_status`. A shipment with no delivery
 * date matches only the unfiltered form — a day is a question about a date it lacks.
 */
const inVaultFilter = (day: Date | undefined): QueryFilter<OperationsShipmentDoc> => ({
  isDeleted: false,
  shipmentType: 'secured',
  status: 'inVault',
  ...(day === undefined ? {} : { deliveryDate: day }),
});

/**
 * «توزيع المحصنات» (Round 12) — the secured shipments of ONE distribution day (`day`, a UTC
 * midnight): due out on the day and not out yet (draft at any stage, or in the vault), plus the
 * OVERDUE ones still in the vault — due before `today` (Cairo's, a UTC midnight), the rule
 * «محصنات الخزينة» marks «متأخرة» by. Before TODAY, not before `day`: on a later day's screen a
 * shipment due today is not late, it is today's — listing it there would offer today's load to
 * tomorrow's vans. Both branches ride `ix_type_delivery_date_status`. Dispatched and completed
 * ones are gone from the vault and are never here; a draft due another day is that day's.
 */
const distributionFilter = (day: Date, today: Date): QueryFilter<OperationsShipmentDoc> => ({
  isDeleted: false,
  shipmentType: 'secured',
  $or: [
    { deliveryDate: day, status: { $in: ['draft', 'inVault'] } },
    { deliveryDate: { $lt: today }, status: 'inVault' },
  ],
});

/**
 * Round 30 — «توزيع المحصنات» on a PAST day, read as its RECORD: the secured shipments due out on
 * `day` (a UTC midnight), WHATEVER has become of them since — drafts that never reached the vault,
 * ones still in it, ones handed over or delivered — plus `riding`: the shipments whose LIVE delivery
 * leg rides a crew row of that day (an overdue one placed on that day's van has its delivery date
 * moved to the day, so it is usually due on it too). The first branch rides
 * `ix_type_delivery_date_status`, the second the `_id` index.
 */
const distributionRecordFilter = (
  day: Date,
  riding: readonly string[],
): QueryFilter<OperationsShipmentDoc> => ({
  isDeleted: false,
  shipmentType: 'secured',
  $or: [
    { deliveryDate: day },
    ...(riding.length === 0 ? [] : [{ _id: { $in: riding.map((id) => new Types.ObjectId(id)) } }]),
  ],
});

class OperationsShipmentRepository extends BaseRepository<OperationsShipmentDoc> {
  constructor() {
    super(OperationsShipmentModel, {}); // org scoping arrives with the day/board slice if needed
  }

  async listShipments(
    params: Omit<ListParams<OperationsShipmentDoc>, 'sortableFields'> & {
      filter: QueryFilter<OperationsShipmentDoc>;
    },
  ): Promise<Paginated<OperationsShipmentDoc>> {
    return this.list({
      ...params,
      sortableFields: ['collectionDate', 'deliveryDate', 'status', 'createdAt'],
    });
  }

  /**
   * THE DAY BOARD and THE HISTORY — a UNION over two different date fields that cannot be
   * expressed as a filter over one (see `BoardUnion`) — over the half-open range [from, toExclusive).
   * One day of `day` is the day board; a range of `history` is the shipments history.
   *
   * It exists as a repository query, and not as something the client assembles from list calls,
   * because the union IS a business rule: which shipments a desk works on a day. Rebuilding it in
   * React would put a rule back in a browser, which is exactly what this migration is undoing.
   *
   * Newest-first by creation — the legacy `.sort({ input_date: -1 })`.
   */
  async boardInRange(
    from: Date,
    toExclusive: Date,
    union: BoardUnion,
    type?: OperationsShipmentType,
  ): Promise<OperationsShipmentDoc[]> {
    return this.model
      .find(boardFilter(from, toExclusive, union, false, type))
      .sort({ createdAt: -1 })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /**
   * The day boards' own set over a range of days, with only the fields a count reads — the company
   * figures, which walk a month of boards and must not load every shipment's lines for it.
   */
  async boardFactsInRange(from: Date, toExclusive: Date): Promise<OperationsShipmentFacts[]> {
    return this.model
      .find(boardFilter(from, toExclusive, 'day'))
      .select({ shipmentType: 1, status: 1, collectionDate: 1, deliveryDate: 1 })
      .lean<OperationsShipmentFacts[]>()
      .exec();
  }

  /**
   * How many rows `boardInRange` would return, without loading one — so a history range that is
   * too large is refused for the price of an index count, before anything is read or joined.
   */
  async countBoardInRange(
    from: Date,
    toExclusive: Date,
    union: BoardUnion,
    type?: OperationsShipmentType,
  ): Promise<number> {
    return this.model.countDocuments(boardFilter(from, toExclusive, union, false, type)).exec();
  }

  /**
   * The rows DELETED from the history of [from, toExclusive) — the history's union over deleted
   * rows (one type of it with `type`), newest deleted first.
   */
  async deletedBoardInRange(
    from: Date,
    toExclusive: Date,
    type?: OperationsShipmentType,
  ): Promise<OperationsShipmentDoc[]> {
    return this.model
      .find(boardFilter(from, toExclusive, 'history', true, type))
      .sort({ deletedAt: -1, _id: -1 })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /** How many rows `deletedBoardInRange` would return — counted before anything is loaded. */
  async countDeletedBoardInRange(
    from: Date,
    toExclusive: Date,
    type?: OperationsShipmentType,
  ): Promise<number> {
    return this.model.countDocuments(boardFilter(from, toExclusive, 'history', true, type)).exec();
  }

  /** THE SECURED SCREEN — every open secured shipment, newest created first (`openSecuredFilter`). */
  async openSecured(): Promise<OperationsShipmentDoc[]> {
    return this.model
      .find(openSecuredFilter)
      .sort({ createdAt: -1 })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /** How many rows `openSecured` would return — counted before anything is loaded. */
  async countOpenSecured(): Promise<number> {
    return this.model.countDocuments(openSecuredFilter).exec();
  }

  /**
   * The secured shipments the vault has not received yet (status `draft`), newest created first —
   * every one, or with `collectedBy` the receive queue's default set (`securedDraftFilter`).
   */
  async securedDrafts(collectedBy?: Date): Promise<OperationsShipmentDoc[]> {
    return this.model
      .find(securedDraftFilter(collectedBy))
      .sort({ createdAt: -1 })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /** How many rows `securedDrafts(collectedBy)` would return — counted before anything is loaded. */
  async countSecuredDrafts(collectedBy?: Date): Promise<number> {
    return this.model.countDocuments(securedDraftFilter(collectedBy)).exec();
  }

  /**
   * «صرف الخزينة» — the secured shipments in the vault (`inVaultFilter`), in no particular order: the
   * service orders them by delivery date with the undated ones last, which Mongo's ascending sort
   * (nulls first) cannot say.
   */
  async securedInVault(day?: Date): Promise<OperationsShipmentDoc[]> {
    return this.model.find(inVaultFilter(day)).lean<OperationsShipmentDoc[]>().exec();
  }

  /** How many rows `securedInVault` would return — counted before anything is loaded. */
  async countSecuredInVault(day?: Date): Promise<number> {
    return this.model.countDocuments(inVaultFilter(day)).exec();
  }

  /**
   * «توزيع المحصنات» — the shipments of one distribution day (`distributionFilter`; `today` is
   * Cairo's, what «overdue» is judged by), in no particular order: the service orders them
   * (overdue first) over a set the cap bounds.
   */
  async securedForDistribution(day: Date, today: Date): Promise<OperationsShipmentDoc[]> {
    return this.model.find(distributionFilter(day, today)).lean<OperationsShipmentDoc[]>().exec();
  }

  /** How many rows `securedForDistribution` would return — counted before anything is loaded. */
  async countSecuredForDistribution(day: Date, today: Date): Promise<number> {
    return this.model.countDocuments(distributionFilter(day, today)).exec();
  }

  /**
   * Round 30 — a PAST distribution day's record (`distributionRecordFilter`): the shipments due on
   * it, at any status, and those whose live delivery leg rides one of its crew rows (`riding`). In
   * no particular order — the service orders them as it orders a day to come.
   */
  async securedDistributionRecord(
    day: Date,
    riding: readonly string[],
  ): Promise<OperationsShipmentDoc[]> {
    return this.model
      .find(distributionRecordFilter(day, riding))
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /** How many rows `securedDistributionRecord` would return — counted before anything is loaded. */
  async countSecuredDistributionRecord(day: Date, riding: readonly string[]): Promise<number> {
    return this.model.countDocuments(distributionRecordFilter(day, riding)).exec();
  }

  /**
   * THE CAPTAIN'S PICKUP ✓, recorded on the shipment (Round 10) — in the caller's transaction, ONE
   * conditional write: only a live SECURED shipment still in `draft` with NO pickup recorded
   * (`pickup: null` matches the explicit null and a pre-Round-10 row without the field alike). So
   * the desk's ✓ is never overwritten («لو العمليات عملت صح القائد مينفعش يشيلها»), a shipment the
   * vault already has is never touched, and two racing writes cannot both land. The version moves
   * like any other write's, so a desk screen read before it is refused as stale.
   *
   * Returns the updated row, or null when nothing matched — which is not an error: a daily
   * shipment, or one whose pickup someone already recorded, simply keeps what it has.
   */
  async recordCaptainPickup(
    id: string,
    pickup: NonNullable<OperationsShipmentDoc['pickup']>,
    session?: ClientSession,
  ): Promise<OperationsShipmentDoc | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, isDeleted: false, shipmentType: 'secured', status: 'draft', pickup: null },
        { $set: { pickup, updatedBy: pickup.userId }, $inc: { __v: 1 } },
        { returnDocument: 'after', session: session ?? null },
      )
      .lean<OperationsShipmentDoc>()
      .exec();
  }

  /**
   * The soft delete held to the vault's lock AT THE WRITE (Round 10): ONE conditional write that
   * matches only a live shipment that is not locked — a daily one, or a secured one still in
   * `draft` (`isOperationsShipmentLocked`). The service checks the lock first for the plain answer;
   * this closes the moment between that check and the write. A delete carries no version, so
   * without it the vault's ✓ landing in that moment would be deleted over — a shipment off every
   * board with its custody still held.
   *
   * Null when nothing matched (deleted meanwhile, or locked by then); the caller says which.
   */
  async softDeleteUnlocked(id: string, by: string): Promise<OperationsShipmentDoc | null> {
    const actor = new Types.ObjectId(by);
    return this.model
      .findOneAndUpdate(
        {
          _id: id,
          isDeleted: false,
          $or: [{ shipmentType: { $ne: 'secured' } }, { status: 'draft' }],
        },
        {
          $set: { isDeleted: true, deletedAt: new Date(), deletedBy: actor, updatedBy: actor },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean<OperationsShipmentDoc>()
      .exec();
  }

  /**
   * One shipment WHETHER OR NOT it is deleted — the action log answers for a deleted shipment too,
   * so the deleted list can show what happened to a row before it was taken off its board.
   */
  async findAnyById(id: string): Promise<OperationsShipmentDoc | null> {
    const [doc] = await this.findByIdsSystem([id]);
    return doc ?? null;
  }

  /** A set of shipments by id — the vault roll-up joins the money onto its custody rows. */
  async findByIds(ids: string[]): Promise<OperationsShipmentDoc[]> {
    if (ids.length === 0) return [];
    return this.model
      .find({ _id: { $in: ids }, isDeleted: false })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }

  /**
   * Round 25 — «لوحة البنك بفروعه»: of a set of shipments (the period's vault receipts), the LIVE
   * ones billed to ONE bank, and only the fields its branch roll-up reads. The narrowing is the
   * database's — `_id` in the set (the primary index), the bank and `isDeleted` on top — so a
   * bank's dashboard carries that bank's محصنات of the period and nothing else across the wire.
   */
  async findBankBranchFacts(
    ids: string[],
    bankId: string,
  ): Promise<
    Pick<OperationsShipmentDoc, '_id' | 'originBranchId' | 'destinationBranchId' | 'lines'>[]
  > {
    if (ids.length === 0) return [];
    return this.model
      .find({ _id: { $in: ids }, mainBankId: new Types.ObjectId(bankId), isDeleted: false })
      .select({ originBranchId: 1, destinationBranchId: 1, lines: 1 })
      .lean<
        Pick<OperationsShipmentDoc, '_id' | 'originBranchId' | 'destinationBranchId' | 'lines'>[]
      >()
      .exec();
  }

  /**
   * COMPLETED shipments in a range, for the reports — the legacy report `$match` (:4877/:4919).
   *
   * The two types are attributed by DIFFERENT dates: a daily shipment belongs to the month it was
   * COLLECTED, a secured one to the month it was DELIVERED. Reporting both on one field would
   * quietly move money between months, which is why this is a union and not a single filter.
   */
  async completedInRange(from: Date, toExclusive: Date): Promise<OperationsShipmentDoc[]> {
    const range = { $gte: from, $lt: toExclusive };
    return this.model
      .find({
        isDeleted: false,
        status: 'completed',
        $or: [
          { shipmentType: 'daily', collectionDate: range },
          { shipmentType: 'secured', deliveryDate: range },
        ],
      })
      .lean<OperationsShipmentDoc[]>()
      .exec();
  }
}

export const operationsShipmentRepository = new OperationsShipmentRepository();
