// The one-off copy of the company's facts from the stored hiring papers into «بيانات الشركة في أوراق
// التعيين» (A29, `go-live:hr-hiring-paper-facts-to-db:v1`), against a real mongo with transactions.
//
// What only a database can prove: the values are read from the ROWS as an earlier release stored
// them (built here from the new papers with invented values in place), written once, only where the
// settings hold none, with the run row in one transaction; a database that never printed a paper
// gets nothing; and whatever stops the copy writes nothing and holds the papers' new revisions, so
// they keep printing as they did.
//
// Every value here is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HIRING_PAPER_SETTING_FIELDS, type HiringPaperSettingsValues } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { env } from '../../src/infrastructure/config/env';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { userService } from '../../src/platform/users';
import { CandidateDraftModel } from '../../src/modules/hr/contracts/candidates/candidate-draft.model';
import { ContractTemplateModel } from '../../src/modules/hr/contracts/contract-templates/contract-template.model';
import { ContractModel } from '../../src/modules/hr/contracts/contracts/contract.model';
import { renderFormHtml } from '../../src/modules/hr/contracts/contracts/contract-render';
import { HIRING_PAPERS } from '../../src/modules/hr/contracts/hiring-templates/hiring-papers';
import {
  preparedSections,
  syncHiringTemplates,
} from '../../src/modules/hr/contracts/hiring-templates/hiring-templates.sync';
import { HiringPaperSettingsModel } from '../../src/modules/hr/contracts/paper-settings/hiring-paper-settings.model';
import { hiringPaperSettingsRepository } from '../../src/modules/hr/contracts/paper-settings/hiring-paper-settings.repository';
import { extractPlaceholders } from '../../src/modules/hr/contracts/shared/template-html';
import { HrGoLiveRunModel } from '../../src/modules/hr/go-live/go-live-run.model';
import {
  HIRING_PAPER_FACTS_TO_DB_MARK,
  copyHiringPaperFactsToDb,
  runHiringPaperFactsBeforeSync,
} from '../../src/modules/hr/go-live/hiring-paper-facts-to-db';

let replSet: MongoMemoryReplSet | null = null;

const CONTRACT = 'egycash.hiring.contract';
const FORM_ONE = 'egycash.hiring.insurance-form-1';
const BANK_LETTER = 'egycash.hiring.bank-letter';
const FACT_PAPERS = [CONTRACT, FORM_ONE, BANK_LETTER];

/** Invented facts, as the previous release printed them (form 1 in Arabic figures). */
const INVENTED: HiringPaperSettingsValues = {
  headOfficeAddress: 'شارع التجربة، حي العينة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة، المدينة',
  payrollBankName: 'بنك التجربة الوطني',
  payrollBankCode: '00004',
};
const ARABIC_FIGURES = (text: string) =>
  text.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
const FORM_ONE_AS_PRINTED: HiringPaperSettingsValues = {
  ...INVENTED,
  insuranceNumber: ARABIC_FIGURES(INVENTED.insuranceNumber),
  insuranceAddress: ARABIC_FIGURES(INVENTED.insuranceAddress),
};

interface Sections {
  header: string;
  body: string;
  footer: string;
}
const paper = (key: string) => {
  const found = HIRING_PAPERS.find((p) => p.key === key);
  if (found === undefined) throw new Error(`no paper ${key}`);
  return found;
};
const filled = (sections: Sections, values: HiringPaperSettingsValues): Sections => {
  const fill = (text: string) =>
    text.replace(
      /\{\{company\.([a-zA-Z]+)\}\}/g,
      (match, field: string) => values[field as keyof HiringPaperSettingsValues] ?? match,
    );
  return {
    header: fill(sections.header),
    body: fill(sections.body),
    footer: fill(sections.footer),
  };
};
const allText = (s: Sections) => `${s.header}\n${s.body}\n${s.footer}`;

/** The three fact papers' rows as the previous release stored them: one revision back, values in. */
const asPreviousRelease = async (): Promise<void> => {
  for (const key of FACT_PAPERS) {
    const p = paper(key);
    const sections = filled(
      preparedSections(p).sections,
      key === FORM_ONE ? FORM_ONE_AS_PRINTED : INVENTED,
    );
    await ContractTemplateModel.updateOne(
      { key },
      {
        $set: {
          sections,
          placeholders: extractPlaceholders(allText(sections)),
          paperRevision: (p.revision ?? 1) - 1,
        },
      },
    );
  }
};
const row = async (key: string) => {
  const found = await ContractTemplateModel.find({ key }).lean();
  expect(found, key).toHaveLength(1);
  return found[0]!;
};
/** This database printed hiring papers: a candidate's set was printed once. */
const printedOnce = async (): Promise<void> => {
  await CandidateDraftModel.collection.insertOne({
    offerId: new Types.ObjectId(),
    printCount: 1,
    isDeleted: false,
  });
};
const runRow = () => HrGoLiveRunModel.findOne({ key: HIRING_PAPER_FACTS_TO_DB_MARK }).lean();
const settingsAudits = () =>
  mongoose.connection
    .collection('audit_logs')
    .find({ 'entityRef.entityType': 'hiringPaperSettings' })
    .toArray();
const revisedFactPapers = async (hold: string[] = []) =>
  (await syncHiringTemplates({ hold })).revised.filter((key) => FACT_PAPERS.includes(key)).sort();

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-paper-facts-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

/** A database as the release finds it: the papers as the boot wrote them, nothing copied yet. */
beforeEach(async () => {
  await HrGoLiveRunModel.deleteMany({});
  await HiringPaperSettingsModel.deleteMany({});
  await ContractTemplateModel.deleteMany({ key: /^egycash\.hiring\./ });
  await CandidateDraftModel.collection.deleteMany({});
  await ContractModel.collection.deleteMany({});
  await mongoose.connection
    .collection('audit_logs')
    .deleteMany({ 'entityRef.entityType': 'hiringPaperSettings' });
});

describe("the copy of the company's facts, once, from the stored papers", () => {
  it("does nothing under test from the boot — the deploy's own call", async () => {
    expect(await runHiringPaperFactsBeforeSync()).toEqual({ hold: [] });
    expect(await runRow()).toBeNull();
  });

  it('closes on a fresh database — nothing to copy — and the sync writes the new revisions', async () => {
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toEqual({
      status: 'done',
      hold: [],
      rows: 0,
      written: 0,
      alreadySet: 0,
      edited: 0,
    });
    expect((await runRow())?.outcome).toEqual({ rows: 0, written: 0, alreadySet: 0, edited: 0 });
    const report = await syncHiringTemplates();
    expect(report.published).toEqual(expect.arrayContaining(FACT_PAPERS));
    expect((await row(CONTRACT)).paperRevision).toBe(paper(CONTRACT).revision);
  });

  it('copies nothing into a database that never printed a paper, and the values leave its rows', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toEqual({
      status: 'done',
      hold: [],
      rows: 3,
      written: 0,
      alreadySet: 0,
      edited: 0,
      notLive: true,
    });
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(0);
    expect(await revisedFactPapers(outcome.hold)).toEqual([...FACT_PAPERS].sort());
    const rows = await ContractTemplateModel.find({ key: /^egycash\.hiring\./ }).lean();
    const text = JSON.stringify(rows.map((r) => r.sections));
    for (const value of [...Object.values(INVENTED), ...Object.values(FORM_ONE_AS_PRINTED)]) {
      expect(text.includes(value), 'a value left in a row').toBe(false);
    }
    expect((await row(CONTRACT)).placeholders).toEqual(
      expect.arrayContaining(['company.signatoryName']),
    );
  });

  it('writes nothing and records nothing without the seeded admin — the papers are held; with one, it copies', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    expect(await userService.findByEmail(env.SEED_ADMIN_EMAIL)).toBeNull();
    const held = await copyHiringPaperFactsToDb();
    expect(held).toEqual({ status: 'noAdmin', hold: FACT_PAPERS });
    expect(await runRow()).toBeNull();
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(0);
    expect(await revisedFactPapers(held.hold)).toEqual([]);

    await userService.create(
      {
        email: env.SEED_ADMIN_EMAIL,
        firstName: { ar: 'م', en: 'A' },
        lastName: { ar: 'م', en: 'A' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    expect(await copyHiringPaperFactsToDb()).toMatchObject({ status: 'done', written: 8 });
  });

  it('copies every fact from a printed database, Latin figures, audited, counts only — then the sync revises the three', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    const before = {
      form: renderFormHtml({ ...(await row(FORM_ONE)), language: 'ar' }, [], {
        logoDataUri: 'data:,',
        lines: ['شركة'],
      }),
      letter: renderFormHtml({ ...(await row(BANK_LETTER)), language: 'ar' }, [], {
        logoDataUri: 'data:,',
        lines: ['شركة'],
      }),
    };

    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toEqual({
      status: 'done',
      hold: [],
      rows: 3,
      written: 8,
      alreadySet: 0,
      edited: 0,
    });
    const settings = await hiringPaperSettingsRepository.findCurrent();
    expect(settings).toMatchObject(INVENTED);
    expect(settings?.insuranceNumber).toMatch(/^[0-9]+$/);

    const audits = await settingsAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('create');
    expect(audits[0]?.changes).toEqual(
      expect.arrayContaining([{ field: 'source', old: null, new: HIRING_PAPER_FACTS_TO_DB_MARK }]),
    );

    const run = await runRow();
    expect(run?.outcome).toEqual({ rows: 3, written: 8, alreadySet: 0, edited: 0 });
    // Without its id, which is random: about one in 4,000 holds «0003» by chance.
    const kept = JSON.stringify({ ...run, _id: undefined });
    for (const value of [...Object.values(INVENTED), ...Object.values(FORM_ONE_AS_PRINTED)]) {
      expect(kept.includes(value), 'a value in the run row').toBe(false);
    }

    expect(await revisedFactPapers(outcome.hold)).toEqual([...FACT_PAPERS].sort());
    // The rewritten form 1 and bank letter print what the stored rows printed.
    const values = HIRING_PAPER_SETTING_FIELDS.map((def) => ({
      key: def.placeholder,
      value: settings?.[def.field] ?? '',
      source: 'company' as const,
      overriddenBy: null,
    }));
    const after = {
      form: renderFormHtml({ ...(await row(FORM_ONE)), language: 'ar' }, values, {
        logoDataUri: 'data:,',
        lines: ['شركة'],
      }),
      letter: renderFormHtml({ ...(await row(BANK_LETTER)), language: 'ar' }, values, {
        logoDataUri: 'data:,',
        lines: ['شركة'],
      }),
    };
    expect(after).toEqual(before);
  });

  it('never writes over a fact HR already set', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    await hiringPaperSettingsRepository.create(
      { key: 'default', signatoryName: 'اسم كتبه الموظف' },
      { by: null },
    );
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toMatchObject({ status: 'done', written: 7, alreadySet: 1 });
    expect((await hiringPaperSettingsRepository.findCurrent())?.signatoryName).toBe(
      'اسم كتبه الموظف',
    );
    expect((await settingsAudits())[0]?.action).toBe('update');
  });

  it('never reads a paper HR edited — it keeps its text — and copies the others', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    await ContractTemplateModel.updateOne(
      { key: CONTRACT },
      { $set: { updatedBy: new Types.ObjectId() } },
    );
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toEqual({
      status: 'done',
      hold: [],
      rows: 2,
      written: 5,
      alreadySet: 0,
      edited: 1,
    });
    expect(await hiringPaperSettingsRepository.findCurrent()).toMatchObject({
      signatoryName: '',
      insuranceNumber: INVENTED.insuranceNumber,
    });
    expect(await revisedFactPapers(outcome.hold)).toEqual([BANK_LETTER, FORM_ONE].sort());
  });

  it('holds everything while a contract is generated from the old contract row', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await ContractModel.collection.insertOne({
      templateKey: CONTRACT,
      pinnedTemplateVersion: 1,
      isDeleted: false,
    });
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toEqual({
      status: 'held',
      hold: FACT_PAPERS,
      rows: 3,
      unmatched: 0,
      heldContracts: 1,
      edited: 0,
    });
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(0);
    expect(await runRow()).toBeNull();
    expect(await revisedFactPapers(outcome.hold)).toEqual([]);
    // The papers print as they did: the rows still hold their text.
    expect(JSON.stringify((await row(BANK_LETTER)).sections)).toContain(INVENTED.payrollBankName);
  });

  it('holds everything when a stored row does not match the papers word for word', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    const letter = await row(BANK_LETTER);
    await ContractTemplateModel.updateOne(
      { key: BANK_LETTER },
      {
        $set: {
          'sections.body': letter.sections.body.replace('تحية طيبة و بعد', 'تحية طيبة وبعد'),
        },
      },
    );
    const outcome = await copyHiringPaperFactsToDb();
    expect(outcome).toMatchObject({
      status: 'held',
      hold: FACT_PAPERS,
      unmatched: 1,
      heldContracts: 0,
    });
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(0);
    expect(await runRow()).toBeNull();
    expect(await revisedFactPapers(outcome.hold)).toEqual([]);
  });

  it('runs once: a second run reads nothing, and a fact HR clears afterwards stays cleared', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    expect(await copyHiringPaperFactsToDb()).toMatchObject({ status: 'done', written: 8 });
    const saved = await hiringPaperSettingsRepository.findCurrent();
    await hiringPaperSettingsRepository.updateById(
      String(saved?._id),
      { payrollBankCode: '' },
      { by: null, version: saved?.__v ?? 0 },
    );
    expect(await copyHiringPaperFactsToDb()).toEqual({ status: 'alreadyDone', hold: [] });
    expect((await hiringPaperSettingsRepository.findCurrent())?.payrollBankCode).toBe('');
  });

  it('two processes at once: one run row, one settings row', async () => {
    await syncHiringTemplates();
    await asPreviousRelease();
    await printedOnce();
    const results = await Promise.allSettled([
      copyHiringPaperFactsToDb(),
      copyHiringPaperFactsToDb(),
    ]);
    const done = results.filter((r) => r.status === 'fulfilled' && r.value.status === 'done');
    expect(done).toHaveLength(1);
    expect(await HrGoLiveRunModel.countDocuments({ key: HIRING_PAPER_FACTS_TO_DB_MARK })).toBe(1);
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(1);
  });
});
