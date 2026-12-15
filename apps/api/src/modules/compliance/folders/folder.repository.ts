import { Types, type QueryFilter } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { collectionReady } from '../shared/collection-ready';
import { ComplianceFolderModel, type ComplianceFolderDoc } from './folder.model';

/** Escaped for a case-insensitive `$regex`: a search is text, never a pattern. */
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class ComplianceFolderRepository extends BaseRepository<ComplianceFolderDoc> {
  /** Awaited before every write: `ux_name_key` is the only guard two racing creates meet. */
  readonly ensureCollection = collectionReady(ComplianceFolderModel);

  constructor() {
    // One shelf for the company: folders carry no branch, and who sees one is its list (§4).
    super(ComplianceFolderModel, {});
  }

  /** The live folder named `nameKey`, other than `exceptId` — a rename never clashes with itself. */
  async findLiveByNameKey(nameKey: string, exceptId?: string): Promise<ComplianceFolderDoc | null> {
    return this.findOne({
      nameKey,
      ...(exceptId === undefined ? {} : { _id: { $ne: new Types.ObjectId(exceptId) } }),
    });
  }

  /**
   * The filter of a shelf page: every folder (`'all'`), or only those shown to one employee — or to
   * nobody, for a login that is no employee's (`null`); then the search.
   */
  shelfFilter(
    viewer: 'all' | string | null,
    search: string | undefined,
  ): QueryFilter<ComplianceFolderDoc> {
    return {
      ...(viewer === 'all'
        ? {}
        : viewer === null
          ? { viewerEmployeeIds: { $in: [] } }
          : { viewerEmployeeIds: new Types.ObjectId(viewer) }),
      ...(search === undefined || search === ''
        ? {}
        : { name: { $regex: escapeRegex(search), $options: 'i' } }),
    };
  }

  /** Is this employee on any live folder's list? What decides whether their login keeps the role. */
  async isViewerAnywhere(employeeId: string): Promise<boolean> {
    return this.exists({ viewerEmployeeIds: new Types.ObjectId(employeeId) });
  }

  /** Every employee on any live folder's list — the boot reconciliation's half of the reader set. */
  async allViewerIds(): Promise<string[]> {
    const ids = await this.model
      .distinct('viewerEmployeeIds', { isDeleted: false } as QueryFilter<ComplianceFolderDoc>)
      .exec();
    return ids.map(String);
  }
}

export const complianceFolderRepository = new ComplianceFolderRepository();
