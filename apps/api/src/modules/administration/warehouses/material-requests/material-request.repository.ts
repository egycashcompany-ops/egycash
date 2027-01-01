import { Types, type QueryFilter } from 'mongoose';
import { MR_APPROVAL_PENDING, MR_CONTENT_EDITABLE, MR_HOLDS_WAREHOUSE } from '@ecms/contracts';
import { type ScopeSelector } from '../../../../shared/types';
import { ApprovalHostRepository } from '../../shared/approval-host';
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { type AdministrationAttachmentSub } from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { LAST_ATTACHMENT_SLOT, writeLink } from '../../shared/link-write';
import { invalidTransition } from './material-request-rules';
import {
  AdministrationMaterialRequestModel,
  type AdministrationMaterialRequestDoc,
} from './material-request.model';

class AdministrationMaterialRequestRepository extends ApprovalHostRepository<AdministrationMaterialRequestDoc> {
  protected readonly awaitingDecision = statusesWhere(MR_APPROVAL_PENDING);

  /** Awaited before every write: `ux_number` is what two submissions taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationMaterialRequestModel);

  constructor() {
    super(AdministrationMaterialRequestModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      ownerUserField: 'requesterUserId',
    }); // a document of its requester's department, in that department's branch (P6 plan §9.3)
  }

  /**
   * A `section` grant reads as `own` (design §7.3), as on a purchase request: a request carries no section,
   * and over a collection with no section field the base answers `section` with the whole organization.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationMaterialRequestDoc> {
    if (selector?.scope === 'section') return super.scopeFilter({ ...selector, scope: 'own' });
    return super.scopeFilter(selector);
  }

  /** Content moves only while the request is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationMaterialRequestDoc> {
    return { status: { $in: statusesWhere(MR_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationMaterialRequestDoc): void {
    if (!MR_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /** The highest number the series already gave, deleted rows included, or 0: its counter's floor. */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /**
   * Whether a line of a request that had an effect names the item: every request but a cancelled draft
   * that never took a number, which decided nothing. It scans with no index, as a purchase request's does:
   * its only caller is an item's edit that changes the unit.
   */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({
      'lines.itemId': new Types.ObjectId(itemId),
      $nor: [{ status: 'cancelled', number: null }],
    });
  }

  /** Whether a request not yet ended asks this store (OD-70 B): a retirement waits for it. */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      warehouseId: new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(MR_HOLDS_WAREHOUSE) },
    });
  }

  // ── Its files (P6 plan §4.3) ──

  /**
   * Link one file: ONE write that holds the version the requester saw, the draft status and the list's
   * bound, so a stale view, a submitted request and a 21st file are refused even when two adds race. Null
   * when it matched nothing; the caller re-reads to say why.
   */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return writeLink(
      this.model,
      this.draftAt(id, version, scope, { [LAST_ATTACHMENT_SLOT]: { $exists: false } }),
      { $push: { attachments: entry } },
      by,
    );
  }

  /** Take one file off, under the version the requester saw, while a draft. Null when it missed. */
  async pullAttachment(
    id: string,
    version: number,
    attachmentId: Types.ObjectId,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return writeLink(
      this.model,
      this.draftAt(id, version, scope, { 'attachments.attachmentId': attachmentId }),
      { $pull: { attachments: { attachmentId } } },
      by,
    );
  }

  /** The draft as a link's write holds it: its key's scope, its version, its status and `condition`. */
  private draftAt(
    id: string,
    version: number,
    scope: ScopeSelector,
    condition: QueryFilter<AdministrationMaterialRequestDoc>,
  ): QueryFilter<AdministrationMaterialRequestDoc> {
    return this.baseFilter(scope, {
      _id: new Types.ObjectId(id),
      __v: version,
      ...this.writeConditions(),
      ...condition,
    });
  }
}

export const administrationMaterialRequestRepository =
  new AdministrationMaterialRequestRepository();
