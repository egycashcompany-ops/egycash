// `security_weapon_licenses` — «رخص السلاح» (ADR-042).
//
// The first collection this module owns. One row per licence, and a person may hold more than one
// over time: a company weapon handed back and a personal licence of their own are two rows, not
// two states of one.
//
// `employeeCode` and `branchId` are DENORMALIZED from the directory at write time. The code is
// what the register sorts and prints, and the branch is what scopes the read — neither can be
// joined from here, because the employee lives in HR's collection and this module may not reach
// it (ADR-003). They are refreshed on every write; a person who changes branch is corrected the
// next time their licence is touched, which is the same bargain IT's custody register takes.
//
// The halves: `kind`/`renewedAt` belong to a company-held licence, `militaryExemption`/`renewed`
// to a personal one, and `expiresAt`/`issuedAt` to BOTH — the owner's sheet prints both of those
// under «عهدة الشركة» alone, but 123 of the 192 personal licences in the live employee records
// carry an expiry, and the owner confirmed (2026-11-30) that a personal licence expires too; then
// 33 of the 251 rows on his own weapon sheets turned out to carry «إعفاء ق . م» together with
// «تاريخ الاصدار», and he confirmed those are not mistakes either (2026-12-28). A licence is
// issued on a day whoever filed for it. The contract schema refuses the wrong half at the edge;
// here they are simply nullable,
// because a model that enforced it would be enforcing it a second time and in a worse place.
import { Schema, model, type Types } from 'mongoose';
import {
  WEAPON_LICENSE_KINDS,
  WEAPON_LICENSE_OWNERSHIPS,
  type WeaponLicenseKind,
  type WeaponLicenseOwnership,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface SecurityWeaponLicenseDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  employeeCode: string;
  /** Denormalized for the scope filter — null when HR places the person in no branch. */
  branchId: Types.ObjectId | null;
  licenseNumber: string | null;
  ownership: WeaponLicenseOwnership;
  weaponRef: string | null;
  notes: string | null;
  kind: WeaponLicenseKind | null;
  issuedAt: Date | null;
  renewedAt: Date | null;
  expiresAt: Date | null;
  militaryExemption: boolean | null;
  renewed: boolean | null;
}

const weaponLicenseSchema = new Schema<SecurityWeaponLicenseDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    employeeCode: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    // «رقم الرخصة» — a string: `493/2` is not a number, and a leading zero would be lost.
    licenseNumber: { type: String, default: null },
    ownership: { type: String, enum: WEAPON_LICENSE_OWNERSHIPS, required: true },
    weaponRef: { type: String, default: null },
    notes: { type: String, default: null },
    kind: { type: String, enum: [...WEAPON_LICENSE_KINDS, null], default: null },
    issuedAt: { type: Date, default: null },
    renewedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    militaryExemption: { type: Boolean, default: null },
    renewed: { type: Boolean, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// A person's licences, newest expiry first — the security card's question.
weaponLicenseSchema.index({ employeeId: 1, expiresAt: -1 }, { name: 'ix_employee_expiry' });
// The renewal queue and the expiry sweep. Partial: a personal licence carries no expiry at all,
// and indexing those nulls would be indexing the half of the register the query never reaches.
weaponLicenseSchema.index(
  { expiresAt: 1 },
  { name: 'ix_expiry', partialFilterExpression: { expiresAt: { $type: 'date' } } },
);
// The register's own filters, and the two counts the owner's reports ask for.
weaponLicenseSchema.index({ branchId: 1, ownership: 1, kind: 1 }, { name: 'ix_branch_ownership' });
weaponLicenseSchema.index({ employeeCode: 1 }, { name: 'ix_employee_code' });

export const SecurityWeaponLicenseModel = model<SecurityWeaponLicenseDoc>(
  'SecurityWeaponLicense',
  weaponLicenseSchema,
  'security_weapon_licenses',
);
