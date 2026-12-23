// An RFQ's papers (P3 plan §8.2): which of them print now, and what each one says. PURE — no
// database and no clock: a paper is what the RFQ stored, and the service hands a draft's the
// signatories in force. The browser composes and prints it; nothing is written, counted or audited
// (OD-59 A).
import {
  type AdministrationRfqAwardSheetPaperDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqPaperKind,
  type AdministrationRfqRequestPaperDto,
  type AdministrationSignatoryDto,
  type AdministrationSignatoryRole,
} from '@ecms/contracts';
import { toAdministrationRfqAwardDto } from '../../administration.mappers';
import type { AdministrationRfqDoc, AdministrationRfqSupplierSub } from './rfq.model';

/**
 * The papers that print now. The request prints from the draft on, and after a cancel too, as the
 * notice its suppliers are handed; of an RFQ cancelled as a draft nothing prints, since no supplier
 * ever held it. The award sheet prints once bidding has closed, whatever came after: it is signed
 * from the comparison, and it is the record of an RFQ cancelled with no award.
 */
export const papersOf = (
  doc: Pick<AdministrationRfqDoc, 'status' | 'number' | 'biddingClosedAt'>,
): AdministrationRfqPaperKind[] => {
  if (doc.status === 'cancelled' && doc.number === null) return [];
  return doc.biddingClosedAt === null ? ['request'] : ['request', 'awardSheet'];
};

/** What both papers say of their RFQ. */
const facts = (doc: AdministrationRfqDoc) => ({
  number: doc.number,
  businessDate: doc.businessDate?.toISOString().slice(0, 10) ?? null,
  status: doc.status,
  branch: doc.branch,
  subject: doc.subject,
  responseDueAt: doc.responseDueAt?.toISOString() ?? null,
  cancelledAt: doc.cancelledAt?.toISOString() ?? null,
});

/** Who signs the request; the Administrative Affairs manager signs the award sheet alone. */
const REQUEST_SIGNATORIES: readonly AdministrationSignatoryRole[] = [
  'procurementOfficer',
  'procurementManager',
];

/** The request one invited supplier is handed: its lines and quantities, and no price. */
export const requestPaper = (
  doc: AdministrationRfqDoc,
  supplier: AdministrationRfqSupplierSub,
  signatories: readonly AdministrationSignatoryDto[],
): AdministrationRfqRequestPaperDto => ({
  kind: 'request',
  ...facts(doc),
  signatories: signatories.filter(({ role }) => REQUEST_SIGNATORIES.includes(role)),
  supplier: {
    supplierId: String(supplier.supplierId),
    code: supplier.code,
    name: supplier.name,
  },
  notes: doc.notes,
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName,
    qty: line.qty,
    notes: line.notes,
  })),
});

/**
 * The sheet the award is signed on, over all three signatories the issue recorded: the offers as
 * they compare, and once awarded what was chosen, when, for what reason and on what figures.
 */
export const awardSheetPaper = (
  doc: AdministrationRfqDoc,
  comparison: AdministrationRfqComparisonDto,
): AdministrationRfqAwardSheetPaperDto => ({
  kind: 'awardSheet',
  ...facts(doc),
  awardedAt: doc.awardedAt?.toISOString() ?? null,
  signatories: doc.signatories,
  comparison,
  awards: doc.awards.map(toAdministrationRfqAwardDto),
});
