// User accounts (Platform Core §2). A login account belongs to at most one Employee (ADR-017):
// the platform stores an opaque `employeeId` back-reference (no cross-layer import); the HR module
// owns the linkage. `username` is a second login identifier (defaulted from the Employee Code);
// email is retained. Platform/system accounts (e.g. the seeded super-admin) carry no employeeId.
import { Schema, model, type Types } from 'mongoose';
import {
  DIGIT_SYSTEMS,
  NAV_LAYOUTS,
  THEME_MODES,
  USER_STATUSES,
  type DigitSystem,
  type LocalizedString,
  type NavLayout,
  type SecretRef,
  type ThemeMode,
  type UserStatus,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../shared/base/base.model';

export interface UserDoc extends BaseDocFields {
  /** Optional contact/login identifier — auto-provisioned employee accounts may have none. */
  email: string | null;
  /** Second login identifier (login accepts username OR email); null for legacy/system accounts. */
  username: string | null;
  /** The Employee this login belongs to (opaque back-reference); null for platform/system accounts. */
  employeeId: Types.ObjectId | null;
  /**
   * The record OUTSIDE this company that the login belongs to — a gold-vault customer, and later
   * whatever the next module needs. Same contract as `employeeId`: the platform stores it, names
   * the owning module, and never interprets it; the module owns the linkage. Mutually exclusive
   * with `employeeId` — an account is one of ours or one of theirs, never both.
   */
  externalSubject: { moduleId: string; subjectType: string; subjectId: Types.ObjectId } | null;
  phone: string | null;
  passwordHash: string | null;
  profile: {
    firstName: LocalizedString;
    lastName: LocalizedString;
  };
  locale: 'ar' | 'en';
  /** Presentation-only choices the user makes about their own shell (ADR-013 is untouched). */
  preferences: {
    navLayout: NavLayout;
    /** `system` means "follow the device" — resolved by the client, never by the server. */
    theme: ThemeMode;
    /** «الأرقام» — how the reader's figures are written in the Arabic UI; `latn` is the default. */
    digits: DigitSystem;
  };
  status: UserStatus;
  organization: {
    branchId: Types.ObjectId | null;
    departmentId: Types.ObjectId | null;
    sectionId: Types.ObjectId | null;
    jobTitleId: Types.ObjectId | null;
  };
  security: {
    passwordChangedAt: Date | null;
    /** First successful activation (§16.5); null while invited. */
    activatedAt: Date | null;
    /** Last completed login (§16.5). */
    lastLoginAt: Date | null;
    failedLogins: number;
    lockedUntil: Date | null;
    /** Effective-permission cache key version (ADR-004). */
    permissionVersion: number;
    /** First-login gate (auth design 4.2): true until the user changes the temp password. */
    mustChangePassword: boolean;
    totp: {
      enabled: boolean;
      /**
       * LEGACY (DB-4, step 1 of 2): the Base32 secret in the clear, still written beside
       * `secretRef` for one release, so that going back to the release before signs everybody in.
       * Step 2 removes it. ABSENT IS NOT NULL: an enabled account is never given `secret: null`
       * while it keeps a `secretRef` (the release before reads null as "TOTP is off" and skips the
       * step-up's code); the path is removed instead. Read through `totpSecretOf` only.
       */
      secret?: string | null;
      /**
       * The Base32 secret sealed by the secret store under `users:<id>:security.totp.secret`
       * (`totp-secret.ts`). Absent on an account last written before it existed, which the boot
       * seals (`sealLegacyTotpSecrets`).
       */
      secretRef?: SecretRef | null;
      backupCodeHashes: string[];
      /** D6 — admin-forced enrollment: login demands enrollment until enabled. */
      required: boolean;
    };
  };
  activation: {
    tokenHash: string | null;
    expiresAt: Date | null;
    /** §16.1 — last-invitation metadata SURVIVES consumption/supersession/expiry. */
    sentAt: Date | null;
    delivery: { channel: 'sms' | 'whatsapp' | 'email'; ok: boolean; detail: string | null }[] | null;
  };
  /**
   * The one-time code an EXTERNAL account signs in with (P-HR-APP §4) — a candidate has no
   * password, and a code sent to the mobile already on file is what makes knowing their national
   * ID and their number insufficient.
   *
   * DELIBERATELY NOT `activation`, though the shape rhymes. That field carries the setup link an
   * account is created with; overloading it would mean a sign-in attempt silently destroys a
   * pending invitation. Two purposes, two fields.
   */
  portalChallenge: {
    codeHash: string | null;
    expiresAt: Date | null;
    /** The last time a code went OUT — the cooldown is measured from here, not from a guess. */
    sentAt: Date | null;
    attempts: number;
  };
}

const localized = { ar: { type: String, required: true }, en: { type: String, required: true } };

// The secret store's ref, the house shape (messaging-config.model.ts, register.model.ts):
// `provider` and `keyId` in the clear for the rotation sweep, `ref` opaque to everyone but the
// store.
const secretRefSchema = new Schema(
  {
    provider: { type: String, required: true },
    keyId: { type: String, default: null },
    ref: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const userSchema = new Schema<UserDoc>(
  {
    email: { type: String, default: null, lowercase: true, trim: true },
    username: { type: String, default: null, lowercase: true, trim: true },
    employeeId: { type: Schema.Types.ObjectId, default: null },
    externalSubject: {
      type: new Schema(
        {
          moduleId: { type: String, required: true },
          subjectType: { type: String, required: true },
          subjectId: { type: Schema.Types.ObjectId, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    phone: { type: String, default: null },
    passwordHash: { type: String, default: null },
    profile: {
      firstName: localized,
      lastName: localized,
    },
    locale: { type: String, enum: ['ar', 'en'], default: 'ar' },
    // Accounts created before the launcher shipped have no stored choice; the default answers
    // for them without a migration, since the field is read through `buildMe` only. The same
    // holds for `theme`, which every account predates: `buildMe` reads both through `?? `, and a
    // Mongoose default does not apply to a `.lean()` read of a document written before the path
    // existed — which is why the guard there is the thing that actually answers, not this line.
    // `digits` (8 December 2026) is the same again: no account has it, `buildMe` reads it through
    // `?? 'latn'`, and Latin is the owner's default for every account, old and new — no migration.
    preferences: {
      navLayout: { type: String, enum: NAV_LAYOUTS, default: 'launchpad' },
      theme: { type: String, enum: THEME_MODES, default: 'system' },
      digits: { type: String, enum: DIGIT_SYSTEMS, default: 'latn' },
    },
    status: { type: String, enum: USER_STATUSES, default: 'invited' },
    organization: {
      branchId: { type: Schema.Types.ObjectId, default: null },
      departmentId: { type: Schema.Types.ObjectId, default: null },
      sectionId: { type: Schema.Types.ObjectId, default: null },
      jobTitleId: { type: Schema.Types.ObjectId, default: null },
    },
    security: {
      passwordChangedAt: { type: Date, default: null },
      activatedAt: { type: Date, default: null },
      lastLoginAt: { type: Date, default: null },
      failedLogins: { type: Number, default: 0 },
      lockedUntil: { type: Date, default: null },
      permissionVersion: { type: Number, default: 1 },
      mustChangePassword: { type: Boolean, default: false },
      totp: {
        enabled: { type: Boolean, default: false },
        // Legacy, written beside `secretRef` for one release (DB-4, step 1 of 2); step 2 drops it.
        secret: { type: String, default: null },
        secretRef: { type: secretRefSchema, default: null },
        backupCodeHashes: { type: [String], default: [] },
        required: { type: Boolean, default: false },
      },
    },
    activation: {
      tokenHash: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      sentAt: { type: Date, default: null },
      delivery: { type: [{ _id: false, channel: String, ok: Boolean, detail: { type: String, default: null } }], default: null },
    },
    portalChallenge: {
      codeHash: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      sentAt: { type: Date, default: null },
      attempts: { type: Number, default: 0 },
    },
    ...baseFields,
  },
  baseSchemaOptions,
);

// Email is optional (auth design §3): unique among live accounts that HAVE one.
userSchema.index(
  { email: 1 },
  {
    unique: true,
    name: 'ux_email',
    partialFilterExpression: { isDeleted: false, email: { $type: 'string' } },
  },
);
// Username is unique among live accounts; accounts without a username are exempt.
userSchema.index(
  { username: 1 },
  {
    unique: true,
    name: 'ux_username',
    partialFilterExpression: { isDeleted: false, username: { $type: 'string' } },
  },
);
// One LIVE login per employee (User → one Employee); platform/system accounts (no employeeId) are
// exempt — and so is a DELETED account, for the same reason `ux_email` and `ux_username` above
// exempt one.
//
// Without `isDeleted: false` the index reads "one login per employee, ever": a deleted account
// went on holding its employee's slot, so the employee could never be given another login — the
// insert died on a duplicate key, after the screen had already offered the button. Deletion frees
// the username and the email; it has to free this too, or the three disagree about what a deleted
// account still occupies.
userSchema.index(
  { employeeId: 1 },
  {
    unique: true,
    name: 'ux_employeeId',
    partialFilterExpression: { isDeleted: false, employeeId: { $type: 'objectId' } },
  },
);
userSchema.index({ 'organization.branchId': 1, status: 1 }, { name: 'ix_branchId_status' });
// "which accounts belong to this customer" — the portal-accounts screen, and the guard that keeps
// one gold company from acquiring two logins without anybody noticing.
userSchema.index(
  { 'externalSubject.moduleId': 1, 'externalSubject.subjectId': 1 },
  { name: 'ix_external_subject' },
);

/**
 * The accounts with a sealed TOTP secret: `ix_totp_secret_key`'s partial filter, and the rotation
 * sweep's own condition (`rotateTotpSecretKeys`), so the two cannot drift apart. `$type: 'object'`,
 * not `$ne: null`: a partial filter cannot say `$ne` (database-design.md §1.3), and every write
 * stores a `secretRefSchema` subdocument or null. A fresh object per call: Mongoose keeps the
 * options it is handed.
 */
export const sealedTotpFilter = (): { 'security.totp.secretRef': { $type: 'object' } } => ({
  'security.totp.secretRef': { $type: 'object' },
});
// The nightly re-wrap (DEC-33): "every sealed TOTP secret not on the current key", deleted
// accounts included. Partial on the accounts that HAVE one, so a night with nothing to rotate
// reads one key and no account.
userSchema.index(
  { 'security.totp.secretRef.keyId': 1 },
  { name: 'ix_totp_secret_key', partialFilterExpression: sealedTotpFilter() },
);

export const UserModel = model<UserDoc>('User', userSchema, 'users');
