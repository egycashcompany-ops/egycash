// The open boards' work day, end to end — the owner, 2026-12-09, on /atm/replenishments and
// /atm/maintenance:
//
//   «مش عايز "أيام سابقة لم تُغلق" الماكينات اللى يعدى عليها اليوم ومتتقفلش .. متظهرش خلاص»
//
// and his three answers: «إخفاء فقط» (hidden, never closed or deleted — the daily report still
// counts it open on its day); the day ends at 06:00 Cairo, the end of the night shift, not at
// midnight; and «تظهر النهارده» (work done today onto a past day shows today, or is refused).
//
// Proven over real HTTP, real RBAC and a real mongod, on a clock set by hand (Cairo is UTC+2 in
// January, so 06:00 Cairo is 04:00Z):
//
//   · the board read, the paged open list and the dropdowns show a row opened at 20:00 until
//     06:00 the next morning, and not after — on both boards, for a branch reader and the company;
//     the hidden row is still open in the log and the daily report still counts it on its day;
//     the board's cap and count count only what is shown;
//   · the board read is a range from the floor: a backlog of hidden rows is never fetched — the
//     board-order indexes an older database carries walked all of it, and the boot drops them;
//   · a mail accepted on the work day it was received opens at its received time, one accepted on
//     a later work day opens at the accept — the ticket keeps its received time either way;
//   · an open on a passed work day (a force date, a maintenance datetime, every line of a batch),
//     an edit moving an open row's time onto one, and a reopen of a row of one are each refused
//     with their one message, and the allowed case beside each still goes through.
//
// The branch move's twin check ignoring a hidden row is in atm-branch-move.spec.ts. Every bank,
// area and code below is synthetic.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types, type Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  ATM_OPEN_BOARD_MAX_ROWS,
  ATM_PAST_WORK_DAY_MESSAGES,
  SettingKeys,
  cairoWallClockInstant,
  platformPermissions,
  type AtmDailyReportDto,
  type AtmMaintenanceDto,
  type AtmOpenBoardDto,
  type AtmOperationFacetsDto,
  type AtmReplenishmentDto,
  type OpenAtmMaintenancesResultDto,
  type OpenAtmReplenishmentsResultDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { migrateAtmIndexes } from '../../src/modules/atm/atm-indexes';
import { AtmReplenishmentModel } from '../../src/modules/atm/replenishments/replenishment.model';
import { AtmMaintenanceModel } from '../../src/modules/atm/maintenances/maintenance.model';
import { AtmMailTicketModel } from '../../src/modules/atm/mail-tickets/mail-ticket.model';
import { atmReplenishmentRepository } from '../../src/modules/atm/replenishments/replenishment.repository';
import { atmMaintenanceRepository } from '../../src/modules/atm/maintenances/maintenance.repository';
import { atmMailIngestionService } from '../../src/modules/atm/mail-tickets/mail-ingestion.service';
import {
  BRANCH_OPEN_BOARD_INDEX_NAME,
  OPEN_BOARD_INDEX_NAME,
  OPEN_BOARD_ORDER,
} from '../../src/modules/atm/shared/open-board-index';

const PASSWORD = 'Str0ng#Pass!';
const ADMIN = 'atm-workday-admin@ecms.local';
const ALEX = 'atm-workday-alex@ecms.local';
let replSet: MongoMemoryReplSet | null = null;
let mongoBase: { kind: 'replset' } | { kind: 'external'; url: string };
let app: Express;
let adminToken: string;
let alexToken: string; // the operating bundle at BRANCH scope, placed in Alex
let alexBranchId: string;
let adminUserId: string;

const uriFor = (dbName: string): string => {
  if (mongoBase.kind === 'replset') return (replSet as MongoMemoryReplSet).getUri(dbName);
  const url = new URL(mongoBase.url);
  url.pathname = `/${dbName}`;
  return url.toString();
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorMessage = (res: request.Response): string =>
  (res.body as { error?: { message?: string } }).error?.message ?? '';

const post = (token: string, path: string, body: object): request.Test =>
  request(app).post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
const patch = (token: string, path: string, body: object): request.Test =>
  request(app).patch(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
const get = (token: string, path: string): request.Test =>
  request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);

/** A Cairo wall-clock instant: `ymd` at `hour`:`minute` (January — UTC+2). */
const cairo = (ymd: string, hour: number, minute = 0): Date =>
  new Date(cairoWallClockInstant(ymd, hour).getTime() + minute * 60_000);

/**
 * Set the clock, and sign in again under it: a token issued an hour earlier on a clock that has
 * since jumped forward would have expired. Only `Date` is faked — timers, I/O and the driver's
 * own monotonic clock run as they do.
 */
const clockAt = async (instant: Date): Promise<void> => {
  vi.setSystemTime(instant);
  alexToken = await login(ALEX);
  adminToken = await login(ADMIN);
};

const KINDS = [
  { kind: 'replenishments', path: '/atm/replenishments' },
  { kind: 'maintenance', path: '/atm/maintenances' },
] as const;

type Row = { id: string; machineCode: string; bankName: string; area: string; closedAt: unknown };

const board = async (token: string, path: string): Promise<AtmOpenBoardDto<Row>> => {
  const res = await get(token, `${path}/board`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmOpenBoardDto<Row>>(res);
};
const page = async (token: string, path: string): Promise<{ rows: Row[]; totalItems: number }> => {
  const res = await get(token, `${path}?pageSize=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const body = res.body as { data: Row[]; meta: { totalItems: number } };
  return { rows: body.data, totalItems: body.meta.totalItems };
};
const facets = async (token: string, path: string): Promise<AtmOperationFacetsDto> => {
  const res = await get(token, `${path}/facets`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmOperationFacetsDto>(res);
};
const codesOn = (rows: readonly Row[]): string[] => rows.map((row) => row.machineCode).sort();

const openReps = (codes: string[], forceDate: string | null = null): request.Test =>
  post(alexToken, '/atm/replenishments/open', {
    rows: codes.map((machineCode) => ({ machineCode, scheduleTime: null })),
    forceDate,
  });
const openMaints = (codes: string[], openedAt: Date | null = null): request.Test =>
  post(alexToken, '/atm/maintenances/open', {
    rows: codes.map((machineCode) => ({ machineCode, serviceType: null, referenceNumber: null })),
    openedAt: openedAt === null ? null : openedAt.toISOString(),
  });
const openedReps = (res: request.Response): AtmReplenishmentDto[] => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OpenAtmReplenishmentsResultDto>(res).opened;
};
const openedMaints = (res: request.Response): AtmMaintenanceDto[] => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OpenAtmMaintenancesResultDto>(res).opened;
};

/** The log of a board, typed as one: both share the lifecycle fields every check here reads. */
const logOf = (kind: 'replenishments' | 'maintenance'): typeof AtmReplenishmentModel =>
  (kind === 'replenishments'
    ? AtmReplenishmentModel
    : AtmMaintenanceModel) as unknown as typeof AtmReplenishmentModel;

/** Every row of one code and kind in the log, any state — what a refusal must leave unchanged. */
const rowsOf = (kind: 'replenishments' | 'maintenance', machineCode: string): Promise<number> =>
  logOf(kind).countDocuments({ machineCode }).exec();

beforeAll(async () => {
  const external = process.env.MONGO_TEST_URI;
  if (external !== undefined && external !== '') {
    mongoBase = { kind: 'external', url: external };
  } else {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    mongoBase = { kind: 'replset' };
  }
  await bootPlatform({
    mongoUri: uriFor(`ecms-atm-board-work-day-${String(Date.now())}`),
    modules: moduleManifests,
  });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...atmPermissions].map((p) => p.key),
  );
  adminUserId = await mkUser(ADMIN);
  await rbacService.ensureAssignment(adminUserId, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
    userId: adminUserId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login(ADMIN);

  const mkBranch = async (code: string, ar: string, en: string): Promise<string> => {
    const res = await post(adminToken, '/platform/branches', { code, name: { ar, en } });
    expect(res.status).toBe(201);
    return data<{ id: string }>(res).id;
  };
  alexBranchId = await mkBranch('95', 'الإسكندرية', 'Alexandria');

  const operatorRole = await rbacService.createRole(
    {
      name: { en: 'ATM operator', ar: 'مشغل صراف آلي' },
      permissionKeys: [
        'atmReplenishment.view',
        'atmReplenishment.create',
        'atmReplenishment.edit',
        'atmReplenishment.delete',
        'atmReplenishment.complete',
        'atmMaintenance.view',
        'atmMaintenance.create',
        'atmMaintenance.edit',
        'atmMaintenance.complete',
        'atmMailTicket.view',
        'atmMailTicket.decide',
        'atmMachine.view',
        'atmMachine.manage',
      ],
    },
    adminUserId,
  );
  const alexId = await mkUser(ALEX, alexBranchId);
  await rbacService.ensureAssignment(alexId, String(operatorRole._id), 'branch');
  alexToken = await login(ALEX);

  // The machines are Alex's: added by Alex's operator, so they are filed under Alex.
  const addFor = async (bankName: string, area: string, codes: string[]): Promise<void> => {
    const res = await request(app)
      .post('/api/v1/atm/machines/bulk')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({
        bankName,
        area,
        machines: codes.map((machineCode) => ({ machineCode, name: `SYN ${machineCode}` })),
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  await addFor('SYN EVENING BANK', 'SYN Evening Area', ['W101']);
  await addFor('SYN MORNING BANK', 'SYN Morning Area', ['W102']);
  // Digits only: the mail reader recognizes a machine number, not a name.
  await addFor('SYN MAIL BANK', 'SYN Mail Area', ['8201', '8202']);
  await addFor('SYN RULE BANK', 'SYN Rule Area', [
    'W301',
    'W302',
    'W303',
    'W304',
    'W305',
    'W306',
    'W307',
    'W308',
    'W309',
    'W310',
  ]);

  // From here on the clock is set by hand.
  vi.useFakeTimers({ toFake: ['Date'] });
}, 240_000);

afterAll(async () => {
  vi.useRealTimers();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

// ── The floor ──────────────────────────────────────────────────────────────────────────────────

describe('the boards show the current work day — 06:00 Cairo to 06:00 — and hide what it left open', () => {
  // A row opened at 20:00 on the 13th and never closed, and one opened at 07:00 on the 14th.
  const EVENING = cairo('2027-01-13', 20);
  const NIGHT = cairo('2027-01-14', 2);
  const JUST_BEFORE = new Date(cairo('2027-01-14', 6).getTime() - 1);
  const SIX = cairo('2027-01-14', 6);
  const MORNING = cairo('2027-01-14', 7);
  const NOON = cairo('2027-01-14', 12);
  const ids = { replenishments: [] as string[], maintenance: [] as string[] };

  beforeAll(async () => {
    await clockAt(EVENING);
    ids.replenishments.push(...openedReps(await openReps(['W101'])).map((row) => row.id));
    ids.maintenance.push(...openedMaints(await openMaints(['W101'])).map((row) => row.id));
  });

  it.each(KINDS)(
    '$kind: at 02:00 the evening’s row is on the board, the paged list and the dropdowns — the night shift still runs',
    async ({ path }) => {
      await clockAt(NIGHT);
      for (const token of [alexToken, adminToken]) {
        expect(codesOn((await board(token, path)).items)).toEqual(['W101']);
        expect(codesOn((await page(token, path)).rows)).toEqual(['W101']);
        const offered = await facets(token, path);
        expect(offered.banks).toEqual(['SYN EVENING BANK']);
        expect(offered.areas).toEqual(['SYN Evening Area']);
      }
      // One millisecond before 06:00 it is still the 13th's work day.
      await clockAt(JUST_BEFORE);
      expect(codesOn((await board(alexToken, path)).items)).toEqual(['W101']);
    },
  );

  it.each(KINDS)(
    '$kind: at 06:00 it is gone from the board, the list and the dropdowns — and still open in the log',
    async ({ kind, path }) => {
      await clockAt(SIX);
      for (const token of [alexToken, adminToken]) {
        const shown = await board(token, path);
        expect(shown).toEqual({ items: [], truncated: false, totalItems: 0 });
        expect(await page(token, path)).toEqual({ rows: [], totalItems: 0 });
        expect(await facets(token, path)).toEqual({ banks: [], areas: [] });
      }
      // «إخفاء فقط»: hidden, not closed and not deleted.
      const stored = await logOf(kind)
        .find({ _id: { $in: ids[kind].map((id) => new Types.ObjectId(id)) } })
        .lean()
        .exec();
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ closedAt: null, isDeleted: false });
    },
  );

  it.each(KINDS)(
    '$kind: a row opened in the new work day is on the board beside nothing of yesterday’s',
    async ({ kind, path }) => {
      await clockAt(MORNING);
      if (kind === 'replenishments') openedReps(await openReps(['W102']));
      else openedMaints(await openMaints(['W102']));
      expect(codesOn((await board(alexToken, path)).items)).toEqual(['W102']);
      expect(codesOn((await page(alexToken, path)).rows)).toEqual(['W102']);
      expect((await page(alexToken, path)).totalItems).toBe(1);
      expect((await facets(adminToken, path)).banks).toEqual(['SYN MORNING BANK']);
    },
  );

  it('the daily report still counts the hidden row as open, on its own day', async () => {
    await clockAt(NOON);
    const res = await get(alexToken, '/atm/reports/daily?date=2027-01-13');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const report = data<AtmDailyReportDto>(res);
    expect(report.replenishments).toEqual([{ bankName: 'SYN EVENING BANK', total: 1, open: 1 }]);
    expect(report.maintenances).toEqual([{ bankName: 'SYN EVENING BANK', total: 1, open: 1 }]);
    const today = data<AtmDailyReportDto>(await get(alexToken, '/atm/reports/daily'));
    expect(today.from).toBe('2027-01-14');
    expect(today.replenishments).toEqual([{ bankName: 'SYN MORNING BANK', total: 1, open: 1 }]);
  });

  it('the board’s cap and its count count only what is shown', async () => {
    await clockAt(NOON);
    const organization: ScopeSelector = {
      scope: 'organization',
      userId: adminUserId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    // Two more hidden rows (the 12th; 05:59 today) and two more shown (08:00 today; the 16th,
    // scheduled ahead), written straight in: three shown, three hidden.
    const base = {
      branchId: new Types.ObjectId(alexBranchId),
      machineId: new Types.ObjectId(),
      bankName: 'SYN CAP BANK',
      machineName: 'SYN cap',
      zone: '',
      area: 'SYN Cap Area',
      closedAt: null,
    };
    const extra = await AtmReplenishmentModel.insertMany([
      { ...base, machineCode: 'CAP1', openedAt: cairo('2027-01-12', 9) },
      { ...base, machineCode: 'CAP2', openedAt: cairo('2027-01-14', 5, 59) },
      { ...base, machineCode: 'CAP3', openedAt: cairo('2027-01-14', 8) },
      { ...base, machineCode: 'CAP4', openedAt: cairo('2027-01-16', 6) },
    ]);
    try {
      const cut = await atmReplenishmentRepository.listOpenBoard({ scope: organization }, 2);
      expect(cut.truncated).toBe(true);
      expect(cut.items).toHaveLength(2);
      // W102, CAP3 and CAP4 (scheduled ahead) — never W101, CAP1 or CAP2.
      expect(cut.totalItems).toBe(3);
      const whole = await atmReplenishmentRepository.listOpenBoard({ scope: organization }, 3);
      expect(whole).toMatchObject({ truncated: false, totalItems: 3 });
      expect(codesOn(whole.items as unknown as Row[])).toEqual(['CAP3', 'CAP4', 'W102']);
      expect((await page(adminToken, '/atm/replenishments')).totalItems).toBe(3);
    } finally {
      await AtmReplenishmentModel.deleteMany({ _id: { $in: extra.map((doc) => doc._id) } }).exec();
    }
  });
});

// ── The mail accept ────────────────────────────────────────────────────────────────────────────

describe('a mail accepted on its own work day opens at its received time; on a later one, at the accept', () => {
  let seq = 0;
  const ingest = async (code: string, receivedAt: Date): Promise<string> => {
    seq += 1;
    const result = await atmMailIngestionService.ingest({
      providerMessageId: `work-day-${String(seq)}`,
      receivedAt,
      senderEmail: 'bank@example.test',
      subject: '',
      bodyText: `machine number: 1234_${code} ticket subject: X "Cash out" ticket number: 55`,
    });
    expect(result.outcome, JSON.stringify(result)).toBe('created');
    return result.ticketId as string;
  };
  const accept = async (ticketId: string): Promise<AtmMaintenanceDto> => {
    const res = await post(alexToken, '/atm/mail-tickets/accept', { ids: [ticketId] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = await AtmMaintenanceModel.findOne({ mailTicketId: new Types.ObjectId(ticketId) })
      .lean()
      .exec();
    expect(row).not.toBeNull();
    return { id: String(row?._id), openedAt: row?.openedAt.toISOString() } as AtmMaintenanceDto;
  };

  it('received 20:00, accepted 02:00 — the same work day: the maintenance opens at 20:00', async () => {
    const received = cairo('2027-01-20', 20);
    await clockAt(received);
    const ticketId = await ingest('8201', received);
    await clockAt(cairo('2027-01-21', 2));
    const opened = await accept(ticketId);
    expect(opened.openedAt).toBe(received.toISOString());
    expect((await AtmMailTicketModel.findById(ticketId).lean().exec())?.receivedAt).toEqual(
      received,
    );
    // …and it is on the board until 06:00.
    expect(codesOn((await board(alexToken, '/atm/maintenances')).items)).toContain('8201');
  });

  it('received 20:00, accepted 06:30 the next morning — a later work day: it opens at the accept, and shows today', async () => {
    const received = cairo('2027-01-21', 20);
    await clockAt(received);
    const ticketId = await ingest('8202', received);
    const acceptedAt = cairo('2027-01-22', 6, 30);
    await clockAt(acceptedAt);
    const opened = await accept(ticketId);
    expect(opened.openedAt).toBe(acceptedAt.toISOString());
    // The ticket keeps the time the mail came in.
    expect((await AtmMailTicketModel.findById(ticketId).lean().exec())?.receivedAt).toEqual(
      received,
    );
    const shown = codesOn((await board(alexToken, '/atm/maintenances')).items);
    expect(shown).toContain('8202');
    // 8201's maintenance (opened 20:00 on the 20th) is long hidden.
    expect(shown).not.toContain('8201');
  });
});

// ── «تظهر النهارده»: the refusals, and the allowed case beside each ────────────────────────────

describe('nothing is opened, moved or reopened onto a work day that has passed', () => {
  const NOON = cairo('2027-01-28', 12);

  it('replenishment open: a force date before the current work day is refused whole — today and ahead open', async () => {
    await clockAt(NOON);
    const before = await rowsOf('replenishments', 'W301');
    const refused = await openReps(['W301', 'W302'], '2027-01-27');
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(errorMessage(refused)).toBe(ATM_PAST_WORK_DAY_MESSAGES.open);
    expect(await rowsOf('replenishments', 'W301')).toBe(before);
    expect(await rowsOf('replenishments', 'W302')).toBe(0);

    const today = openedReps(await openReps(['W301'], '2027-01-28'));
    expect(today[0]?.openedAt).toBe(NOON.toISOString());
    const ahead = openedReps(await openReps(['W301'], '2027-01-29'));
    expect(ahead[0]?.openedAt).toBe(cairo('2027-01-29', 6).toISOString());
  });

  it('replenishment open before 06:00: yesterday’s date is the current work day and opens now; today’s opens at 06:00; the day before is refused', async () => {
    const threeAm = cairo('2027-01-29', 3);
    await clockAt(threeAm);
    // The force date's «today» is the work day: yesterday's date opens NOW — on «اليوم» until 06:00.
    const yesterday = openedReps(await openReps(['W302'], '2027-01-28'));
    expect(yesterday[0]?.openedAt).toBe(threeAm.toISOString());
    // Today's calendar date is the next work day: it opens at 06:00 this morning, not at 03:00 —
    // a row opened now would be hidden, still open, before the day shift it was queued for.
    const today = openedReps(await openReps(['W302'], '2027-01-29'));
    expect(today[0]?.openedAt).toBe(cairo('2027-01-29', 6).toISOString());
    const refused = await openReps(['W302'], '2027-01-27');
    expect(refused.status).toBe(422);
    expect(errorMessage(refused)).toBe(ATM_PAST_WORK_DAY_MESSAGES.open);
    // At 06:00 the one opened now leaves the board; the one opened at 06:00 stays on it.
    await clockAt(cairo('2027-01-29', 6));
    const shown = (await board(alexToken, '/atm/replenishments')).items.map((row) => row.id);
    expect(shown).not.toContain(yesterday[0]?.id);
    expect(shown).toContain(today[0]?.id);
  });

  it('maintenance open: a datetime before 06:00 today is refused for every line of the batch — 06:00, now and ahead open', async () => {
    await clockAt(cairo('2027-01-29', 12));
    const refused = await openMaints(['W303', 'W304', 'W303'], cairo('2027-01-29', 5, 59));
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(errorMessage(refused)).toBe(ATM_PAST_WORK_DAY_MESSAGES.open);
    expect(await rowsOf('maintenance', 'W303')).toBe(0);
    expect(await rowsOf('maintenance', 'W304')).toBe(0);

    expect(openedMaints(await openMaints(['W303'], cairo('2027-01-29', 6)))).toHaveLength(1);
    expect(openedMaints(await openMaints(['W303', 'W304']))).toHaveLength(2);
    expect(openedMaints(await openMaints(['W304'], cairo('2027-01-31', 9)))).toHaveLength(1);
  });

  it.each(KINDS)(
    '$kind edit: moving an open row onto a past work day is refused; within today, ahead, or another field, it applies',
    async ({ kind, path }) => {
      await clockAt(cairo('2027-01-30', 12));
      const code = kind === 'replenishments' ? 'W305' : 'W306';
      const [row] =
        kind === 'replenishments'
          ? openedReps(await openReps([code]))
          : openedMaints(await openMaints([code]));
      const id = row?.id as string;
      const version = async (): Promise<number> =>
        (await logOf(kind).findById(id).lean().exec())?.__v ?? -1;

      const moved = await patch(alexToken, `${path}/${id}`, {
        openedAt: cairo('2027-01-29', 20).toISOString(),
        version: await version(),
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(422);
      expect(errorMessage(moved)).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);

      for (const openedAt of [cairo('2027-01-30', 6), cairo('2027-02-02', 9)]) {
        const ok = await patch(alexToken, `${path}/${id}`, {
          openedAt: openedAt.toISOString(),
          version: await version(),
        });
        expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      }
      const leader = await patch(alexToken, `${path}/${id}`, {
        leaderName: 'SYN Leader',
        cascadeLeader: false,
        version: await version(),
      });
      expect(leader.status, JSON.stringify(leader.body)).toBe(200);
    },
  );

  it.each(KINDS)(
    '$kind edit of a row hidden since 06:00: its other fields still save — the open time sent back unchanged',
    async ({ kind, path }) => {
      // Opened by the system, so its open time carries seconds: 20:00:17.250.
      await clockAt(new Date(cairo('2027-01-30', 20).getTime() + 17_250));
      const code = kind === 'replenishments' ? 'W307' : 'W308';
      const [row] =
        kind === 'replenishments'
          ? openedReps(await openReps([code]))
          : openedMaints(await openMaints([code]));
      await clockAt(cairo('2027-01-31', 9));
      const version = async (): Promise<number> =>
        (await logOf(kind).findById(row?.id).lean().exec())?.__v ?? -1;
      const res = await patch(alexToken, `${path}/${String(row?.id)}`, {
        openedAt: row?.openedAt,
        leaderName: 'SYN Night Leader',
        cascadeLeader: false,
        version: await version(),
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);

      // The edit dialog's box holds the minute, not the seconds: the time it sends back from a
      // dialog nobody touched the time in is no move either.
      const boxed = await patch(alexToken, `${path}/${String(row?.id)}`, {
        openedAt: cairo('2027-01-30', 20).toISOString(),
        leaderName: 'SYN Second Leader',
        cascadeLeader: false,
        version: await version(),
      });
      expect(boxed.status, JSON.stringify(boxed.body)).toBe(200);

      // Another minute of that past work day is a move, and refused.
      const moved = await patch(alexToken, `${path}/${String(row?.id)}`, {
        openedAt: cairo('2027-01-30', 21).toISOString(),
        version: await version(),
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(422);
      expect(errorMessage(moved)).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
    },
  );

  it('replenishment bulk edit: an open time on a past work day is refused and nothing moves; today’s applies', async () => {
    await clockAt(cairo('2027-01-31', 12));
    const rows = openedReps(await openReps(['W309', 'W309']));
    const ids = rows.map((row) => row.id);
    const refused = await patch(alexToken, '/atm/replenishments/bulk', {
      ids,
      openedAt: cairo('2027-01-31', 5).toISOString(),
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(errorMessage(refused)).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
    const stored = await AtmReplenishmentModel.find({ _id: { $in: ids } })
      .lean()
      .exec();
    expect(stored.map((row) => row.openedAt.toISOString())).toEqual(
      rows.map((row) => row.openedAt),
    );

    const ok = await patch(alexToken, '/atm/replenishments/bulk', {
      ids,
      openedAt: cairo('2027-01-31', 7).toISOString(),
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it.each(KINDS)(
    '$kind reopen: a row of a past work day is refused «لا يمكن إرجاع عملية من يوم سابق.» — today’s reopens',
    async ({ kind, path }) => {
      await clockAt(cairo('2027-02-01', 20));
      const code = 'W310';
      const model = logOf(kind);
      const [old] =
        kind === 'replenishments'
          ? openedReps(await openReps([code]))
          : openedMaints(await openMaints([code]));
      await clockAt(cairo('2027-02-02', 7));
      const [fresh] =
        kind === 'replenishments'
          ? openedReps(await openReps([code]))
          : openedMaints(await openMaints([code]));
      // Both closed (the close itself is proven in atm.spec.ts).
      await model
        .updateMany(
          { _id: { $in: [old?.id, fresh?.id].map((id) => new Types.ObjectId(id)) } },
          { $set: { closedAt: cairo('2027-02-02', 8) }, $inc: { __v: 1 } },
        )
        .exec();
      const versionOf = async (id: string | undefined): Promise<number> =>
        (await model.findById(id).lean().exec())?.__v ?? -1;

      await clockAt(cairo('2027-02-02', 9));
      const refused = await post(alexToken, `${path}/${String(old?.id)}/reopen`, {
        version: await versionOf(old?.id),
      });
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
      expect(errorMessage(refused)).toBe('لا يمكن إرجاع عملية من يوم سابق.');
      expect(ATM_PAST_WORK_DAY_MESSAGES.reopen).toBe('لا يمكن إرجاع عملية من يوم سابق.');
      expect((await model.findById(old?.id).lean().exec())?.closedAt).not.toBeNull();

      const reopened = await post(alexToken, `${path}/${String(fresh?.id)}/reopen`, {
        version: await versionOf(fresh?.id),
      });
      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      expect(codesOn((await board(alexToken, path)).items)).toContain(code);
    },
  );
});

// ── The index ──────────────────────────────────────────────────────────────────────────────────

describe('the board read is a range from the floor — a backlog of hidden rows is never fetched', () => {
  // A day well after every other suite's: their rows are all below this floor.
  const NOW = cairo('2027-03-10', 12);
  const FLOOR = cairo('2027-03-10', 6);
  // A busy day — the boards run to a few hundred rows a branch — over two months of hidden rows.
  const HIDDEN_PER_BRANCH = 3000;
  const SHOWN_PER_BRANCH = 900;
  const CLOSED_PER_BRANCH = 300;
  const branches = [new Types.ObjectId(), new Types.ObjectId()];
  const areas = Array.from({ length: 30 }, (_, i) => `SYN Index Area ${String(i)}`);

  interface Stats {
    index: string[];
    returned: number;
    keys: number;
    docs: number;
  }

  const seed = async (model: Model<never>): Promise<void> => {
    const docs: Record<string, unknown>[] = [];
    let n = 0;
    const row = (branchId: Types.ObjectId, openedAt: Date, closedAt: Date | null): void => {
      n += 1;
      docs.push({
        branchId,
        machineId: new Types.ObjectId(),
        machineCode: `IX${String(n)}`,
        bankName: `SYN Index Bank ${String(n % 3)}`,
        machineName: `SYN IX${String(n)}`,
        zone: '',
        area: areas[n % areas.length],
        openedAt,
        closedAt,
        isDeleted: false,
      });
    };
    for (const branchId of branches) {
      // The backlog: open rows of the sixty days before, hidden.
      for (let i = 0; i < HIDDEN_PER_BRANCH; i += 1) {
        row(branchId, new Date(FLOOR.getTime() - (i + 1) * 29 * 60_000 - n), null);
      }
      // The day's board: open since 06:00, some scheduled ahead.
      for (let i = 0; i < SHOWN_PER_BRANCH; i += 1) {
        row(branchId, new Date(FLOOR.getTime() + (i + 1) * 2 * 60_000 + n), null);
      }
      // The day's closed rows: never on the board.
      for (let i = 0; i < CLOSED_PER_BRANCH; i += 1) {
        row(branchId, new Date(FLOOR.getTime() + (i + 1) * 60_000 + n), NOW);
      }
    }
    await model.insertMany(docs);
  };

  /** The board read's own filter — captured on its way to the model — explained as it runs. */
  const boardStats = async (
    model: typeof AtmReplenishmentModel | typeof AtmMaintenanceModel,
    repository: typeof atmReplenishmentRepository | typeof atmMaintenanceRepository,
    scope: ScopeSelector,
  ): Promise<Stats> => {
    const find = vi.spyOn(model, 'find');
    await repository.listOpenBoard({ scope });
    const [filter] = (find.mock.calls[0] ?? []) as unknown as [Record<string, unknown>?];
    find.mockRestore();
    if (filter === undefined) throw new Error('listOpenBoard did not ask the model');
    const plan = (await (model as typeof AtmReplenishmentModel)
      .find(filter)
      .sort(OPEN_BOARD_ORDER)
      .limit(ATM_OPEN_BOARD_MAX_ROWS + 1)
      .explain('executionStats')) as unknown as {
      queryPlanner: { winningPlan: unknown };
      executionStats: { nReturned: number; totalKeysExamined: number; totalDocsExamined: number };
    };
    return {
      index: [...JSON.stringify(plan.queryPlanner.winningPlan).matchAll(/"indexName":"([^"]+)"/g)]
        .map((match) => match[1] as string)
        .filter((name, i, all) => all.indexOf(name) === i),
      returned: plan.executionStats.nReturned,
      keys: plan.executionStats.totalKeysExamined,
      docs: plan.executionStats.totalDocsExamined,
    };
  };

  const organization: ScopeSelector = {
    scope: 'organization',
    userId: String(new Types.ObjectId()),
    branchId: null,
    departmentId: null,
    sectionId: null,
  };
  const branch: ScopeSelector = {
    scope: 'branch',
    userId: String(new Types.ObjectId()),
    branchId: String(branches[0]),
    departmentId: null,
    sectionId: null,
  };

  beforeAll(async () => {
    vi.setSystemTime(NOW);
    await seed(AtmReplenishmentModel as unknown as Model<never>);
    await seed(AtmMaintenanceModel as unknown as Model<never>);
  }, 120_000);

  it.each([
    ['replenishments', AtmReplenishmentModel, atmReplenishmentRepository],
    ['maintenances', AtmMaintenanceModel, atmMaintenanceRepository],
  ] as const)(
    'atm_%s: an older database’s board-order indexes walk the backlog; after the boot drops them the read fetches only the rows shown',
    async (_kind, model, repository) => {
      vi.setSystemTime(NOW);
      // A database from before 2026-12-09 still carries them, beside the day-keyed ones.
      const partialFilterExpression = { closedAt: null, isDeleted: false };
      await model.collection.createIndex(
        { area: -1, _id: -1 },
        { name: 'ix_open_board', partialFilterExpression },
      );
      await model.collection.createIndex(
        { branchId: 1, area: -1, _id: -1 },
        { name: 'ix_branch_open_board', partialFilterExpression },
      );
      const before = await boardStats(model, repository, organization);
      expect(before.returned).toBe(2 * SHOWN_PER_BRANCH);
      // The board needs no sort on it, so the planner takes it — and fetches every hidden row to
      // drop it.
      expect(before.index).toEqual(['ix_open_board']);
      expect(before.docs).toBeGreaterThan(2 * HIDDEN_PER_BRANCH);
      const branchBefore = await boardStats(model, repository, branch);
      expect(branchBefore.returned).toBe(SHOWN_PER_BRANCH);
      expect(branchBefore.index).toEqual(['ix_branch_open_board']);
      expect(branchBefore.docs).toBeGreaterThan(HIDDEN_PER_BRANCH);

      const migrated = await migrateAtmIndexes();
      expect(migrated.dropped).toEqual(
        expect.arrayContaining([
          { collection: model.collection.name, index: 'ix_open_board' },
          { collection: model.collection.name, index: 'ix_branch_open_board' },
        ]),
      );
      const names = (await model.collection.listIndexes().toArray()).map((index) => index.name);
      expect(names).not.toContain('ix_open_board');
      expect(names).not.toContain('ix_branch_open_board');
      expect(names).toEqual(
        expect.arrayContaining([OPEN_BOARD_INDEX_NAME, BRANCH_OPEN_BOARD_INDEX_NAME]),
      );

      // Organization-wide: the day-keyed index, from the floor — every row fetched is shown.
      const after = await boardStats(model, repository, organization);
      expect(after.index).toEqual([OPEN_BOARD_INDEX_NAME]);
      expect(after.returned).toBe(2 * SHOWN_PER_BRANCH);
      expect(after.docs).toBe(after.returned);
      expect(after.keys).toBeLessThanOrEqual(after.returned + 1);

      // A branch reader: the branch's range of the day — no other branch's row, no closed row.
      const branchAfter = await boardStats(model, repository, branch);
      expect(branchAfter.index).toEqual([BRANCH_OPEN_BOARD_INDEX_NAME]);
      expect(branchAfter.returned).toBe(SHOWN_PER_BRANCH);
      expect(branchAfter.docs).toBe(branchAfter.returned);
      expect(branchAfter.keys).toBeLessThanOrEqual(branchAfter.returned + 1);
    },
  );
});
