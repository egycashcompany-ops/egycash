// The Fleet signatories copied into the database, once — against a real mongo.
//
// What is proved here is what the pure spec cannot see: on the database that went live, the names
// the papers printed until now land in the three stores their screens save to and read back
// exactly as before — the seven custody papers, the licence set-up, the reports' three names —
// written ONLY where the reader fell back to the code; a set-up somebody saved, a paper somebody
// saved, a name somebody saved are kept as they are. A database that never went live gets no name
// at all. The step needs the seeding admin, reports counts only, and happens once.
//
// The names a test saves itself are INVENTED. The names the step writes are read from the step's
// own constants, never spelled out here.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES,
  FLEET_CUSTODY_PAPERS,
  FleetSettingKeys,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { env } from '../../src/infrastructure/config/env';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { SettingValueModel } from '../../src/platform/settings/setting-value.model';
import { FleetCustodyPaperSettingsModel } from '../../src/modules/fleet/custody/custody-paper-settings.model';
import { fleetCustodyPapersService } from '../../src/modules/fleet/custody/custody-papers.service';
import { FleetLicenseExpenseSettingsModel } from '../../src/modules/fleet/license-expenses/license-expense-settings.model';
import { fleetLicenseExpenseService } from '../../src/modules/fleet/license-expenses/license-expense.service';
import { FleetGoLiveRunModel } from '../../src/modules/fleet/go-live/go-live-run.model';
import { VEHICLE_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/vehicles';
import {
  FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK,
  SHIPPED_LICENSE_EXPENSE_SIGNATURES,
  SHIPPED_REPORT_NAMES,
  runFleetSignatoriesToDbGoLive,
  shippedPaper,
} from '../../src/modules/fleet/go-live/settings-defaults-to-db';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const DONE = new Date('2026-10-05T08:00:00.000Z');
const REPORT_NAME_KEYS: string[] = [
  FleetSettingKeys.ReportPreparedByName,
  FleetSettingKeys.ReportApprovedByName,
  FleetSettingKeys.ReportEndorsedByName,
];

/** Invented people, as somebody would have typed them on a screen. */
const SAVED_TYRES = {
  blocks: [
    { role: 'preparer', office: 'مشرف الصيانة', name: 'النقيب / سامح فكري رضوان', on: true },
    { role: 'director', office: 'مدير إدارة الحركة', name: 'عميد / وليد شاكر', on: true },
    { role: 'endorser', office: '', name: '', on: false },
  ],
  note: '',
};
const SAVED_LICENCE = { agent: 'نادر فوزي سليم', director: '', generalManager: 'المدير العام' };
const SAVED_PREPARER = 'م / سامح فكري رضوان';

const runRow = () =>
  FleetGoLiveRunModel.findOne({ key: FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK }).lean().exec();

/** The organization's report names, as `GET /settings/me` resolves them. */
const reportNames = async (): Promise<Record<string, unknown>> => {
  const all = await settingsService.resolveAll({ userId: null, branchId: null });
  return Object.fromEntries(
    all.filter((s) => REPORT_NAME_KEYS.includes(s.key)).map((s) => [s.key, s.value]),
  );
};

const markLive = () =>
  FleetGoLiveRunModel.create({
    key: VEHICLE_GO_LIVE_MARK,
    status: 'done',
    leaseUntil: DONE,
    startedAt: DONE,
    finishedAt: DONE,
    outcome: { cars: 0 },
  });

/** A database as each scenario starts it: no run, no set-up, no saved name, nothing audited. */
const wipe = async (): Promise<void> => {
  await FleetGoLiveRunModel.deleteMany({}).exec();
  await FleetCustodyPaperSettingsModel.deleteMany({}).exec();
  await FleetLicenseExpenseSettingsModel.deleteMany({}).exec();
  await SettingValueModel.deleteMany({ key: { $in: REPORT_NAME_KEYS } }).exec();
  await AuditLogModel.deleteMany({}).exec();
};

let adminId = '';

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('before the database is seeded', () => {
  beforeEach(wipe);

  it('refuses, unclaimed, without the seeding admin — and writes nothing', async () => {
    await markLive();
    await runFleetSignatoriesToDbGoLive();

    const row = await runRow();
    expect(row?.status).toBe('running');
    expect(row?.outcome).toMatchObject({ reason: 'no-admin', refused: true });
    expect(await FleetCustodyPaperSettingsModel.countDocuments().exec()).toBe(0);
    expect(await FleetLicenseExpenseSettingsModel.countDocuments().exec()).toBe(0);
    expect(await SettingValueModel.countDocuments({ key: { $in: REPORT_NAME_KEYS } }).exec()).toBe(
      0,
    );
  });

  it('seeds the admin the other scenarios are authored by', async () => {
    const { user } = await userService.create(
      {
        email: env.SEED_ADMIN_EMAIL,
        firstName: { ar: 'مدير', en: 'Admin' },
        lastName: { ar: 'النظام', en: 'System' },
        locale: 'ar',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    adminId = String(user._id);
    expect(adminId).not.toBe('');
  });
});

describe('a database that never went live', () => {
  beforeEach(wipe);

  it('gets no name at all, and the step is closed for good', async () => {
    await runFleetSignatoriesToDbGoLive();

    const row = await runRow();
    expect(row?.status).toBe('done');
    expect(row?.outcome).toEqual({
      custodyPapersWritten: 0,
      custodyPapersKept: 0,
      licenseSetupWritten: 0,
      licenseSetupKept: 0,
      reportNamesWritten: 0,
      reportNamesKept: 0,
      notLive: true,
    });
    expect(await FleetCustodyPaperSettingsModel.countDocuments().exec()).toBe(0);
    expect(await FleetLicenseExpenseSettingsModel.countDocuments().exec()).toBe(0);
    expect(await SettingValueModel.countDocuments({ key: { $in: REPORT_NAME_KEYS } }).exec()).toBe(
      0,
    );
    // …so its papers print the code's offices over blank lines.
    const papers = (await fleetCustodyPapersService.getSettings()).papers;
    for (const paper of FLEET_CUSTODY_PAPERS) {
      expect(papers[paper], paper).toEqual(DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES[paper]);
      for (const block of papers[paper].blocks) expect(block.name, paper).toBe('');
    }
    expect((await fleetLicenseExpenseService.getSettings()).signatures).toEqual({
      agent: '',
      director: '',
      generalManager: '',
    });
    expect(Object.values(await reportNames())).toEqual(['', '', '']);

    // Even once it goes live later, the closed step never runs again.
    await markLive();
    await runFleetSignatoriesToDbGoLive();
    expect(await FleetCustodyPaperSettingsModel.countDocuments().exec()).toBe(0);
  });
});

describe('the database that went live, with nothing saved', () => {
  beforeAll(async () => {
    await wipe();
    await markLive();
    await runFleetSignatoriesToDbGoLive();
  });

  it('prints every custody paper with the names it printed before', async () => {
    const settings = await fleetCustodyPapersService.getSettings();
    expect(settings.version).toBe(0);
    for (const paper of FLEET_CUSTODY_PAPERS) {
      expect(settings.papers[paper], paper).toEqual(shippedPaper(paper));
    }
    // A memo made now snapshots the same names.
    expect(await fleetCustodyPapersService.signaturesFor('wash')).toEqual(shippedPaper('wash'));
  });

  it('starts every licence memo from the same three signatures, with no template yet', async () => {
    const settings = await fleetLicenseExpenseService.getSettings();
    expect(settings.version).toBe(0);
    expect(settings.signatures).toEqual(SHIPPED_LICENSE_EXPENSE_SIGNATURES);
    expect(settings.templates).toEqual({
      renewal: { visa: [], cash: [] },
      extension: { visa: [], cash: [] },
    });
  });

  it('prints every report with the same three names', async () => {
    expect(await reportNames()).toEqual(SHIPPED_REPORT_NAMES);
    const rows = await SettingValueModel.find({ key: { $in: REPORT_NAME_KEYS } })
      .lean()
      .exec();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.scope).toBe('organization');
      expect(row.scopeRef).toBeNull();
      expect(String(row.updatedBy)).toBe(adminId);
    }
  });

  it('is audited under the seeding admin, naming its run', async () => {
    for (const entityType of ['custodyPaperSettings', 'licenseExpenseSettings']) {
      const audits = await AuditLogModel.find({ 'entityRef.entityType': entityType }).lean().exec();
      expect(audits, entityType).toHaveLength(1);
      expect(audits[0]?.action).toBe('create');
      expect(String(audits[0]?.actor.userId)).toBe(adminId);
      expect(audits[0]?.changes).toContainEqual({
        field: 'source',
        old: null,
        new: FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK,
      });
    }
    expect(
      await AuditLogModel.countDocuments({
        'entityRef.entityType': 'setting',
        'entityRef.entityId': { $in: REPORT_NAME_KEYS },
      }).exec(),
    ).toBe(3);
  });

  it('reports counts only, and is done', async () => {
    const row = await runRow();
    expect(row?.status).toBe('done');
    expect(row?.outcome).toEqual({
      custodyPapersWritten: 7,
      custodyPapersKept: 0,
      licenseSetupWritten: 1,
      licenseSetupKept: 0,
      reportNamesWritten: 3,
      reportNamesKept: 0,
    });
  });

  it('happens once — a second boot writes nothing, even over a name changed since', async () => {
    await SettingValueModel.updateOne(
      { key: FleetSettingKeys.ReportPreparedByName, scope: 'organization' },
      { $set: { value: SAVED_PREPARER } },
    ).exec();
    await SettingValueModel.deleteOne({ key: FleetSettingKeys.ReportEndorsedByName }).exec();
    const before = await FleetCustodyPaperSettingsModel.findOne().lean().exec();

    await runFleetSignatoriesToDbGoLive();

    expect((await FleetCustodyPaperSettingsModel.findOne().lean().exec())?.__v).toBe(before?.__v);
    const names = await reportNames();
    expect(names[FleetSettingKeys.ReportPreparedByName]).toBe(SAVED_PREPARER);
    expect(names[FleetSettingKeys.ReportEndorsedByName]).toBe('');
  });
});

describe('the database that went live, with set-ups somebody saved', () => {
  let custodyId = '';
  let licenceVersion = -1;

  beforeAll(async () => {
    await wipe();
    await markLive();
    // The custody set-up: tyres saved by hand, settle saved under a shape the contract no longer
    // accepts, the rest never saved.
    const custody = await FleetCustodyPaperSettingsModel.create({
      key: 'default',
      papers: { tyres: SAVED_TYRES, settle: { blocks: 'old shape' } },
    });
    custodyId = String(custody._id);
    // The licence set-up, saved with a blank director on purpose.
    const licence = await FleetLicenseExpenseSettingsModel.create({
      key: 'default',
      signatures: SAVED_LICENCE,
      templates: null,
    });
    licenceVersion = licence.__v;
    // The preparer's name saved; an approver row whose value no longer parses.
    await SettingValueModel.create([
      {
        key: FleetSettingKeys.ReportPreparedByName,
        scope: 'organization',
        scopeRef: null,
        value: SAVED_PREPARER,
      },
      {
        key: FleetSettingKeys.ReportApprovedByName,
        scope: 'organization',
        scopeRef: null,
        value: 7,
      },
    ]);
    await runFleetSignatoriesToDbGoLive();
  });

  it('keeps a paper somebody saved, and fills only the papers the code printed', async () => {
    const stored = await FleetCustodyPaperSettingsModel.findById(custodyId).lean().exec();
    expect(stored?.__v).toBe(1);
    const papers = stored?.papers as Record<string, unknown>;
    expect(papers['tyres']).toEqual(SAVED_TYRES);
    for (const paper of FLEET_CUSTODY_PAPERS.filter((p) => p !== 'tyres')) {
      expect(papers[paper], paper).toEqual(shippedPaper(paper));
    }
    const audit = await AuditLogModel.findOne({ 'entityRef.entityType': 'custodyPaperSettings' })
      .lean()
      .exec();
    expect(audit?.action).toBe('update');
    expect(audit?.changes.map((change) => change.field)).not.toContain('tyres');
  });

  it('leaves a saved licence set-up exactly as it was — its blank director too', async () => {
    const stored = await FleetLicenseExpenseSettingsModel.findOne().lean().exec();
    expect(stored?.__v).toBe(licenceVersion);
    expect((await fleetLicenseExpenseService.getSettings()).signatures).toEqual(SAVED_LICENCE);
  });

  it('keeps a saved report name; writes the one never saved and the one that no longer parsed', async () => {
    const names = await reportNames();
    expect(names[FleetSettingKeys.ReportPreparedByName]).toBe(SAVED_PREPARER);
    expect(names[FleetSettingKeys.ReportApprovedByName]).toBe(
      SHIPPED_REPORT_NAMES[FleetSettingKeys.ReportApprovedByName],
    );
    expect(names[FleetSettingKeys.ReportEndorsedByName]).toBe(
      SHIPPED_REPORT_NAMES[FleetSettingKeys.ReportEndorsedByName],
    );
  });

  it('counts what it wrote and what it kept', async () => {
    expect((await runRow())?.outcome).toEqual({
      custodyPapersWritten: 6,
      custodyPapersKept: 1,
      licenseSetupWritten: 0,
      licenseSetupKept: 1,
      reportNamesWritten: 2,
      reportNamesKept: 1,
    });
  });
});
