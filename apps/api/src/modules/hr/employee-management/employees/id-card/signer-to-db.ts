// The ID card's signer, copied ONCE from the code into «إعدادات الكارنيه» — the owner's choice of
// 2 December («التوقيع يتحفظ محمي»): the card's artwork ships unsigned, the signature becomes a
// private file, and the name and title printed under it become HR's settings instead of web code
// every browser downloads.
//
// WHY A STEP. Until this deploy every card printed the signer below, written in the web code. The
// code no longer carries it; without this copy the next card would print no signer at all. So,
// once, the two lines are written into the settings row — ONLY where the row holds no value (a
// name or title HR already typed is never overwritten). The run row keeps COUNTS only.
//
// THESE TWO STRINGS LIVE HERE AND NOWHERE ELSE, and only until the mark is done in production:
// the PR after that deletes this file (and its start call in `server.ts`). Never copy them into a
// spec, a fixture, a doc or a log line — the spec compares against this constant by reference.
//
// ONCE: a versioned run key in `hr_go_live_runs`; after the run row, a value HR clears stays
// cleared. ONE TRANSACTION: the settings row and the run row commit together or not at all.
//
// ONLY WHERE CARDS WERE PRINTED. The signer is copied into a database that printed it: one where
// at least one company ID card was printed (an employee's `idCard.printCount` above 0). A
// developer's database, a fresh install, CI or a preview never printed one from the old code, so
// it gets no real name — the run closes there for good as `{ written: 0, alreadySet: 0, notLive:
// true }`, as the Fleet signatories step does on a database that never went live.
//
// AUDITED like any settings save, under the seeding admin (the Fleet go-live steps' author, from
// no request), with a `source` line naming this run. Without that admin nothing is written and no
// run is recorded, so the next boot after the seed copies it.
//
// THE API ONLY, like HR's other one-off steps: the worker boots the new build first, and the
// settings are read by the api's print screen.
import { env, isTest } from '../../../../../infrastructure/config/env';
import { logger } from '../../../../../infrastructure/logging/logger';
import { auditService } from '../../../../../platform/audit';
import { unitOfWork } from '../../../../../platform/kernel/unit-of-work';
import { userService } from '../../../../../platform/users';
import { diffChanges } from '../../../../../shared/utils/diff';
import {
  ensureHrGoLiveRunIndexes,
  isHrGoLiveRunDone,
  recordHrGoLiveRun,
} from '../../../go-live/go-live-run.model';
import { EmployeeModel } from '../employee.model';
import { ID_CARD_SETTINGS_KEY, ensureIdCardSettingsIndexes } from './id-card-settings.model';
import { idCardSettingsRepository } from './id-card-settings.repository';

/** The run key — versioned, so another copy is a decision and never a redeploy's accident. */
export const ID_CARD_SIGNER_TO_DB_MARK = 'go-live:hr-id-card-signer-to-db:v1';

/** The signer the cards printed until this deploy. Delete with this file once the mark is done. */
export const ID_CARD_SIGNER_UNTIL_NOW = {
  signerName: 'لــواء أح / جمــال أبوإسماعيل',
  signerTitle: 'المدير التنفيذى',
} as const;

const FIELDS = ['signerName', 'signerTitle'] as const;

/**
 * What the run row keeps — how many lines were written and how many HR had already set; on a
 * database that never printed a card, `notLive` and nothing written.
 */
export type IdCardSignerToDbRunOutcome = { written: number; alreadySet: number; notLive?: true };

export type IdCardSignerToDbOutcome =
  | { status: 'alreadyDone' }
  | { status: 'noAdmin' }
  | ({ status: 'done' } & IdCardSignerToDbRunOutcome);

/** What the audit entry of a write says, read inside the transaction and recorded after it. */
interface SignerAudit {
  id: string;
  action: 'create' | 'update';
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** The line every audit entry of this step carries, naming the run that wrote it. */
const sourceLine = { field: 'source', old: null, new: ID_CARD_SIGNER_TO_DB_MARK };

/**
 * True when no company ID card was ever printed here — nobody relied on the signer the old code
 * printed. A deleted employee's printed card still counts: the database printed it.
 */
export const idCardNeverPrinted = async (): Promise<boolean> =>
  (await EmployeeModel.collection.findOne(
    { 'idCard.printCount': { $gt: 0 } },
    { projection: { _id: 1 } },
  )) === null;

/** Run the copy. Exported so a test can drive it against a real database. */
export const copyIdCardSignerToDb = async (): Promise<IdCardSignerToDbOutcome> => {
  // A run that is done is asked first, outside any transaction, so a boot after it reads nothing.
  if (await isHrGoLiveRunDone(ID_CARD_SIGNER_TO_DB_MARK)) return { status: 'alreadyDone' };

  // The unique keys before the transaction inserts — `autoIndex` is off in production.
  await ensureHrGoLiveRunIndexes();
  await ensureIdCardSettingsIndexes();

  // A database that never printed a card gets no real name: closed for good, nothing written.
  if (await idCardNeverPrinted()) {
    return unitOfWork(async (session): Promise<IdCardSignerToDbOutcome> => {
      if (await isHrGoLiveRunDone(ID_CARD_SIGNER_TO_DB_MARK, session)) {
        return { status: 'alreadyDone' };
      }
      const outcome: IdCardSignerToDbRunOutcome = { written: 0, alreadySet: 0, notLive: true };
      await recordHrGoLiveRun(ID_CARD_SIGNER_TO_DB_MARK, outcome, session);
      return { status: 'done', ...outcome };
    });
  }

  // Before the run: the seeding admin authors the write. Without one nothing is written and no run
  // is recorded, so the next boot after the seed copies it.
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) return { status: 'noAdmin' };
  const by = String(admin._id);

  const { outcome, audit } = await unitOfWork(
    async (session): Promise<{ outcome: IdCardSignerToDbOutcome; audit: SignerAudit | null }> => {
      if (await isHrGoLiveRunDone(ID_CARD_SIGNER_TO_DB_MARK, session)) {
        return { outcome: { status: 'alreadyDone' }, audit: null };
      }
      const row = await idCardSettingsRepository.findCurrent(session);
      const fields: Partial<Record<(typeof FIELDS)[number], string>> = {};
      let alreadySet = 0;
      for (const field of FIELDS) {
        if ((row?.[field] ?? '').trim() === '') fields[field] = ID_CARD_SIGNER_UNTIL_NOW[field];
        else alreadySet += 1;
      }
      const written = Object.keys(fields).length;
      let audit: SignerAudit | null = null;
      if (written > 0) {
        // What the row held before: blank lines (that is why they are written).
        const before = Object.fromEntries(Object.keys(fields).map((field) => [field, null]));
        if (row === null) {
          const saved = await idCardSettingsRepository.create(
            { key: ID_CARD_SETTINGS_KEY, ...fields },
            { by, session },
          );
          audit = { id: String(saved._id), action: 'create', before: {}, after: fields };
        } else {
          await idCardSettingsRepository.updateById(String(row._id), fields, {
            by,
            version: row.__v,
            session,
          });
          audit = { id: String(row._id), action: 'update', before, after: fields };
        }
      }
      const counts: IdCardSignerToDbRunOutcome = { written, alreadySet };
      await recordHrGoLiveRun(ID_CARD_SIGNER_TO_DB_MARK, counts, session);
      return { outcome: { status: 'done', ...counts }, audit };
    },
  );

  // After the commit, as every settings save is audited: the entry names the run that wrote it.
  if (audit !== null) {
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'idCardSettings', entityId: audit.id },
      action: audit.action,
      changes: [...diffChanges(audit.before, audit.after), sourceLine],
      actor: { userId: by, ip: null, userAgent: null },
    });
  }
  return outcome;
};

/** Run it once and say what happened — counts only. Exported so a test can await it. */
export const runIdCardSignerToDbGoLive = async (): Promise<void> => {
  const outcome = await copyIdCardSignerToDb();
  if (outcome.status === 'noAdmin') {
    logger.error(
      { email: env.SEED_ADMIN_EMAIL },
      'hr go-live: no seeded admin to author the ID card signer — nothing was written and the run is NOT recorded',
    );
  } else if (outcome.status === 'done') {
    logger.warn(
      outcome,
      outcome.notLive === true
        ? 'hr go-live: no company ID card was ever printed here — no signer copied, and the step is closed for good'
        : 'hr go-live: the ID card signer was copied into its settings — done, and never again',
    );
  }
};

/**
 * What the api calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — the other go-live steps' terms.
 */
export const startIdCardSignerToDbGoLive = (): void => {
  if (isTest) return;
  runIdCardSignerToDbGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'hr go-live: copying the ID card signer failed — no boot was harmed',
    );
  });
};
