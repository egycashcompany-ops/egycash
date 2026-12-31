// Data access only (ADR-003). Unscoped: the service asks for the caller's own row, or for the rows of
// the people whose leave they decide.
import { Types } from 'mongoose';
import { LeavePlanModel, type LeavePlanDoc } from './leave-plan.model';

class LeavePlanRepository {
  async findFor(employeeIds: readonly string[], year: number): Promise<LeavePlanDoc[]> {
    return LeavePlanModel.find({
      employeeId: { $in: employeeIds.map((id) => new Types.ObjectId(id)) },
      year,
    })
      .lean<LeavePlanDoc[]>()
      .exec();
  }

  /** The whole proposal, in place of the one before it. */
  async save(employeeId: string, year: number, dates: readonly Date[]): Promise<void> {
    await LeavePlanModel.updateOne(
      { employeeId: new Types.ObjectId(employeeId), year },
      { $set: { dates } },
      { upsert: true },
    ).exec();
  }

  async remove(employeeId: string, year: number): Promise<void> {
    await LeavePlanModel.deleteOne({ employeeId: new Types.ObjectId(employeeId), year }).exec();
  }

  /** Every year's proposal of somebody who left. */
  async removeAll(employeeId: string): Promise<void> {
    await LeavePlanModel.deleteMany({ employeeId: new Types.ObjectId(employeeId) }).exec();
  }
}

export const leavePlanRepository = new LeavePlanRepository();
