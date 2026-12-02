// `security_sweep_marks` — what the expiry sweep has already announced (SEC-6, design §5.3).
//
// Bookkeeping, not business data: no repository, no soft delete, no version. One row per
// announcement, inserted once; the unique index is the idempotency, so two workers running the
// sweep in the same minute announce a licence once between them rather than twice each.
//
// THE KEY EMBEDS THE DATE BEING ANNOUNCED, which is what makes a renewal re-arm the announcement
// by itself: a new expiry is a new key, so nobody has to remember to clear a flag. It is the IT
// `sweep-mark` shape, copied rather than imported, because this module imports no other module
// (ADR-003) and the reason there is the same reason there.
import { Schema, model } from 'mongoose';

interface SecuritySweepMarkDoc {
  key: string;
  createdAt: Date;
}

const schema = new Schema<SecuritySweepMarkDoc>(
  { key: { type: String, required: true } },
  { timestamps: true, strict: true, versionKey: false },
);
schema.index({ key: 1 }, { name: 'ux_security_sweep_mark', unique: true });

export const SecuritySweepMarkModel = model<SecuritySweepMarkDoc>(
  'SecuritySweepMark',
  schema,
  'security_sweep_marks',
);

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

let ready: Promise<void> | null = null;
/**
 * Build the unique index before the first mark.
 *
 * `autoIndex` is off in production, and without the index the sweep's idempotency is nothing: two
 * runs would each insert a mark and each announce. A failure is forgotten so the next run tries
 * again, which is the same posture every other collection in this module takes.
 */
const ensureIndexes = async (): Promise<void> => {
  ready ??= SecuritySweepMarkModel.createIndexes().then(
    () => undefined,
    () => {
      ready = null;
    },
  );
  await ready;
};

/** True the FIRST time this fact is announced, false every time after. */
export const markSecuritySweepOnce = async (key: string): Promise<boolean> => {
  await ensureIndexes();
  try {
    await SecuritySweepMarkModel.create({ key });
    return true;
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
};
