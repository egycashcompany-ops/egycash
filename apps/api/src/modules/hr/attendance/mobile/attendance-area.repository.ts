// Attendance area data access (D13). Organization-wide: see the model for why no axis is declared.
import { Types } from 'mongoose';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { AttendanceAreaModel, type AttendanceAreaDoc } from './attendance-area.model';

/** An area as it is now, to whoever holds only its id. */
export interface PresentArea {
  name: string;
  state: 'active' | 'paused' | 'removed';
  changedAt: Date;
}

class AttendanceAreaRepository extends BaseRepository<AttendanceAreaDoc> {
  constructor() {
    // NO BRANCH AXIS, and that is a decision: an employee of any branch may punch inside any
    // active area, so «which areas are here» has one answer for every reader.
    super(AttendanceAreaModel, { softDelete: true });
  }

  /** Every live area — active and paused — by name: the areas page draws them all. */
  async listLive(): Promise<AttendanceAreaDoc[]> {
    return AttendanceAreaModel.find({ isDeleted: false })
      .sort({ name: 1, _id: 1 })
      .lean<AttendanceAreaDoc[]>()
      .exec();
  }

  /**
   * The areas a phone punch is tested against: live and active. A System read — the caller is the
   * punch itself, and an area hidden by somebody's scope would refuse a person standing inside it.
   * Ordered by id, so the area a punch is recorded in is the same however often it is asked.
   */
  async listActiveSystem(): Promise<AttendanceAreaDoc[]> {
    return AttendanceAreaModel.find({ isDeleted: false, isActive: true })
      .sort({ _id: 1 })
      .lean<AttendanceAreaDoc[]>()
      .exec();
  }

  /**
   * Area names by id, deleted ones included — a punch accepted in an area that was later removed
   * still says where it was accepted.
   */
  async namesByIdsSystem(ids: readonly string[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await AttendanceAreaModel.find(
      { _id: { $in: valid.map((id) => new Types.ObjectId(id)) } },
      { name: 1 },
    )
      .lean<Pick<AttendanceAreaDoc, '_id' | 'name'>[]>()
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.name]));
  }

  /**
   * The areas behind these ids as they stand now, removed ones included — for what was measured
   * against them before HR may have redrawn, paused or removed them.
   */
  async presentByIdsSystem(ids: readonly string[]): Promise<Map<string, PresentArea>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await AttendanceAreaModel.find(
      { _id: { $in: valid.map((id) => new Types.ObjectId(id)) } },
      { name: 1, isActive: 1, isDeleted: 1, updatedAt: 1 },
    )
      .lean<Pick<AttendanceAreaDoc, '_id' | 'name' | 'isActive' | 'isDeleted' | 'updatedAt'>[]>()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row._id),
        {
          name: row.name,
          state: row.isDeleted ? 'removed' : row.isActive ? 'active' : 'paused',
          changedAt: row.updatedAt,
        },
      ]),
    );
  }
}

export const attendanceAreaRepository = new AttendanceAreaRepository();
