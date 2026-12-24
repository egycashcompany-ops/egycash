// «الطاقم الثابت للصراف الآلي» — the standing rows and the page head
// (docs/12-planning/atm-crew-board.md §22.5.3), the day repository's shape
// (crew/crew-assignment.repository.ts).
//
// No data scope here (`{}`): the service decides which branch a caller reads and plans, and applies
// it through the branch's vans — a standing row stores no branch (SC-4). The writes run inside the
// standing save's transaction and hand a duplicate key back as the server's own error.
import { type AtmStandingOrdinal } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { AtmStandingCrewHeadModel, type AtmStandingCrewHeadDoc } from './standing-crew-head.model';
import {
  AtmStandingCrewModel,
  storedOrdinal,
  type AtmStandingCrewDoc,
} from './standing-crew.model';

/** Ids as the query takes them; an id that is not one names nothing. */
const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

/** The order rows were added in. */
const byCreation = { createdAt: 1, _id: 1 } as const;

class AtmStandingCrewRepository extends BaseRepository<AtmStandingCrewDoc> {
  constructor() {
    super(AtmStandingCrewModel, {});
  }

  /**
   * The live rows of one standing crew on these vans, in creation order (`ux_vehicle_ordinal_slot`).
   * The first's are asked with null, which also matches a row saved before there were two (§26).
   */
  async liveForVehicles(
    vehicleIds: readonly string[],
    ordinal: AtmStandingOrdinal,
    session?: ClientSession,
  ): Promise<AtmStandingCrewDoc[]> {
    const vans = objectIds(vehicleIds);
    if (vans.length === 0) return [];
    return this.model
      .find({ vehicleId: { $in: vans }, ordinal: storedOrdinal(ordinal), isDeleted: false })
      .sort(byCreation)
      .session(session ?? null)
      .lean<AtmStandingCrewDoc[]>()
      .exec();
  }

  /** The live rows these ids name, whatever their van or crew — the save's ids (standing step 2). */
  async liveByIds(ids: readonly string[], session?: ClientSession): Promise<AtmStandingCrewDoc[]> {
    const rows = objectIds(ids);
    if (rows.length === 0) return [];
    return this.model
      .find({ _id: { $in: rows }, isDeleted: false })
      .session(session ?? null)
      .lean<AtmStandingCrewDoc[]>()
      .exec();
  }

  /** The page's head — one crew of one branch: its version, 0 before the page's first save. */
  async headVersion(branchId: string, ordinal: AtmStandingOrdinal): Promise<number> {
    const head = await AtmStandingCrewHeadModel.findOne({
      branchId: new Types.ObjectId(branchId),
      ordinal: storedOrdinal(ordinal),
      isDeleted: false,
    })
      .select({ version: 1 })
      .lean<{ version: number }>()
      .exec();
    return head?.version ?? 0;
  }

  /**
   * The compare-and-set on the page head, inside the save's transaction (the day head's shape): from
   * version 0 the head is created at 1 — a duplicate key means another desk's first save got there
   * first; from N it moves to N + 1 only while it still reads N. Null — stale.
   */
  async moveHead(
    branchId: string,
    ordinal: AtmStandingOrdinal,
    expected: number,
    by: string,
    session: ClientSession,
  ): Promise<AtmStandingCrewHeadDoc | null> {
    const page = { branchId: new Types.ObjectId(branchId), ordinal: storedOrdinal(ordinal) };
    const userId = new Types.ObjectId(by);
    if (expected === 0) {
      try {
        const [head] = await AtmStandingCrewHeadModel.create(
          [{ ...page, version: 1, createdBy: userId, updatedBy: userId }],
          { session },
        );
        return head === undefined ? null : (head.toObject() as AtmStandingCrewHeadDoc);
      } catch (error) {
        if ((error as { code?: unknown }).code === 11000) return null;
        throw error;
      }
    }
    return AtmStandingCrewHeadModel.findOneAndUpdate(
      { ...page, version: expected, isDeleted: false },
      { $inc: { version: 1, __v: 1 }, $set: { updatedBy: userId } },
      { returnDocument: 'after', session },
    )
      .lean<AtmStandingCrewHeadDoc>()
      .exec();
  }

  /** A row the save did not name, or sent empty: soft-deleted (the audit trail keeps it). */
  async softDeleteRow(id: Types.ObjectId, by: string, session: ClientSession): Promise<void> {
    const userId = new Types.ObjectId(by);
    await this.model
      .updateOne(
        { _id: id, isDeleted: false },
        {
          $set: { isDeleted: true, deletedAt: new Date(), deletedBy: userId, updatedBy: userId },
          $inc: { __v: 1 },
        },
        { session },
      )
      .exec();
  }

  /**
   * A van's saved row out of its slot for the van's other row of the same save to take
   * (`AtmVanSlots`); its own write follows in the transaction, and sets both back. Its own id stands
   * for the van meanwhile: two rows set aside at once must not meet in the unique index either.
   */
  async leaveVanSlot(id: string, session: ClientSession): Promise<void> {
    await this.model
      .updateOne(
        { _id: new Types.ObjectId(id), isDeleted: false },
        { $set: { vehicleId: new Types.ObjectId(id) }, $unset: { vanSlot: 1 } },
        { session },
      )
      .exec();
  }

  /** A saved row's next state. The server's error is rethrown. */
  async writeRow(
    id: Types.ObjectId,
    set: Partial<AtmStandingCrewDoc>,
    by: string,
    session: ClientSession,
  ): Promise<AtmStandingCrewDoc> {
    const updated = await this.model
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      )
      .lean<AtmStandingCrewDoc>()
      .exec();
    if (updated === null) throw new Error(`the standing row ${String(id)} is gone inside its save`);
    return updated;
  }

  /** A new row. The server's error is rethrown. */
  async insertRow(
    data: Partial<AtmStandingCrewDoc>,
    by: string,
    session: ClientSession,
  ): Promise<AtmStandingCrewDoc> {
    const userId = new Types.ObjectId(by);
    const [doc] = await this.model.create([{ ...data, createdBy: userId, updatedBy: userId }], {
      session,
    });
    if (doc === undefined) throw new Error('a standing row create returned no document');
    return doc.toObject() as AtmStandingCrewDoc;
  }
}

export const atmStandingCrewRepository = new AtmStandingCrewRepository();
