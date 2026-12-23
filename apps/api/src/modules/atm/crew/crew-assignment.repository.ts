// «لوحة تشغيلة الصراف الآلي» — the rows of a day and the day head (docs/12-planning/atm-crew-board.md
// §8.2, §8.9).
//
// No data scope here (`{}`): the service decides which branch a caller reads and plans, and every
// read below names its branches or reads the whole date for the company-wide checks (DA-18).
// The writes run inside the save's transaction and hand a duplicate key back as the server's own
// error, so the save can say which row met `ux_date_vehicle_slot` (§8.7 step 10).
import { ATM_CREW_SLOT_FIELDS } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { AtmCrewAssignmentModel, type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { AtmCrewDayModel, type AtmCrewDayDoc } from './crew-day.model';

/** The order rows were added in — what the board lists van-less rows and off-roster vans by. */
const byCreation = { createdAt: 1, _id: 1 } as const;

class AtmCrewAssignmentRepository extends BaseRepository<AtmCrewAssignmentDoc> {
  constructor() {
    super(AtmCrewAssignmentModel, {});
  }

  /** The live rows of the branch's board on the date, in creation order (`ix_branch_date`). */
  async liveForBranchDay(
    branchId: string,
    date: string,
    session?: ClientSession,
  ): Promise<AtmCrewAssignmentDoc[]> {
    return this.model
      .find({ branchId: new Types.ObjectId(branchId), date, isDeleted: false })
      .sort(byCreation)
      .session(session ?? null)
      .lean<AtmCrewAssignmentDoc[]>()
      .exec();
  }

  /** Every live row of the date, every branch's (`ix_date`) — the save's company-wide checks. */
  async liveForDate(date: string, session?: ClientSession): Promise<AtmCrewAssignmentDoc[]> {
    return this.model
      .find({ date, isDeleted: false })
      .sort(byCreation)
      .session(session ?? null)
      .lean<AtmCrewAssignmentDoc[]>()
      .exec();
  }

  /** The live rows of these days that seat the person, whatever the branch, main before evening. */
  async liveForPerson(
    employeeId: string,
    dates: readonly string[],
  ): Promise<AtmCrewAssignmentDoc[]> {
    const person = new Types.ObjectId(employeeId);
    return this.model
      .find({
        date: { $in: [...dates] },
        isDeleted: false,
        $or: ATM_CREW_SLOT_FIELDS.map((field) => ({ [field]: person })),
      })
      .sort({ date: 1, ...byCreation })
      .lean<AtmCrewAssignmentDoc[]>()
      .exec();
  }

  /** The heads of these branches' saved days (`ux_branch_date`); a day never saved has none. */
  async dayHeads(branchIds: readonly string[], dates: readonly string[]): Promise<AtmCrewDayDoc[]> {
    if (branchIds.length === 0) return [];
    return AtmCrewDayModel.find({
      branchId: { $in: branchIds.map((id) => new Types.ObjectId(id)) },
      date: { $in: [...dates] },
      isDeleted: false,
    })
      .lean<AtmCrewDayDoc[]>()
      .exec();
  }

  /** The day went out (§25) — its id, or null: not saved, or out already. The first stamp stays. */
  async stampReleased(
    branchId: string,
    date: string,
    stamp: Pick<AtmCrewDayDoc, 'releasedAt' | 'crewToldAt'>,
    session: ClientSession,
  ): Promise<string | null> {
    const head = await AtmCrewDayModel.findOneAndUpdate(
      { branchId: new Types.ObjectId(branchId), date, isDeleted: false, releasedAt: null },
      { $set: stamp, $inc: { __v: 1 } },
      { returnDocument: 'after', session },
    )
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }>()
      .exec();
    return head === null ? null : String(head._id);
  }

  /** Everybody on a day out has been told. */
  async markCrewTold(branchId: string, date: string, at: Date): Promise<void> {
    await AtmCrewDayModel.updateOne(
      { branchId: new Types.ObjectId(branchId), date, isDeleted: false },
      { $set: { crewToldAt: at }, $inc: { __v: 1 } },
    ).exec();
  }

  /** The day head — its version, and when the day went out; null when the day was never saved. */
  async dayHead(branchId: string, date: string): Promise<AtmCrewDayDoc | null> {
    return AtmCrewDayModel.findOne({
      branchId: new Types.ObjectId(branchId),
      date,
      isDeleted: false,
    })
      .lean<AtmCrewDayDoc>()
      .exec();
  }

  /**
   * The compare-and-set on the day head, inside the save's transaction (the zone set's shape,
   * map/zone.service.ts): from version 0 the head is created at 1 — a duplicate key means another
   * desk's first save got there first; from N it moves to N + 1 only while it still reads N. Null
   * — stale.
   */
  async moveDayHead(
    branchId: string,
    date: string,
    expected: number,
    by: string,
    session: ClientSession,
  ): Promise<AtmCrewDayDoc | null> {
    const branch = new Types.ObjectId(branchId);
    const userId = new Types.ObjectId(by);
    if (expected === 0) {
      try {
        const [head] = await AtmCrewDayModel.create(
          [{ branchId: branch, date, version: 1, createdBy: userId, updatedBy: userId }],
          { session },
        );
        return head === undefined ? null : (head.toObject() as AtmCrewDayDoc);
      } catch (error) {
        if ((error as { code?: unknown }).code === 11000) return null;
        throw error;
      }
    }
    return AtmCrewDayModel.findOneAndUpdate(
      { branchId: branch, date, version: expected, isDeleted: false },
      { $inc: { version: 1, __v: 1 }, $set: { updatedBy: userId } },
      { returnDocument: 'after', session },
    )
      .lean<AtmCrewDayDoc>()
      .exec();
  }

  /** A row the save did not name: soft-deleted (the audit trail and any reader by id keep it). */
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
   * A saved row out of its van's slot for another row of the same save to take (`AtmVanSlots`); its
   * own write follows in the transaction, and sets both back.
   */
  async leaveVanSlot(id: string, session: ClientSession): Promise<void> {
    await this.model
      .updateOne(
        { _id: new Types.ObjectId(id), isDeleted: false },
        { $set: { vehicleId: null, vanSlot: null } },
        { session },
      )
      .exec();
  }

  /** A saved row's next state — never its `branchId` (re-run Z2). The server's error is rethrown. */
  async writeRow(
    id: Types.ObjectId,
    set: Partial<AtmCrewAssignmentDoc>,
    by: string,
    session: ClientSession,
  ): Promise<AtmCrewAssignmentDoc> {
    const updated = await this.model
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      )
      .lean<AtmCrewAssignmentDoc>()
      .exec();
    if (updated === null) throw new Error(`the crew row ${String(id)} is gone inside its save`);
    return updated;
  }

  /** A new row, filed under the board's branch. The server's error is rethrown. */
  async insertRow(
    data: Partial<AtmCrewAssignmentDoc>,
    by: string,
    session: ClientSession,
  ): Promise<AtmCrewAssignmentDoc> {
    const userId = new Types.ObjectId(by);
    const [doc] = await this.model.create([{ ...data, createdBy: userId, updatedBy: userId }], {
      session,
    });
    if (doc === undefined) throw new Error('a crew row create returned no document');
    return doc.toObject() as AtmCrewAssignmentDoc;
  }
}

export const atmCrewAssignmentRepository = new AtmCrewAssignmentRepository();
