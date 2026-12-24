import { BaseRepository } from '../../../shared/base/base.repository';
import { OperationsBankModel, type OperationsBankDoc } from './bank.model';

class OperationsBankRepository extends BaseRepository<OperationsBankDoc> {
  constructor() {
    super(OperationsBankModel, {}); // organization-level reference data, no org scoping
  }

  /** Every live bank, retired ones too, by code: the list is short and its readers want it whole. */
  async allLive(): Promise<OperationsBankDoc[]> {
    return this.model
      .find(this.baseFilter())
      .sort({ code: 1 })
      .lean<OperationsBankDoc[]>()
      .exec();
  }

  /** Active bank or null — the reference check shipment writes run against. */
  async findActiveById(id: string): Promise<OperationsBankDoc | null> {
    const doc = await this.findById(id);
    return doc !== null && doc.isActive ? doc : null;
  }
}

export const operationsBankRepository = new OperationsBankRepository();
