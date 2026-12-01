import { Types, type FilterQuery } from 'mongoose';
import { type ListSecurityLicenceLettersQuery, type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { SecurityLicenceLetterModel, type SecurityLicenceLetterDoc } from './letter.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

class SecurityLicenceLetterRepository extends BaseRepository<SecurityLicenceLetterDoc> {
  constructor() {
    // Branch-scoped on the denormalized branch, as the weapon register is: a branch-scoped
    // `securityLicenceLetter.view` reads the letters filed for the people in its branches.
    super(SecurityLicenceLetterModel, { branchField: 'branchId' });
  }

  /** The register: newest first, narrowed by kind and by «every letter naming this man». */
  async listPage(
    query: ListSecurityLicenceLettersQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<SecurityLicenceLetterDoc>> {
    const filter: FilterQuery<SecurityLicenceLetterDoc> = {};
    if (query.kind !== undefined) filter.kind = query.kind;
    if (query.employeeId !== undefined) filter.employeeIds = oid(query.employeeId);
    // Newest first and nothing else to choose: a letter is written once, so there is no column
    // whose order a reader would want to change.
    return this.list({ filter, scope, page: query.page, pageSize: query.pageSize });
  }

  /**
   * The stored PDF, once it exists.
   *
   * A system write: the render runs after the row is committed, and the caller's scope has
   * already been checked by the route that created it. Nothing else on the row is ever updated —
   * a letter is written once (the snapshot in the model header).
   */
  async setFileId(id: string, fileId: Types.ObjectId): Promise<void> {
    await this.model.updateOne({ _id: oid(id) }, { $set: { fileId } }).exec();
  }
}

export const securityLicenceLetterRepository = new SecurityLicenceLetterRepository();
