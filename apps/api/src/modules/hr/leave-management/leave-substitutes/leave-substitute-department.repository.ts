// Data access only (ADR-003). A company-wide catalog: no scope to apply.
import { Types } from 'mongoose';
import { BaseRepository } from '../../../../shared/base/base.repository';
import {
  LeaveSubstituteDepartmentModel,
  type LeaveSubstituteDepartmentDoc,
} from './leave-substitute-department.model';

class LeaveSubstituteDepartmentRepository extends BaseRepository<LeaveSubstituteDepartmentDoc> {
  constructor() {
    super(LeaveSubstituteDepartmentModel, {});
  }

  async findByDepartment(
    departmentCatalogId: string,
  ): Promise<LeaveSubstituteDepartmentDoc | null> {
    return this.model
      .findOne({ departmentCatalogId: new Types.ObjectId(departmentCatalogId), isDeleted: false })
      .lean<LeaveSubstituteDepartmentDoc>()
      .exec();
  }

  async listAll(): Promise<LeaveSubstituteDepartmentDoc[]> {
    return this.model.find({ isDeleted: false }).lean<LeaveSubstituteDepartmentDoc[]>().exec();
  }
}

export const leaveSubstituteDepartmentRepository = new LeaveSubstituteDepartmentRepository();
