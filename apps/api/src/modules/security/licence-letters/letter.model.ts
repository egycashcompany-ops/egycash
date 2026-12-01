// `security_licence_letters` — one row per letter generated for the professional-licence packet
// (SEC-2a, security-module-design §4).
//
// WHY A COLLECTION AT ALL, for a slice the plan calls print-only: a letter that has been taken to
// a police station is a thing that happened. Keeping the row is what makes it findable again —
// «which letter did we file for this man, and when» — and a batch sheet naming nine guards is
// reachable from all nine, which is design consequence 5 without a batch entity of its own: the
// letter row IS the batch. SEC-2's licence rows will point at these ids rather than re-render
// anything.
//
// `rows` IS A SNAPSHOT, and that is the point of it. The letter asks a police station about a man
// at an address; if he moves next month, the letter that was filed still said what it said. So the
// four printed facts are frozen onto the row at generation, exactly as a contract keeps its
// rendered snapshot (`contract.model.ts`), and nothing re-reads the directory to redraw an old
// letter. A fact that was missing stays missing — a dotted line on the paper the station holds is
// not repaired by somebody filling the address in later.
//
// THE RENDERED HTML IS NOT STORED, and that is a deliberate difference from the contracts
// feature. A letter's page is rendered from these frozen rows on demand, with the letter's own
// `createdAt` as its date, so the print view shows what was filed without a second copy of it
// existing. Storing the HTML would have put the company logo's data URI — some 60 KB — and a
// second copy of every national ID on every row, and a purge of an employee would then have to
// find those digits inside a blob of markup. The rows are the snapshot; the page is a view of
// them.
import { Schema, model, type Types } from 'mongoose';
import { SECURITY_LICENCE_LETTER_KINDS, type SecurityLicenceLetterKind } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/** One printed row, frozen. Nullable exactly where the DTO is: a letter prints what HR had. */
export interface SecurityLicenceLetterRow {
  seq: number;
  employeeId: Types.ObjectId;
  code: string;
  fullNameAr: string;
  nationalId: string | null;
  address: string | null;
  jobTitleAr: string | null;
}

export interface SecurityLicenceLetterDoc extends BaseDocFields {
  kind: SecurityLicenceLetterKind;
  rows: SecurityLicenceLetterRow[];
  /**
   * Every employee the letter names, flat, so «every letter about this man» is one indexed query
   * rather than a scan through `rows`.
   */
  employeeIds: Types.ObjectId[];
  /**
   * The stored PDF, or null when no PDF driver is configured — then the print view is the export,
   * rendered from `rows`.
   */
  fileId: Types.ObjectId | null;
  /**
   * Denormalized from the FIRST named employee, for the scope filter — the same bargain
   * `security_weapon_licenses` takes, and for the same reason: the employee lives in HR's
   * collection and this module may not reach it (ADR-003). A batch sheet spanning two branches is
   * scoped by the branch of the person it names first, which is the clerk who assembled it.
   */
  branchId: Types.ObjectId | null;
}

const rowSchema = new Schema<SecurityLicenceLetterRow>(
  {
    seq: { type: Number, required: true },
    employeeId: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    fullNameAr: { type: String, required: true },
    nationalId: { type: String, default: null },
    address: { type: String, default: null },
    jobTitleAr: { type: String, default: null },
  },
  { _id: false },
);

const letterSchema = new Schema<SecurityLicenceLetterDoc>(
  {
    ...baseFields,
    kind: { type: String, enum: [...SECURITY_LICENCE_LETTER_KINDS], required: true },
    rows: { type: [rowSchema], required: true },
    employeeIds: { type: [Schema.Types.ObjectId], required: true, index: true },
    fileId: { type: Schema.Types.ObjectId, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
  },
  baseSchemaOptions,
);

// The register's own order: newest first, which is what «what did we file lately» asks.
letterSchema.index({ isDeleted: 1, createdAt: -1 });
// «Every letter about this man», newest first.
letterSchema.index({ employeeIds: 1, isDeleted: 1, createdAt: -1 });

export const SecurityLicenceLetterModel = model<SecurityLicenceLetterDoc>(
  'SecurityLicenceLetter',
  letterSchema,
  'security_licence_letters',
);
