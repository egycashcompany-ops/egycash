// The company's facts on the hiring papers, copied ONCE from the template rows this database
// already stores into their new settings row (A29) — the go-live of the company's-facts card on the
// contract templates page.
//
// WHY A STEP. Until this deploy the contract, form 1 and the bank letter printed the company's facts
// (who signs for it and its head office, the establishment's insurance number and address, the
// insured basic wage, the payroll bank and the company's code there) from text written in the
// papers' code. The code now prints them from `{{company.*}}` placeholders and holds none of them.
// The boot's template sync is about to rewrite the stored rows to the new revisions, and that
// rewrite erases the only copy of the values this database holds. So, once, BEFORE the sync, each
// value is read from the stored row and written into the settings row — ONLY where the settings
// hold none (a fact HR already typed is never overwritten). The run row keeps COUNTS only.
//
// FROM THE DATABASE, NEVER FROM CODE. This file holds no value, no word of the papers and no
// figure (a spec pins it). It finds each value by matching the NEW sections of a paper, with the
// company placeholders as capture groups, against the OLD row as stored: the release changed
// nothing but literal into placeholder, so the new text with the old values in place IS the old
// text. A row that does not match exactly — a word changed, a capture holding markup, the same
// fact read twice as two different things, a value its rule refuses, a row that reads two ways —
// is not guessed at.
//
// HELD, NOT LOST. If anything stops the copy (a mismatch, a contract already generated from the old
// contract row, no seeded admin, an error), nothing is written, no run is recorded, and the sync is
// told to HOLD the papers' new revisions: they keep printing exactly as they do today, from their
// stored rows, and the next boot tries again. A contract generated from the old row is the one case
// a later boot does not cure by itself: its reprint would read the rewritten row, so the revision
// stays held until a code decision.
//
// ONLY WHERE PAPERS WERE PRINTED. A database that never printed a hiring paper (a developer's, CI,
// a preview, a fresh install) gets no value copied: the run closes there for good as `notLive`, and
// the sync rewrites its rows, so the values leave that database too.
//
// ONCE: a versioned run key in `hr_go_live_runs`. ONE TRANSACTION: the settings row and the run row
// commit together or not at all. AUDITED like any settings save, under the seeding admin, with a
// `source` line naming this run. AWAITED, and the api only: `server.ts` runs it right before the
// template sync, which is the one exception to "go-live steps are not awaited" — the sync must not
// start until the copy is done. The worker runs neither. The next release deletes this file.
import mongoose from 'mongoose';
import {
  HIRING_PAPER_SETTING_FIELDS,
  foldHiringPaperSetting,
  hiringPaperSettingFits,
  type HiringPaperSettingField,
} from '@ecms/contracts';
import { env, isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { userService } from '../../../platform/users';
import { diffChanges } from '../../../shared/utils/diff';
import { CandidateDraftModel } from '../contracts/candidates/candidate-draft.model';
import { ContractTemplateModel } from '../contracts/contract-templates/contract-template.model';
import { ContractModel } from '../contracts/contracts/contract.model';
import { HIRING_PAPERS, type HiringPaper } from '../contracts/hiring-templates/hiring-papers';
import {
  hiringFactPapers,
  isBootRow,
  preparedSections,
} from '../contracts/hiring-templates/hiring-templates.sync';
import {
  HIRING_PAPER_SETTINGS_KEY,
  ensureHiringPaperSettingsIndexes,
} from '../contracts/paper-settings/hiring-paper-settings.model';
import { hiringPaperSettingsRepository } from '../contracts/paper-settings/hiring-paper-settings.repository';
import {
  ensureHrGoLiveRunIndexes,
  isHrGoLiveRunDone,
  recordHrGoLiveRun,
} from './go-live-run.model';

/** The run key — versioned, so another copy is a decision and never a redeploy's accident. */
export const HIRING_PAPER_FACTS_TO_DB_MARK = 'go-live:hr-hiring-paper-facts-to-db:v1';

/** A paper's three sections, as the template service stores them. */
export interface PaperSections {
  header: string;
  body: string;
  footer: string;
}

const SECTION_NAMES = ['header', 'body', 'footer'] as const;

/**
 * What a captured value may hold: no markup, no placeholder, no entity — read twice, shortest and
 * longest, which must agree (see `captureFacts`).
 */
const CAPTURE = '([^<>{}&]+?)';
const CAPTURE_LONGEST = '([^<>{}&]+)';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type CaptureResult =
  { matched: true; values: Partial<Record<HiringPaperSettingField, string>> } | { matched: false };

/**
 * The company's facts a STORED paper printed, read by pattern from the paper's NEW sections. Pure.
 *
 * `template` is the new code's prepared sections, `stored` the row's. Each section of `template` is
 * cut at every `{{company.<fact>}}` among `facts`; its literal pieces must appear in `stored`
 * exactly, and what lies between them is the fact's value. Any other placeholder is literal text in
 * both. The result is `matched: false` when a section does not match, when one fact is read twice
 * as two different values (after folding the digits), when a value breaks its rule, or when the
 * section can be split in more than one way: a value holding the very words that follow it (the
 * shortest and the longest reading differ) is not guessed at either.
 */
export const captureFacts = (
  template: PaperSections,
  stored: PaperSections,
  facts: readonly HiringPaperSettingField[] = HIRING_PAPER_SETTING_FIELDS.map((def) => def.field),
): CaptureResult => {
  const wanted = HIRING_PAPER_SETTING_FIELDS.filter((def) => facts.includes(def.field));
  const placeholder = new RegExp(
    `\\{\\{\\s*(${wanted.map((def) => escapeRegExp(def.placeholder)).join('|')})\\s*\\}\\}`,
    'g',
  );
  const raw: { field: HiringPaperSettingField; value: string }[] = [];
  for (const name of SECTION_NAMES) {
    const text = template[name];
    const fields: HiringPaperSettingField[] = [];
    const pieces: string[] = [];
    let last = 0;
    if (wanted.length > 0) {
      for (const match of text.matchAll(placeholder)) {
        const def = wanted.find((one) => one.placeholder === match[1]);
        if (def === undefined || match.index === undefined) continue;
        pieces.push(text.slice(last, match.index));
        fields.push(def.field);
        last = match.index + match[0].length;
      }
    }
    pieces.push(text.slice(last));
    const literal = pieces.map(escapeRegExp);
    const found = new RegExp(`^${literal.join(CAPTURE)}$`).exec(stored[name]);
    if (found === null) return { matched: false };
    // One reading only: the longest captures must be the shortest ones. Two that differ mean a value
    // holds the words that follow it, and which split the old row printed cannot be told.
    const longest = new RegExp(`^${literal.join(CAPTURE_LONGEST)}$`).exec(stored[name]);
    if (longest === null || longest.some((part, index) => part !== found[index]))
      return { matched: false };
    fields.forEach((field, index) => raw.push({ field, value: found[index + 1] ?? '' }));
  }
  const values: Partial<Record<HiringPaperSettingField, string>> = {};
  for (const { field, value } of raw) {
    const folded = foldHiringPaperSetting(value);
    const def = HIRING_PAPER_SETTING_FIELDS.find((one) => one.field === field);
    if (def === undefined || folded === '' || !hiringPaperSettingFits(def, folded))
      return { matched: false };
    const seen = values[field];
    if (seen !== undefined && seen !== folded) return { matched: false };
    values[field] = folded;
  }
  return { matched: true, values };
};

/**
 * What the run row keeps — counts only: the source rows read, the facts written and the ones HR had
 * already set, the fact papers HR edited (never read; they keep their text); on a database that
 * never printed a hiring paper, `notLive` and nothing written.
 */
export type HiringPaperFactsRunOutcome = {
  rows: number;
  written: number;
  alreadySet: number;
  edited: number;
  notLive?: true;
};

export type HiringPaperFactsOutcome =
  | { status: 'alreadyDone'; hold: string[] }
  | ({ status: 'done'; hold: string[] } & HiringPaperFactsRunOutcome)
  | { status: 'noAdmin'; hold: string[] }
  | {
      status: 'held';
      hold: string[];
      rows: number;
      unmatched: number;
      heldContracts: number;
      edited: number;
    };

/** One fact paper whose stored row the sync is about to rewrite. */
interface SourceRow {
  paper: HiringPaper;
  templateVersion: number;
  sections: PaperSections;
}

/** The line every audit entry of this step carries, naming the run that wrote it. */
const sourceLine = { field: 'source', old: null, new: HIRING_PAPER_FACTS_TO_DB_MARK };

/** Has this database printed a hiring paper? Then somebody relied on what the old rows printed. */
export const hiringPapersPrintedHere = async (): Promise<boolean> => {
  if ((await CandidateDraftModel.exists({ printCount: { $gt: 0 } })) !== null) return true;
  const keys = HIRING_PAPERS.map((paper) => paper.key);
  if (
    (await ContractModel.exists({
      templateKey: { $in: keys },
      pinnedTemplateVersion: { $ne: null },
    })) !== null
  ) {
    return true;
  }
  const printed = await mongoose.connection.collection('audit_logs').findOne(
    {
      action: 'export',
      'entityRef.moduleId': 'hr',
      changes: { $elemMatch: { field: 'format', new: 'hiringPack' } },
    },
    { projection: { _id: 1 } },
  );
  return printed !== null;
};

/** The fact papers' stored rows: the ones the sync will rewrite, and how many HR edited. */
const readSources = async (): Promise<{ sources: SourceRow[]; edited: number }> => {
  const sources: SourceRow[] = [];
  let edited = 0;
  for (const paper of hiringFactPapers()) {
    const rows = await ContractTemplateModel.find({ key: paper.key }).lean();
    if (rows.length === 0) continue;
    if (!isBootRow(rows)) {
      edited += 1;
      continue;
    }
    const [row] = rows;
    if ((row.paperRevision ?? 1) >= (paper.revision ?? 1)) continue;
    sources.push({ paper, templateVersion: row.templateVersion, sections: row.sections });
  }
  return { sources, edited };
};

/** Every fact paper's key: what the sync holds when the copy cannot be made. */
const holdAll = (): string[] => hiringFactPapers().map((paper) => paper.key);

/** Close the run with counts and nothing written (a fresh database, or one never printed from). */
const closeEmpty = async (outcome: HiringPaperFactsRunOutcome): Promise<HiringPaperFactsOutcome> =>
  unitOfWork(async (session): Promise<HiringPaperFactsOutcome> => {
    if (await isHrGoLiveRunDone(HIRING_PAPER_FACTS_TO_DB_MARK, session))
      return { status: 'alreadyDone', hold: [] };
    await recordHrGoLiveRun(HIRING_PAPER_FACTS_TO_DB_MARK, outcome, session);
    return { status: 'done', hold: [], ...outcome };
  });

/** Run the copy. Exported so a test can drive it against a real database. */
export const copyHiringPaperFactsToDb = async (): Promise<HiringPaperFactsOutcome> => {
  // 1. A run that is done is asked first, outside any transaction, so a boot after it reads nothing.
  if (await isHrGoLiveRunDone(HIRING_PAPER_FACTS_TO_DB_MARK))
    return { status: 'alreadyDone', hold: [] };

  // 2. The unique keys before the transaction inserts — `autoIndex` is off in production.
  await ensureHrGoLiveRunIndexes();
  await ensureHiringPaperSettingsIndexes();

  // 3. The rows the sync is about to rewrite. None (a fresh database, or every one edited): the
  //    sync writes the new revisions and there is nothing to copy.
  const { sources, edited } = await readSources();
  if (sources.length === 0) return closeEmpty({ rows: 0, written: 0, alreadySet: 0, edited });

  // 4. Never printed from: no real value is copied, and the step is closed for good.
  if (!(await hiringPapersPrintedHere())) {
    return closeEmpty({ rows: sources.length, written: 0, alreadySet: 0, edited, notLive: true });
  }

  // 5. A contract generated from the old contract row would reprint from the rewritten one.
  let heldContracts = 0;
  for (const source of sources) {
    if (source.paper.kind !== 'contract') continue;
    heldContracts += await ContractModel.countDocuments({
      templateKey: source.paper.key,
      pinnedTemplateVersion: source.templateVersion,
    });
  }

  // 6. The values, by pattern, from each stored row.
  const captured: Partial<Record<HiringPaperSettingField, string>> = {};
  let unmatched = 0;
  for (const source of sources) {
    const result = captureFacts(preparedSections(source.paper).sections, source.sections);
    if (!result.matched) {
      unmatched += 1;
      continue;
    }
    for (const [field, value] of Object.entries(result.values) as [
      HiringPaperSettingField,
      string,
    ][]) {
      if (captured[field] !== undefined && captured[field] !== value) unmatched += 1;
      captured[field] = value;
    }
  }

  // 7. Held: nothing written, nothing recorded; the papers keep printing from their stored rows.
  if (heldContracts > 0 || unmatched > 0) {
    return {
      status: 'held',
      hold: holdAll(),
      rows: sources.length,
      unmatched,
      heldContracts,
      edited,
    };
  }

  // 8. The seeding admin authors the write. Without one nothing is written and no run is recorded,
  //    so the next boot after the seed copies.
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) return { status: 'noAdmin', hold: holdAll() };
  const by = String(admin._id);

  // 9. One transaction: the facts only where the settings hold none, and the run row.
  const { outcome, audit } = await unitOfWork(async (session) => {
    if (await isHrGoLiveRunDone(HIRING_PAPER_FACTS_TO_DB_MARK, session)) {
      return {
        outcome: { status: 'alreadyDone', hold: [] } as HiringPaperFactsOutcome,
        audit: null,
      };
    }
    const row = await hiringPaperSettingsRepository.findCurrent(session);
    const fields: Partial<Record<HiringPaperSettingField, string>> = {};
    let alreadySet = 0;
    for (const [field, value] of Object.entries(captured) as [HiringPaperSettingField, string][]) {
      if ((row?.[field] ?? '').trim() === '') fields[field] = value;
      else alreadySet += 1;
    }
    const written = Object.keys(fields).length;
    let audit: { id: string; action: 'create' | 'update'; before: Record<string, unknown> } | null =
      null;
    if (written > 0) {
      if (row === null) {
        const saved = await hiringPaperSettingsRepository.create(
          { key: HIRING_PAPER_SETTINGS_KEY, ...fields },
          { by, session },
        );
        audit = { id: String(saved._id), action: 'create', before: {} };
      } else {
        await hiringPaperSettingsRepository.updateById(String(row._id), fields, {
          by,
          version: row.__v,
          session,
        });
        // What the row held before: blanks (that is why they are written).
        audit = {
          id: String(row._id),
          action: 'update',
          before: Object.fromEntries(Object.keys(fields).map((f) => [f, ''])),
        };
      }
    }
    const counts: HiringPaperFactsRunOutcome = {
      rows: sources.length,
      written,
      alreadySet,
      edited,
    };
    await recordHrGoLiveRun(HIRING_PAPER_FACTS_TO_DB_MARK, counts, session);
    return {
      outcome: { status: 'done', hold: [], ...counts } as HiringPaperFactsOutcome,
      audit: audit === null ? null : { ...audit, after: fields },
    };
  });

  // 10. After the commit, as every settings save is audited: the entry names the run that wrote it.
  if (audit !== null) {
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'hiringPaperSettings', entityId: audit.id },
      action: audit.action,
      changes: [...diffChanges(audit.before, audit.after), sourceLine],
      actor: { userId: by, ip: null, userAgent: null },
    });
  }
  return outcome;
};

/**
 * What the api awaits right before the template sync: run the copy and say what happened — counts
 * only — and which papers the sync must hold. It never throws: on any error every fact paper is
 * held, so they keep printing as they do. Under test it does nothing.
 */
export const runHiringPaperFactsBeforeSync = async (): Promise<{ hold: string[] }> => {
  if (isTest) return { hold: [] };
  try {
    const outcome = await copyHiringPaperFactsToDb();
    if (outcome.status === 'done') {
      logger.warn(
        outcome,
        outcome.notLive === true
          ? 'hr go-live: no hiring paper was ever printed here; no company fact copied, and the step is closed for good'
          : "hr go-live: the company's facts were copied from the stored hiring papers into their settings; done, and never again",
      );
    } else if (outcome.status === 'held') {
      logger.error(
        outcome,
        "hr go-live: the company's facts could not be copied from the stored hiring papers; nothing was written, the run is NOT recorded, and the papers' new revisions are held",
      );
    } else if (outcome.status === 'noAdmin') {
      logger.error(
        { hold: outcome.hold },
        "hr go-live: no seeded admin to author the company's facts; nothing was written, the run is NOT recorded, and the papers' new revisions are held",
      );
    }
    return { hold: outcome.hold };
  } catch (error) {
    // The error's name and code only: a message could quote a value.
    const failure = error as { name?: unknown; code?: unknown };
    const hold = holdAll();
    logger.error(
      { error: failure.name ?? null, code: failure.code ?? null, hold },
      "hr go-live: copying the company's facts failed; nothing was written and the papers' new revisions are held",
    );
    return { hold };
  }
};
