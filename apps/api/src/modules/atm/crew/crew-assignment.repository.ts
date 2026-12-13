// «لوحة تشغيلة الصراف الآلي» — the rows of a day and the day head (docs/12-planning/atm-crew-board.md
// §8.2, §8.9).
//
// No data scope here (`{}`): the service decides which branch a caller reads and plans, and every
// read below names its branches or reads the whole date for the company-wide checks (DA-18).
// The writes run inside the save's transaction and hand a duplicate key back as the server's own
// error, so the save can say which row met `ux_date_vehicle_slot` (§8.7 step 10).
import { Types, type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { AtmCrewAssignmentModel, type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { AtmCrewDayModel, type AtmCrewDayDoc } from './crew-day.model';

/** Ids as the query takes them; an id that is not one names nothing. */
const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

/** The order rows were added in — what the board lists van-less rows and off-roster vans by. */
const byCreation = { createdAt: 1, _id: 1 } as const;

class AtmCrewAssignmentRepository extends BaseRepository<AtmCrewAssignmentDoc> {
  constructor() {
    super(AtmCrewAssignmentModel, {});
  }

  /**
   * The live rows of the board: every branch filed as the board's (`filedAs`, the target and its
   * linked sources) on the date, in creation order (`ix_branch_date`).
   */
  async liveForBranchDay(
    filedAs: readonly string[],
    date: string,
    session?: ClientSession,
  ): Promise<AtmCrewAssignmentDoc[]> {
    const branches = objectIds(filedAs);
    if (branches.length === 0) return [];
    return this.model
      .find({ branchId: { $in: branches }, date, isDeleted: false })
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

  /** The board branch's day head: its version, 0 when the day was never saved. */
  async dayVersion(branchId: string, date: string): Promise<number> {
    const head = await AtmCrewDayModel.findOne({
      branchId: new Types.ObjectId(branchId),
      date,
      isDeleted: false,
    })
      .select({ version: 1 })
      .lean<{ version: number }>()
      .exec();
    return head?.version ?? 0;
  }

  /**
   * Was the day saved under ANY branch filed as the board's — a live head of the target or of a
   * linked source (one saved, even emptied, before its link) on the date (`ux_branch_date`)? The
   * board's read asks it before it shows the standing crew on a day (§22.6.3, SC-8).
   */
  async anyDayHead(filedAs: readonly string[], date: string): Promise<boolean> {
    const branches = objectIds(filedAs);
    if (branches.length === 0) return false;
    const head = await AtmCrewDayModel.exists({
      branchId: { $in: branches },
      date,
      isDeleted: false,
    }).exec();
    return head !== null;
  }

  /** The day head's id, or null before the day's first save — what the board's signal names. */
  async dayHeadId(branchId: string, date: string): Promise<string | null> {
    const head = await AtmCrewDayModel.findOne({
      branchId: new Types.ObjectId(branchId),
      date,
      isDeleted: false,
    })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }>()
      .exec();
    return head === null ? null : String(head._id);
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
