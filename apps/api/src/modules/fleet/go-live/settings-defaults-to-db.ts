// The Fleet papers' SIGNATORIES, copied into the database — once, by the deploy.
//
// Until this release the names Fleet's papers print were CODE DEFAULTS: the seven custody papers'
// («إعداد المذكرات», `fleet-custody-paper-defaults.ts`), the licence memos' (the licence set-up's
// `DEFAULT_LICENSE_EXPENSE_SIGNATURES`) and the printed reports' preparer, approver and endorser
// (`fleet.settings.ts`). They were people's names in the repository, and those defaults are empty
// now. So that not one paper changes, this step writes the names the papers print TODAY into the
// stores their screens already save to — and ONLY where nothing is stored that the paper reads. A
// set-up somebody saved is never touched, not even a blank name in it.
//
// «NOTHING STORED» IS EXACTLY WHERE THE READER FELL BACK TO THE CODE:
//   · custody papers — no set-up row (all seven papers are written), or a row whose paper is
//     missing or no longer passes the contract (that paper alone: `mergePaperSettings`' own rule);
//   · licence memos — no set-up row (a saved row's signatures are read as stored, blank or not);
//   · reports — a name with no organization value that still parses (`resolvedFrom: 'default'`).
// Only the NAMES are written from here. The offices, the papers' notes and the reports' titles name
// nobody: they stayed in the code, and a paper written here takes them from there.
//
// ONLY ON THE DATABASE THAT WENT LIVE. A database the vehicle go-live never finished on — a
// developer's, a fresh install — never printed those papers, and it starts empty: the run is closed
// there without writing a name (`notLive`), and never runs again.
//
// THE NAMES LIVE IN THIS FILE ONLY, until a later release deletes it once production's run is done.
// IT REPORTS COUNTS ONLY — papers, set-ups and names written or kept — never a name.
//
// ONCE PER DATABASE, on the lease every go-live step runs on (`go-live-run.model.ts`), authored by
// the seeding admin as every audited step is. Re-running after a crash is safe by construction:
// whatever an earlier attempt wrote is stored now, and stored is kept. The API starts it
// (`server.ts`); the worker does not.
import {
  DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES,
  FLEET_CUSTODY_PAPERS,
  FleetCustodyPaperSetSchema,
  FleetSettingKeys,
  type FleetCustodyPaper,
  type FleetCustodyPaperSignatures,
  type FleetLicenseExpenseSignatures,
} from '@ecms/contracts';
import { env, isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { settingsService } from '../../../platform/settings';
import { userService } from '../../../platform/users';
import { diffChanges } from '../../../shared/utils/diff';
import { type AuthContext } from '../../../shared/types';
import { fleetCustodyPaperSettingsRepository } from '../custody/custody-paper-settings.repository';
import { fleetLicenseExpenseSettingsRepository } from '../license-expenses/license-expense-settings.repository';
import {
  FleetGoLiveRunModel,
  claimGoLiveRun,
  finishGoLiveRun,
  recordGoLiveFailure,
  recordGoLiveRefusal,
} from './go-live-run.model';
import { VEHICLE_GO_LIVE_MARK } from './vehicles';

/** The run key — versioned like every go-live step's. */
export const FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK = 'go-live:fleet-signatories-to-db:v1';

/** A handful of writes is milliseconds; the lease is the other steps' «certainly dead». */
export const FLEET_SIGNATORIES_TO_DB_GO_LIVE_LEASE_MS = 30 * 60 * 1000;

/** The one set-up row each screen keeps (both services' `SETTINGS_KEY`). */
const SETUP_KEY = 'default';

// ── Today's names, word for word ─────────────────────────────────────────────────────────────

/** The custody papers' names as they print today: per paper, per block, in print order. */
export const SHIPPED_CUSTODY_PAPER_NAMES: Readonly<Record<FleetCustodyPaper, readonly string[]>> = {
  tyres: [
    'النقيب / صلاح صبري علي',
    'عميد / ايهاب عبد السلام سليمان',
    'لواء أ ح / جمال أحمد أبواسماعيل  -  المدير العام',
  ],
  fuel: ['الأستاذ/ عبدالرحمن محمد محمود', 'عميد / ايهاب', 'لواء ا. ح / جمال احمد ابو إسماعيل'],
  maintenance: [
    'المقدم / محمد حسين محمد',
    'عميد / إيهاب عبدالسلام سليمان',
    'لواء أح / جمال أحمد أبواسماعيل  -  المدير العام التنفيذى  -  شركة ايجى كاش للحلول النقدية',
  ],
  wash: [
    'النقيب / صلاح صبري علي',
    'عميد / ايهاب عبد السلام سليمان',
    'لواء أ ح / جمال أحمد أبواسماعيل  -  المدير العام',
  ],
  replenish: [
    'العميد : إيهاب عبد السلام سليمان',
    'الاستاذ : مصطفى حسب الله',
    'لواء ا . ح  : جمال أبو إسماعيل',
  ],
  settle: [
    'العميد : إيهاب عبد السلام سليمان',
    'الاستاذ : مصطفى حسب الله',
    'لواء ا . ح  : جمال أبو إسماعيل',
  ],
  charge: [
    'العميد : إيهاب عبد السلام سليمان',
    'الأستاذ : مصطفى حسب الله',
    'لواء ا . ح  : جمال أبو إسماعيل',
  ],
};

/** The licence memos' three signatures as a new memo starts with them today. */
export const SHIPPED_LICENSE_EXPENSE_SIGNATURES: Readonly<FleetLicenseExpenseSignatures> = {
  agent: 'طلعت جابر بحيري',
  director: 'عميد / إيهاب عبد السلام',
  generalManager:
    'لواء أ ح / جمال أحمد أبو إسماعيل\nالمدير العام التنفيذي\nشركة النيل لنقل الأموال (إيجي كاش)',
};

/** The printed reports' three names as they print today; their titles never left the code. */
export const SHIPPED_REPORT_NAMES: Readonly<Record<string, string>> = {
  [FleetSettingKeys.ReportPreparedByName]: 'م / محمد حسين محمد',
  [FleetSettingKeys.ReportApprovedByName]: 'عميد / إيهاب عبد السلام سليمان',
  [FleetSettingKeys.ReportEndorsedByName]:
    'لواء أ ح / جمال أحمد أبواسماعيل - المدير العام التنفيذى - شركة ايجى كاش للحلول النقدية',
};

// ── What to write — pure, for the spec ───────────────────────────────────────────────────────

/** One paper as it prints today: the code's offices, flags and note, with today's names. */
export const shippedPaper = (paper: FleetCustodyPaper): FleetCustodyPaperSignatures => {
  const base = structuredClone(DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES[paper]);
  const names = SHIPPED_CUSTODY_PAPER_NAMES[paper];
  return { ...base, blocks: base.blocks.map((block, i) => ({ ...block, name: names[i] ?? '' })) };
};

/**
 * The papers a stored set-up leaves to the code — missing, or no longer passing the contract's rule
 * for that paper. The same test `mergePaperSettings` reads with, so a paper is filled here exactly
 * when it printed the code's names before this release.
 */
export const papersLeftToCode = (stored: unknown): FleetCustodyPaper[] => {
  const map =
    stored !== null && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  return FLEET_CUSTODY_PAPERS.filter(
    (paper) => !FleetCustodyPaperSetSchema.shape[paper].safeParse(map[paper]).success,
  );
};

export interface FleetSignatoriesToDbCounts {
  /** Custody papers written with today's names (0–7)… */
  custodyPapersWritten: number;
  /** …and those a saved set-up already held, left as they were. */
  custodyPapersKept: number;
  /** The licence set-up: written (1) when there was none, kept (1) when somebody had saved it. */
  licenseSetupWritten: number;
  licenseSetupKept: number;
  /** The reports' three names: written where none was stored, kept where one was. */
  reportNamesWritten: number;
  reportNamesKept: number;
}

/** Who wrote it: the seeding admin, from no request, as on every audited go-live step. */
interface Author {
  userId: string;
  actor: { userId: string; ip: null; userAgent: null };
}

/** The line every audit entry of this step carries, naming the run that wrote it. */
const sourceLine = { field: 'source', old: null, new: FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK };

const copyCustodyPapers = async (by: Author): Promise<{ written: number; kept: number }> => {
  const total = FLEET_CUSTODY_PAPERS.length;
  const before = await fleetCustodyPaperSettingsRepository.findByKey(SETUP_KEY);
  if (before === null) {
    const papers = Object.fromEntries(
      FLEET_CUSTODY_PAPERS.map((paper) => [paper, shippedPaper(paper)]),
    );
    // A first save racing this one loses nothing: the unique key refuses the second row, the run
    // is left unfinished, and the next boot finds the saved set-up and keeps it.
    const saved = await fleetCustodyPaperSettingsRepository.create(
      { key: SETUP_KEY, papers },
      { by: by.userId },
    );
    await auditService.record({
      entityRef: {
        moduleId: 'fleet',
        entityType: 'custodyPaperSettings',
        entityId: String(saved._id),
      },
      action: 'create',
      changes: [...diffChanges({}, papers), sourceLine],
      actor: by.actor,
    });
    return { written: total, kept: 0 };
  }
  const fill = papersLeftToCode(before.papers);
  if (fill.length === 0) return { written: 0, kept: total };
  const stored = before.papers as Record<string, unknown>;
  const filled = Object.fromEntries(fill.map((paper) => [paper, shippedPaper(paper)]));
  // Against the version just read: a save in between is a stale write, never an overwrite.
  await fleetCustodyPaperSettingsRepository.updateById(
    String(before._id),
    { papers: { ...stored, ...filled } },
    { by: by.userId, version: before.__v },
  );
  await auditService.record({
    entityRef: {
      moduleId: 'fleet',
      entityType: 'custodyPaperSettings',
      entityId: String(before._id),
    },
    action: 'update',
    changes: [
      ...diffChanges(Object.fromEntries(fill.map((p) => [p, stored[p] ?? null])), filled),
      sourceLine,
    ],
    actor: by.actor,
  });
  return { written: fill.length, kept: total - fill.length };
};

const copyLicenseSignatures = async (by: Author): Promise<{ written: number; kept: number }> => {
  const before = await fleetLicenseExpenseSettingsRepository.findOne({ key: SETUP_KEY });
  if (before !== null) return { written: 0, kept: 1 };
  const signatures = { ...SHIPPED_LICENSE_EXPENSE_SIGNATURES };
  // No template yet — every group empty, as a first save from the screen stores them.
  const templates = { renewal: { visa: [], cash: [] }, extension: { visa: [], cash: [] } };
  const saved = await fleetLicenseExpenseSettingsRepository.create(
    { key: SETUP_KEY, signatures, templates },
    { by: by.userId },
  );
  await auditService.record({
    entityRef: {
      moduleId: 'fleet',
      entityType: 'licenseExpenseSettings',
      entityId: String(saved._id),
    },
    action: 'create',
    changes: [...diffChanges({}, { signatures, templates }), sourceLine],
    actor: by.actor,
  });
  return { written: 1, kept: 0 };
};

const copyReportNames = async (by: Author): Promise<{ written: number; kept: number }> => {
  // The organization's own values, as the reader resolves them: no user, no branch.
  const resolved = await settingsService.resolveAll(
    { userId: null, branchId: null },
    { settingViewer: true },
  );
  const ctx: AuthContext = {
    userId: by.userId,
    sessionId: FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK,
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'ar',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 0,
    isPrivileged: true,
  };
  let written = 0;
  let kept = 0;
  for (const [key, value] of Object.entries(SHIPPED_REPORT_NAMES)) {
    const current = resolved.find((setting) => setting.key === key);
    if (current === undefined) throw new Error(`fleet setting not declared: ${key}`);
    if (current.resolvedFrom !== 'default') {
      kept += 1;
      continue;
    }
    // The settings' own write: validated, audited, and the cached default dropped at once.
    await settingsService.set(ctx, { key, scope: 'organization', value });
    written += 1;
  }
  return { written, kept };
};

/**
 * Write what is missing, store by store. Exported so a test can drive it against a real database;
 * the boot uses `startFleetSignatoriesToDbGoLive` below.
 */
export const copySignatoriesToDb = async (userId: string): Promise<FleetSignatoriesToDbCounts> => {
  const by: Author = { userId, actor: { userId, ip: null, userAgent: null } };
  const custody = await copyCustodyPapers(by);
  const licence = await copyLicenseSignatures(by);
  const report = await copyReportNames(by);
  return {
    custodyPapersWritten: custody.written,
    custodyPapersKept: custody.kept,
    licenseSetupWritten: licence.written,
    licenseSetupKept: licence.kept,
    reportNamesWritten: report.written,
    reportNamesKept: report.kept,
  };
};

const NOTHING: FleetSignatoriesToDbCounts = {
  custodyPapersWritten: 0,
  custodyPapersKept: 0,
  licenseSetupWritten: 0,
  licenseSetupKept: 0,
  reportNamesWritten: 0,
  reportNamesKept: 0,
};

/** Run the step, once. Exported so a test can await it; the boot uses the starter below. */
export const runFleetSignatoriesToDbGoLive = async (): Promise<void> => {
  // Before the claim, so an unseeded deployment can try again once seeded.
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    logger.error(
      { email: env.SEED_ADMIN_EMAIL },
      'fleet go-live: no seeded admin to author the signatories — nothing was written and the run is NOT claimed',
    );
    await recordGoLiveRefusal(FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK, {
      reason: 'no-admin',
      email: env.SEED_ADMIN_EMAIL,
    });
    return;
  }
  if (
    !(await claimGoLiveRun(
      FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK,
      FLEET_SIGNATORIES_TO_DB_GO_LIVE_LEASE_MS,
    ))
  ) {
    return;
  }

  const live = await FleetGoLiveRunModel.exists({ key: VEHICLE_GO_LIVE_MARK, status: 'done' });
  if (live === null) {
    await finishGoLiveRun(FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK, { ...NOTHING, notLive: true });
    logger.info(
      'fleet go-live: this database never went live — no signatory written, and the step is closed for good',
    );
    return;
  }

  let counts: FleetSignatoriesToDbCounts;
  try {
    counts = await copySignatoriesToDb(String(admin._id));
  } catch (error) {
    // NOT finished — the lease expires and the next boot takes it over, keeping whatever landed.
    await recordGoLiveFailure(FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK, {
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  await finishGoLiveRun(FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK, { ...counts });
  logger.info(
    counts,
    'fleet go-live: the papers print their signatories from the database — done, and never again',
  );
};

/**
 * What the API calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — all for the reasons `startVehicleGoLive` gives.
 */
export const startFleetSignatoriesToDbGoLive = (): void => {
  if (isTest) return;
  void runFleetSignatoriesToDbGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'fleet go-live: copying the signatories into the database failed — no boot was harmed',
    );
  });
};
