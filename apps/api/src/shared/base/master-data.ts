// What a module's master registers do the same way — the answer to a duplicate, a stale edit's, and
// the audit verb of each act — written once, so that two registers, or two modules, cannot drift
// apart. Moved from Administrative Affairs' own (`modules/administration/shared/master-data.ts`)
// when Marketing needed it. Each module keeps its refusal's code and its field names, and each
// register its checks, its literal entity ref, its snapshot and its signal.
import { ErrorCodes, type AuditAction } from '@ecms/contracts';
import { ConflictError, StaleDocumentError, type AppError } from '../errors';
import { isDuplicateKeyError } from './index-sync';

// ── Duplicates ──────────────────────────────────────────────────────────────
//
// Neither the platform's `ConflictError` (`DUPLICATE`) nor a raw E11000 reaches a screen: the web
// has no words for the first and would show the second's English. A duplicate arrives two ways and
// both end in the module's own 409: the service's check before the write, which gives the early
// answer, and a unique index refusing a write that raced past that check — the index is the only
// guard two simultaneous creates cannot both pass.

/**
 * A write a unique index refused: raw from `updateById`, or already turned into the platform's
 * `ConflictError` by `BaseRepository.create`, which keeps only the field names in its message.
 */
export const isDuplicateWrite = (error: unknown): boolean =>
  isDuplicateKeyError(error) ||
  (error instanceof ConflictError && error.code === ErrorCodes.DUPLICATE);

/**
 * A register's own question, "which field would this write take from a live row?" — asked before
 * the write and again after a unique index refused it. Each feature asks it its own way.
 */
export type TakenField<Field extends string> = () => Promise<Field | null>;

/** The module's 409 for a taken field. */
export type DuplicateRefusal<Field extends string> = (field: Field) => AppError;

/** The early answer: refuse before writing when a live row already holds the name or the code. */
export const assertNotTaken = async <Field extends string>(
  taken: TakenField<Field>,
  refusal: DuplicateRefusal<Field>,
): Promise<void> => {
  const field = await taken();
  if (field !== null) throw refusal(field);
};

/**
 * What to throw after a failed write. A unique index refused a write that raced past the early
 * check: the row that won is in now, so the same question names the field. Any other failure goes
 * on as it came — and so does a refusal the question cannot explain, rather than a guessed field.
 */
export const explainDuplicate = async <Field extends string>(
  error: unknown,
  taken: TakenField<Field>,
  refusal: DuplicateRefusal<Field>,
): Promise<unknown> => {
  if (!isDuplicateWrite(error)) return error;
  const field = await taken();
  return field === null ? error : refusal(field);
};

// ── Stale edits ─────────────────────────────────────────────────────────────
//
// An edit is judged on the stored row merged with its body. A body written against an older row
// would be judged on fields its sender never saw — refused for a level or a parent it did not
// send — and a retry with its own version could never pass. So the version is answered before
// any rule; `updateById`'s version filter still catches a write that lands after this read.

/** 409 `STALE_DOCUMENT` unless the body was written against the row as it is now. */
export const assertCurrentVersion = (row: { __v: number }, version: number): void => {
  if (row.__v !== version) throw new StaleDocumentError();
};

// ── Audit verbs ─────────────────────────────────────────────────────────────
//
// A PATCH that flips `isActive` is ONE row, `activate` or `deactivate`, carrying every field that
// PATCH changed: IT's maintenance plans' verbs, not IT vendors' `update` with an `isActive` diff.

export type MasterDataAct = 'create' | 'edit' | 'activate' | 'deactivate';

export const MASTER_DATA_AUDIT_ACTION = {
  create: 'create',
  edit: 'update',
  activate: 'activate',
  deactivate: 'deactivate',
} as const satisfies Record<MasterDataAct, AuditAction>;

/** The act an edit was, read from the row before and after it. */
export const masterDataEditAct = (
  before: { isActive: boolean },
  after: { isActive: boolean },
): Exclude<MasterDataAct, 'create'> => {
  if (before.isActive === after.isActive) return 'edit';
  return after.isActive ? 'activate' : 'deactivate';
};

/**
 * Does this act need an explicit signal? `activate` and `deactivate` are not broadcast verbs
 * (`REALTIME_BROADCAST_ACTIONS`), so without one a retired unit would refresh no open screen.
 */
export const needsExplicitSignal = (act: MasterDataAct): boolean =>
  act === 'activate' || act === 'deactivate';
