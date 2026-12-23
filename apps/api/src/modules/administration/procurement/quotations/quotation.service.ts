// The quotations' writes and reads (P3 plan §7.3), each called by the RFQ feature alone: it loaded
// the RFQ under its caller's key, judged the act and opened the transaction, whose first write is
// the RFQ's own. That write is what keeps a quotation off an RFQ that no longer takes one, so these
// functions ask nothing of the RFQ again. They hold what is the quotation's: its status and version
// (the repository's write condition), its figures in piasters, and its lines under new ids.
//
// THE ONE LINE TOTAL. A line's total is counted here from its unit price and quantity, never read
// from the body (P3 plan §6.2). The rules refused whatever does not fit, so the product is exact.
import {
  QUOTATION_LIVE,
  scaleMinorUnits,
  ymdToUtcDate,
  type CreateAdministrationQuotation,
  type UpdateAdministrationQuotation,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { NotFoundError } from '../../../../shared/errors';
import { type TakenField } from '../../shared/master-data';
import type { AdministrationSupplierPartySnap } from '../suppliers/index';
import { offerAfter, offerOf, type QuotationOffer } from './quotation-rules';
import {
  type AdministrationQuotationDoc,
  type AdministrationQuotationFileSub,
  type AdministrationQuotationLineSub,
} from './quotation.model';
import { administrationQuotationRepository as repository } from './quotation.repository';

/** The RFQ a quotation is recorded on, as it copies it. */
interface RecordedRfq {
  _id: Types.ObjectId;
  number: string | null;
  branchId: Types.ObjectId;
}

/** An offer's lines as they are stored: each under a new id, with its total. */
const storedLines = (lines: QuotationOffer['lines']): AdministrationQuotationLineSub[] =>
  lines.map((line) => ({
    ...line,
    _id: new Types.ObjectId(),
    rfqLineId: new Types.ObjectId(line.rfqLineId),
    lineTotalMinor: scaleMinorUnits(line.unitPriceMinor, line.offeredQty),
  }));

class AdministrationQuotationService {
  /** Its indexes stand, before a transaction that writes here opens (P3 plan §7.3). */
  readonly ready = repository.ensureCollection;

  /** An RFQ's quotations, in the order they were recorded, withdrawn ones included. */
  async ofRfq(rfqId: string): Promise<AdministrationQuotationDoc[]> {
    return repository.ofRfq(rfqId);
  }

  /** One of the RFQ's quotations, or a 404: another RFQ's is not found under this one. */
  async inRfq(rfqId: string, id: string): Promise<AdministrationQuotationDoc> {
    const doc = await repository.inRfq(rfqId, id);
    if (doc === null) throw new NotFoundError('this RFQ has no such quotation');
    return doc;
  }

  /**
   * What a recording would take from a quotation that stands (`ADMINISTRATION_DUPLICATE`): the
   * supplier has one on this RFQ, or the file backs one. Asked before the write, and again when a
   * unique index refused it. The RFQ's own quotations answer both, since a file is filed under one
   * RFQ and the recording was refused any other's.
   */
  taken(rfqId: string, input: { supplierId: string; fileId: string }): TakenField {
    const supplierId = new Types.ObjectId(input.supplierId);
    const fileId = new Types.ObjectId(input.fileId);
    return async () => {
      const live = (await repository.ofRfq(rfqId)).filter((one) => QUOTATION_LIVE[one.status]);
      if (live.some((one) => supplierId.equals(one.supplierId))) return 'supplierId';
      return live.some((one) => fileId.equals(one.quotationFile.fileId)) ? 'fileId' : null;
    };
  }

  /** Record an offer (Q1). The supplier's snapshot and the file's facts are the caller's reads. */
  async insert(
    rfq: RecordedRfq,
    input: CreateAdministrationQuotation,
    read: { supplier: AdministrationSupplierPartySnap; file: AdministrationQuotationFileSub },
    by: string,
    session: ClientSession,
  ): Promise<AdministrationQuotationDoc> {
    const { lines, ...figures } = offerOf(input);
    await repository.ensureCollection();
    return repository.create(
      {
        rfqId: rfq._id,
        rfqNumber: rfq.number,
        branchId: rfq.branchId,
        supplierId: new Types.ObjectId(input.supplierId),
        supplier: read.supplier,
        supplierQuoteRef: input.supplierQuoteRef ?? null,
        validUntil: ymdToUtcDate(input.validUntil),
        deliveryTerms: input.deliveryTerms ?? null,
        paymentTerms: input.paymentTerms ?? null,
        currency: input.currency,
        ...figures,
        lines: storedLines(lines),
        quotationFile: read.file,
        status: 'received',
        receivedAt: new Date(),
        receivedByUserId: new Types.ObjectId(by),
      },
      { by, session },
    );
  }

  /** Edit an offer: what the body leaves out is kept, and `lines` replaces the whole list. */
  async edit(
    before: AdministrationQuotationDoc,
    input: UpdateAdministrationQuotation,
    by: string,
    session: ClientSession,
  ): Promise<AdministrationQuotationDoc> {
    const { lines, ...figures } = offerAfter(before, input);
    const set: Partial<AdministrationQuotationDoc> = figures;
    if (input.supplierQuoteRef !== undefined) set.supplierQuoteRef = input.supplierQuoteRef;
    if (input.validUntil !== undefined) set.validUntil = ymdToUtcDate(input.validUntil);
    if (input.currency !== undefined) set.currency = input.currency;
    if (input.deliveryTerms !== undefined) set.deliveryTerms = input.deliveryTerms;
    if (input.paymentTerms !== undefined) set.paymentTerms = input.paymentTerms;
    if (input.lines !== undefined) set.lines = storedLines(lines);
    await repository.ensureCollection();
    return repository.updateById(String(before._id), set, { by, version: before.__v, session });
  }

  /** Name another version of the supplier's paper, the one just stored. */
  async linkFile(
    before: AdministrationQuotationDoc,
    file: AdministrationQuotationFileSub,
    by: string,
    session: ClientSession,
  ): Promise<AdministrationQuotationDoc> {
    await repository.ensureCollection();
    return repository.updateById(
      String(before._id),
      { quotationFile: file },
      { by, version: before.__v, session },
    );
  }

  /** Withdraw an offer (Q2), for the reason its caller was asked. */
  async withdraw(
    before: AdministrationQuotationDoc,
    reason: string | null,
    by: string,
    session: ClientSession,
  ): Promise<AdministrationQuotationDoc> {
    await repository.ensureCollection();
    return repository.updateById(
      String(before._id),
      {
        status: 'withdrawn',
        withdrawnAt: new Date(),
        withdrawnByUserId: new Types.ObjectId(by),
        withdrawReason: reason,
      },
      { by, version: before.__v, session },
    );
  }

  /**
   * Settle an awarded RFQ's offers: those the award chose (Q3), then every other still `received`
   * (Q4), at the instant of the award. Answers both as they stood before, for the trail.
   */
  async settleForAward(
    rfqId: string,
    selectedIds: readonly string[],
    settledAt: Date,
    by: string,
    session: ClientSession,
  ): Promise<Record<'selected' | 'notSelected', AdministrationQuotationDoc[]>> {
    await repository.ensureCollection();
    const chosen = { status: 'selected', settledAt } as const;
    const selected = await repository.settle(rfqId, chosen, by, session, selectedIds);
    const others = { status: 'notSelected', settledAt } as const;
    const notSelected = await repository.settle(rfqId, others, by, session);
    return { selected, notSelected };
  }

  /**
   * Settle a cancelled RFQ's offers (Q4): each still `received` was not chosen, at the instant the
   * RFQ ended. Answers them as they stood before, for the trail. A withdrawn one stays withdrawn.
   */
  async settleForCancel(
    rfqId: string,
    settledAt: Date,
    by: string,
    session: ClientSession,
  ): Promise<AdministrationQuotationDoc[]> {
    await repository.ensureCollection();
    return repository.settle(rfqId, { status: 'notSelected', settledAt }, by, session);
  }
}

export const administrationQuotationService = new AdministrationQuotationService();
