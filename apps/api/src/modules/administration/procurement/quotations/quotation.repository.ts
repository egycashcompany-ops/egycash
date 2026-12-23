import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { QUOTATION_EDITABLE } from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { StaleDocumentError } from '../../../../shared/errors';
import { type ScopeSelector } from '../../../../shared/types';
import { collectionReady } from '../../shared/collection-ready';
import { statusesWhere } from '../../shared/lifecycle';
import { quotationInvalidTransition } from './quotation-rules';
import { AdministrationQuotationModel, type AdministrationQuotationDoc } from './quotation.model';

class AdministrationQuotationRepository extends BaseRepository<AdministrationQuotationDoc> {
  /** Awaited before every write: its two unique indexes are the only guard two recordings cannot pass. */
  readonly ensureCollection = collectionReady(AdministrationQuotationModel);

  constructor() {
    super(AdministrationQuotationModel, { branchField: 'branchId' }); // its RFQ's branch, copied (§6.2)
  }

  /**
   * The shared fail-closed rule, as the RFQ's. No caller hands a selector: a quotation is read
   * through the RFQ its caller already reached (P3 plan §6.7). Should one ever, a department-scoped
   * grant is narrowed to its branch and never widened to the company.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationQuotationDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationQuotationDoc>;
  }

  /**
   * A quotation changes only while it is `received`: riding inside the same atomic write as the
   * edit, the file's link and the withdrawal, so none of them lands on one already withdrawn or
   * settled.
   */
  protected override writeConditions(): QueryFilter<AdministrationQuotationDoc> {
    return { status: { $in: statusesWhere(QUOTATION_EDITABLE) } };
  }

  /** A write that condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationQuotationDoc): void {
    if (!QUOTATION_EDITABLE[current.status]) throw quotationInvalidTransition(current.status);
  }

  /** Every quotation of the RFQ, in the order they were recorded, withdrawn ones included. */
  async ofRfq(rfqId: string): Promise<AdministrationQuotationDoc[]> {
    return this.model
      .find(this.baseFilter(undefined, { rfqId: new Types.ObjectId(rfqId) }))
      .sort({ _id: 1 })
      .lean<AdministrationQuotationDoc[]>()
      .exec();
  }

  /** One quotation under its RFQ, or null: another RFQ's is not found here. */
  async inRfq(rfqId: string, id: string): Promise<AdministrationQuotationDoc | null> {
    return this.findOne({ _id: new Types.ObjectId(id), rfqId: new Types.ObjectId(rfqId) });
  }

  /**
   * Settle every quotation of the RFQ still `received`, or those of `ids` alone, inside the
   * transaction that ends the RFQ and after its write, and answer them as they stood before.
   * Whatever changes a quotation writes its RFQ first, so none can change between the read and the
   * write; were one to all the same, the counts would differ and nothing of the RFQ's end would
   * stand.
   */
  async settle(
    rfqId: string,
    set: Pick<AdministrationQuotationDoc, 'status' | 'settledAt'>,
    by: string,
    session: ClientSession,
    ids?: readonly string[],
  ): Promise<AdministrationQuotationDoc[]> {
    const open = this.baseFilter(undefined, {
      ...(ids === undefined ? {} : { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }),
      rfqId: new Types.ObjectId(rfqId),
      ...this.writeConditions(),
    });
    const before = await this.model
      .find(open)
      .sort({ _id: 1 })
      .session(session)
      .lean<AdministrationQuotationDoc[]>()
      .exec();
    const { matchedCount } = await this.model
      .updateMany(
        open,
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { session },
      )
      .exec();
    if (matchedCount !== (ids ?? before).length) throw new StaleDocumentError();
    return before;
  }
}

export const administrationQuotationRepository = new AdministrationQuotationRepository();
