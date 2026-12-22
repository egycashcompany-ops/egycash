// What a quotation's writes leave behind, after the commit (design §10.1–§10.2; P3 plan §10): one
// audit row per act, then one `update` signal WITH its RFQ's branch, as the RFQ's own writes send.
// The prices are in clear, in pounds: whoever may read the trail may read the offer (P3Q-6, open).
import { fromMinorUnits } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import { type AdministrationQuotationDoc } from './quotation.model';

/** The audited quotation — a LITERAL pair, so the realtime registry's scan can classify it. */
export const quotationEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'quotation',
  entityId: id,
});

/**
 * The quotation's facts as the trail compares them (design §10.1: lines summarized): the supplier by
 * code, the file by its id and name, each line by the RFQ line it answers, and the money in pounds.
 * The lines' own ids are left out: an edit gives them anew and changes nothing by it.
 */
export const quotationSnapshot = (doc: AdministrationQuotationDoc): Record<string, unknown> => ({
  status: doc.status,
  rfq: doc.rfqNumber ?? String(doc.rfqId),
  branchId: String(doc.branchId),
  supplier: doc.supplier.code,
  supplierQuoteRef: doc.supplierQuoteRef,
  validUntil: doc.validUntil.toISOString().slice(0, 10),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  currency: doc.currency,
  adjustment: fromMinorUnits(doc.adjustmentMinor),
  tax: fromMinorUnits(doc.taxMinor),
  total: fromMinorUnits(doc.totalMinor),
  lines: doc.lines.map((line) => ({
    rfqLineId: String(line.rfqLineId),
    offeredQty: line.offeredQty,
    unitPrice: fromMinorUnits(line.unitPriceMinor),
    leadTimeDays: line.leadTimeDays,
    notes: line.notes,
  })),
  quotationFile: {
    fileId: String(doc.quotationFile.fileId),
    fileName: doc.quotationFile.fileName,
  },
});

/** The quotation's topic, WITH its branch: the organization room and that branch's room both. */
export const signalQuotation = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: quotationEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** A quotation recorded: one `create` row, then its signal. */
export const auditQuotationRecorded = async (doc: AdministrationQuotationDoc): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: quotationEntityRef(id),
    action: 'create',
    changes: diffChanges({}, quotationSnapshot(doc)),
  });
  signalQuotation(id, String(doc.branchId));
};

/**
 * A quotation edited, or its file replaced, which changes `quotationFile` alone: one `update` row,
 * and none when the facts the trail compares did not change. The signal goes either way: the write
 * raised the RFQ's version too, which whoever has it open must read again before they close it.
 */
export const auditQuotationEdited = async (
  before: AdministrationQuotationDoc,
  after: AdministrationQuotationDoc,
): Promise<void> => {
  const changes = diffChanges(quotationSnapshot(before), quotationSnapshot(after));
  const id = String(after._id);
  if (changes.length > 0) {
    await auditService.record({ entityRef: quotationEntityRef(id), action: 'update', changes });
  }
  signalQuotation(id, String(after.branchId));
};

/**
 * A quotation withdrawn, or settled by its RFQ's end: one `statusChange` row — the status's move
 * and, on a withdrawal, its reason — then its signal.
 */
export const auditQuotationStatusChanged = async (
  before: AdministrationQuotationDoc,
  after: Pick<AdministrationQuotationDoc, 'status' | 'withdrawReason'>,
): Promise<void> => {
  const id = String(before._id);
  await auditService.record({
    entityRef: quotationEntityRef(id),
    action: 'statusChange',
    changes: diffChanges(
      { status: before.status, reason: null },
      { status: after.status, reason: after.withdrawReason },
    ),
  });
  signalQuotation(id, String(before.branchId));
};
