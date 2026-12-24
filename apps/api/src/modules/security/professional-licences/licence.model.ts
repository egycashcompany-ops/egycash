// `security_professional_licenses` — «رخصة مزاولة المهنة» (SEC-2, design §3.1).
//
// The register the packet hangs off: one row per employee PER CYCLE. A cycle opens when a guard is
// appointed, runs through the five steps, and ends when the licence is issued or refused. The next
// extraction is a new row — which is what keeps a refused attempt readable beside the one that
// replaced it.
//
// `employeeCode` and `branchId` are DENORMALIZED from the directory at write time, the same bargain
// `security_weapon_licenses` takes and for the same reason: the employee lives in HR's collection
// and this module may not reach it (ADR-003). The code is what the register sorts and what the
// letters print; the branch is what scopes the read.
//
// `documents` LINKS SEC-2a's letters rather than copying them. A letter is already a row of its
// own, frozen as it printed; this is the packet saying which letters belong to this cycle, so the
// four papers for one extraction are reachable together.
//
// NOTHING HERE STORES «منتهية» OR «مُجدَّدة» (§9 Q3). An expired licence is `expiresAt` against the
// Cairo day it is read on, and a renewed one is still `issued` with a later expiry. A stored
// "expired" would be wrong every midnight until something ran.
import { Schema, model, type Types } from 'mongoose';
import {
  PROFESSIONAL_LICENCE_KINDS,
  PROFESSIONAL_LICENCE_STATUSES,
  SECURITY_LICENCE_LETTER_KINDS,
  type ProfessionalLicenceKind,
  type ProfessionalLicenceStatus,
  type SecurityLicenceLetterKind,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/** One of SEC-2a's letters, filed for this cycle. */
export interface ProfessionalLicenceDocument {
  letterId: Types.ObjectId;
  kind: SecurityLicenceLetterKind;
  fileId: Types.ObjectId | null;
  at: Date;
}

export interface SecurityProfessionalLicenceDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  employeeCode: string;
  branchId: Types.ObjectId | null;
  licenceNumber: string | null;
  status: ProfessionalLicenceStatus;
  kind: ProfessionalLicenceKind | null;
  issuedAt: Date | null;
  renewedAt: Date | null;
  expiresAt: Date | null;
  policeStation: string | null;
  documents: ProfessionalLicenceDocument[];
  notes: string | null;
}

const documentSchema = new Schema<ProfessionalLicenceDocument>(
  {
    letterId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: [...SECURITY_LICENCE_LETTER_KINDS], required: true },
    fileId: { type: Schema.Types.ObjectId, default: null },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const licenceSchema = new Schema<SecurityProfessionalLicenceDoc>(
  {
    ...baseFields,
    employeeId: { type: Schema.Types.ObjectId, required: true, index: true },
    employeeCode: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
    // «رقم الرخصة» — a string because the station writes `605/1`, and null for most of a cycle's
    // life: the number arrives with the licence. Searched, so it is indexed with the code.
    licenceNumber: { type: String, default: null },
    status: {
      type: String,
      enum: [...PROFESSIONAL_LICENCE_STATUSES],
      required: true,
      default: 'notStarted',
    },
    // Null until the station says which it issued: «مؤقتة» first, «مؤمنة» when the full one comes
    // through, and the value MOVES on this row (§9 Q6) rather than splitting it in two.
    kind: { type: String, enum: [...PROFESSIONAL_LICENCE_KINDS], default: null },
    issuedAt: { type: Date, default: null },
    renewedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    policeStation: { type: String, default: null },
    documents: { type: [documentSchema], default: [] },
    notes: { type: String, default: null },
  },
  baseSchemaOptions,
);

// The renewal queue — what lapses first, which is the register's default order.
licenceSchema.index({ isDeleted: 1, expiresAt: 1 });
// The reports, by stage and stage-within-kind (§3.1).
licenceSchema.index({ kind: 1, status: 1 });
// «فين رخصة فلان؟» — this person's cycles, newest first.
licenceSchema.index({ employeeId: 1, isDeleted: 1, createdAt: -1 });

export const SecurityProfessionalLicenceModel = model<SecurityProfessionalLicenceDoc>(
  'SecurityProfessionalLicence',
  licenceSchema,
  'security_professional_licenses',
);
