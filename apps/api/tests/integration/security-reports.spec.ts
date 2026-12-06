// SEC-6 — the owner's seven reports and the dashboard, end to end (design §8, §5.3).
//
// WHAT NEEDS A RUNNING DATABASE HERE IS THE COUNTING. Every figure on this screen is a count over
// a register another slice owns, under a scope and (for three of them) a period — and the claims
// the design makes about those counts are claims about queries, which no unit test can check:
//
//   · the FOUR STANDING FIGURES DO NOT MOVE when the reader moves the dates. The whole reason they
//     are kept apart on the DTO (§8), and a mistake that would be invisible until somebody noticed
//     the licence totals changing as they scrolled through months;
//   · «تحت الإصلاح» IS COUNTED NOW (§9 Q5): a machine that left before the period began and is
//     still in a workshop is under repair today, and dropping it would be the exact failure the
//     owner's «not a state» answer protects against;
//   · an ISSUED-BUT-UNRECORDED kind joins «مؤمنة», and a LAPSED licence leaves the live counts —
//     the two rules that make «رخص مزاولة المهنة المؤمنة» a number the department can act on;
//   · the SCOPE is one selector for all ten figures, so a branch manager's dashboard is their
//     branch and nothing here widens it;
//   · the SWEEP announces each fact ONCE, and a renewal re-arms it — the mark is a unique index,
//     and an index is not a thing to take on trust.
//
// The licence fixtures are inserted straight into the registers rather than filed through their
// screens: what is under test is the arithmetic over rows, and going through four other features'
// endpoints to arrange them would make this a test of those endpoints again.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { addDaysYmd, cairoYmd, ymdToUtcDate, type SecurityReportsDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { branchService } from '../../src/platform/organization';
import {
  SecurityEquipmentMovementModel,
  SecurityVisitorVisitModel,
} from '../../src/modules/security/gate-log';
import { SecurityIncidentModel } from '../../src/modules/security/incidents';
import { SecurityProfessionalLicenceModel } from '../../src/modules/security/professional-licences';
import { SecurityWeaponLicenseModel } from '../../src/modules/security/weapon-licenses';
import { sweepExpiringSecurityLicences } from '../../src/modules/security/reports';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

const TODAY = cairoYmd(new Date());
const day = (offset: number): string => addDaysYmd(TODAY, offset);
const at = (offset: number): Date => ymdToUtcDate(day(offset));

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** Reads the reports, company-wide. */
let token: string;
/** The same key, over the second branch only. */
let branchToken: string;
/** Every register key in the module, and NOT `securityReport.view`. */
let registerToken: string;
let BRANCH = new Types.ObjectId();
let OTHER = new Types.ObjectId();

const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];
const data = (res: request.Response): SecurityReportsDto =>
  (res.body as { data: SecurityReportsDto }).data;

const reports = (bearer: string, query: Record<string, unknown> = {}) =>
  request(app)
    .get('/api/v1/security/reports')
    .query(query)
    .set(...auth(bearer));

const clerk = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  homeBranch: Types.ObjectId | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys: keys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'ع', en: 'O' },
      lastName: { ar: 'ع', en: 'P' },
      locale: 'en',
      organization: {
        branchId: homeBranch === null ? null : String(homeBranch),
        departmentId: null,
        sectionId: null,
        jobTitleId: null,
      },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
};

beforeAll(async () => {
  let uri = process.env['MONGO_TEST_URI'];
  if (uri === undefined) {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    uri = replSet.getUri();
  }
  await bootPlatform({ mongoUri: uri, modules: moduleManifests });
  app = buildApp();

  BRANCH = (
    await branchService.create({ code: 'RPT', name: { ar: 'فرع أول', en: 'First' } }, ACTOR)
  )._id as Types.ObjectId;
  OTHER = (
    await branchService.create({ code: 'RPO', name: { ar: 'فرع ثان', en: 'Second' } }, ACTOR)
  )._id as Types.ObjectId;

  token = await clerk('reports@ecms.local', ['securityReport.view']);
  branchToken = await clerk('branch-reports@ecms.local', ['securityReport.view'], 'branch', OTHER);
  registerToken = await clerk('registers@ecms.local', [
    'weaponLicense.view',
    'professionalLicence.view',
    'visitorVisit.view',
    'equipmentMovement.view',
    'securityIncident.view',
  ]);

  // ── «رخص السلاح»: two company, two personal, and one in the other branch ──────────────────────
  await SecurityWeaponLicenseModel.create([
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910001',
      branchId: BRANCH,
      ownership: 'company',
      kind: 'secured',
      expiresAt: at(400),
    },
    // Inside the sixty-day window — the renewal queue's first row.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910002',
      branchId: BRANCH,
      ownership: 'company',
      kind: 'temporary',
      expiresAt: at(10),
    },
    // A personal licence with NO expiry on file: counted as a licence, never as one expiring.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910003',
      branchId: BRANCH,
      ownership: 'personal',
      expiresAt: null,
      militaryExemption: true,
    },
    // Already lapsed — in the queue, because a lapsed licence is still the department's problem.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910004',
      branchId: BRANCH,
      ownership: 'personal',
      expiresAt: at(-5),
    },
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910005',
      branchId: OTHER,
      ownership: 'company',
      kind: 'secured',
      expiresAt: at(400),
    },
  ]);

  // ── «رخص مزاولة المهنة»: the live ones, the lapsed one, and a packet still at the station ─────
  await SecurityProfessionalLicenceModel.create([
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910001',
      branchId: BRANCH,
      status: 'issued',
      kind: 'temporary',
      expiresAt: at(100),
      documents: [],
    },
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910002',
      branchId: BRANCH,
      status: 'issued',
      kind: 'secured',
      expiresAt: at(100),
      documents: [],
    },
    // Issued, kind never recorded: it joins «مؤمنة» rather than vanishing from both figures.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910003',
      branchId: BRANCH,
      status: 'issued',
      kind: null,
      expiresAt: null,
      documents: [],
    },
    // Lapsed: out of the live counts, into the renewal queue.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910004',
      branchId: BRANCH,
      status: 'issued',
      kind: 'secured',
      expiresAt: at(-10),
      documents: [],
    },
    // A cycle nobody has a licence for yet — in neither figure.
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910005',
      branchId: BRANCH,
      status: 'filedWithStation',
      kind: null,
      expiresAt: null,
      documents: [],
    },
    {
      employeeId: new Types.ObjectId(),
      employeeCode: '9910006',
      branchId: OTHER,
      status: 'issued',
      kind: 'temporary',
      expiresAt: at(100),
      documents: [],
    },
  ]);

  // ── «حركة الزوار»: one inside, one gone home, one forty days ago ──────────────────────────────
  await SecurityVisitorVisitModel.create([
    {
      serial: 1,
      visitorName: 'زائر أول',
      visitDate: TODAY,
      enteredAt: new Date(),
      exitedAt: null,
      branchId: BRANCH,
    },
    {
      serial: 2,
      visitorName: 'زائر ثان',
      visitDate: TODAY,
      enteredAt: new Date(),
      exitedAt: new Date(),
      branchId: BRANCH,
    },
    {
      serial: 3,
      visitorName: 'زائر ثالث',
      visitDate: day(-40),
      enteredAt: at(-40),
      exitedAt: at(-40),
      branchId: BRANCH,
    },
    {
      serial: 1,
      visitorName: 'زائر الفرع الآخر',
      visitDate: TODAY,
      enteredAt: new Date(),
      exitedAt: null,
      branchId: OTHER,
    },
  ]);

  // ── «حركة الأجهزة»: one arrival, one transfer out, and one in a workshop since last month ─────
  await SecurityEquipmentMovementModel.create([
    {
      serial: 1,
      equipmentName: 'طابعة',
      movementDate: TODAY,
      direction: 'in',
      movedAt: new Date(),
      branchId: BRANCH,
    },
    {
      serial: 2,
      equipmentName: 'حاسب',
      movementDate: TODAY,
      direction: 'out',
      movedAt: new Date(),
      exitReason: 'transfer',
      branchId: BRANCH,
    },
    {
      serial: 3,
      equipmentName: 'ماكينة عد',
      movementDate: day(-40),
      direction: 'out',
      movedAt: at(-40),
      exitReason: 'repair',
      returnedAt: null,
      branchId: BRANCH,
    },
  ]);

  // ── «المواقف الأمنية»: two settled-or-not today, one under review from last month ─────────────
  await SecurityIncidentModel.create([
    {
      serial: 1,
      occurredAt: new Date(),
      kind: 'theft',
      description: 'موقف أول',
      status: 'open',
      branchId: BRANCH,
    },
    {
      serial: 2,
      occurredAt: new Date(),
      kind: 'assault',
      description: 'موقف ثان',
      status: 'closed',
      resolution: 'تم',
      branchId: BRANCH,
    },
    {
      serial: 3,
      occurredAt: at(-40),
      kind: 'theft',
      description: 'موقف ثالث',
      status: 'underReview',
      branchId: BRANCH,
    },
  ]);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('who may read the reports', () => {
  it('refuses a clerk who holds every register key but not the report key', async () => {
    // §8's permission decision, from the other side: the dashboard is a grant of its own, so
    // holding the registers it counts is NOT holding the report.
    const res = await reports(registerToken);
    expect(res.status).toBe(403);
  });

  it('answers a reader who holds only the report key', async () => {
    // And the same decision from this side: a figure without the rows behind it needs no access to
    // the rows, which is the whole point of a report.
    const res = await reports(token);
    expect(res.status).toBe(200);
  });
});

describe('the four standing figures', () => {
  it('counts the weapon register by ownership', async () => {
    const body = data(await reports(token));
    expect(body.companyWeaponLicences).toBe(3);
    expect(body.personalWeaponLicences).toBe(2);
  });

  it('counts live practising licences by kind, with an unrecorded kind as a full one', async () => {
    const body = data(await reports(token));
    // Two temporary (one in each branch), and «مؤمنة» = one recorded + one issued-without-a-kind.
    // The lapsed secured licence is in neither, and the packet at the station is in neither.
    expect(body.temporaryPractisingLicences).toBe(2);
    expect(body.securedPractisingLicences).toBe(2);
  });

  it('does not move them when the reader moves the dates', async () => {
    // The reason the DTO keeps the two groups apart (§8). A dashboard whose licence totals changed
    // as somebody scrolled through months is a dashboard nobody believes twice.
    const all = data(await reports(token));
    const week = data(await reports(token, { from: day(-7), to: TODAY }));
    const lastYear = data(await reports(token, { from: day(-400), to: day(-300) }));
    for (const figure of [week, lastYear]) {
      expect(figure.companyWeaponLicences).toBe(all.companyWeaponLicences);
      expect(figure.personalWeaponLicences).toBe(all.personalWeaponLicences);
      expect(figure.temporaryPractisingLicences).toBe(all.temporaryPractisingLicences);
      expect(figure.securedPractisingLicences).toBe(all.securedPractisingLicences);
    }
  });
});

describe('the three counted over a period', () => {
  it('counts everything when the reader names no period', async () => {
    const body = data(await reports(token));
    expect(body.from).toBeNull();
    expect(body.to).toBeNull();
    expect(body.incidents).toBe(3);
    expect(body.visitors).toBe(4);
    expect(body.equipment).toEqual({ arrivals: 1, exits: 2, underRepair: 1 });
  });

  it('narrows to the period, and echoes it back', async () => {
    const body = data(await reports(token, { from: day(-7), to: TODAY }));
    expect(body.from).toBe(day(-7));
    expect(body.to).toBe(TODAY);
    // The forty-day-old visit, incident and movement drop out; today's stay.
    expect(body.incidents).toBe(2);
    expect(body.visitors).toBe(3);
    expect(body.equipment.arrivals).toBe(1);
    expect(body.equipment.exits).toBe(1);
  });

  it('keeps «تحت الإصلاح» counted NOW, whatever period the reader chose (§9 Q5)', async () => {
    // The machine left forty days ago and is still in a workshop. Its MOVEMENT is outside this
    // week — `exits` proves that — and it is under repair today all the same.
    const body = data(await reports(token, { from: day(-7), to: TODAY }));
    expect(body.equipment.exits).toBe(1);
    expect(body.equipment.underRepair).toBe(1);
  });
});

describe('what the dashboard adds to the seven', () => {
  it('queues the lapsed and the soon-due, and never a licence with no date', async () => {
    const body = data(await reports(token));
    // Weapon: the one expiring in ten days and the one that lapsed five days ago. NOT the two
    // beyond the window, and not the personal licence with no expiry on file.
    expect(body.expiringWeaponLicences).toBe(2);
    // Practising: the lapsed secured cycle alone — the live ones expire in a hundred days.
    expect(body.expiringPractisingLicences).toBe(1);
  });

  it('counts who is inside and what is unsettled, as of now', async () => {
    const body = data(await reports(token));
    expect(body.visitorsInside).toBe(2);
    expect(body.unsettledIncidents).toBe(2);
  });
});

describe('the scope is one selector for every figure', () => {
  it('shows a branch reader their branch and nothing else', async () => {
    const body = data(await reports(branchToken));
    // The second branch holds exactly one of each: a company weapon licence, a temporary
    // practising licence and a visitor who is still inside.
    expect(body.companyWeaponLicences).toBe(1);
    expect(body.personalWeaponLicences).toBe(0);
    expect(body.temporaryPractisingLicences).toBe(1);
    expect(body.securedPractisingLicences).toBe(0);
    expect(body.visitors).toBe(1);
    expect(body.visitorsInside).toBe(1);
    expect(body.incidents).toBe(0);
    expect(body.unsettledIncidents).toBe(0);
    expect(body.equipment).toEqual({ arrivals: 0, exits: 0, underRepair: 0 });
    expect(body.expiringWeaponLicences).toBe(0);
    expect(body.expiringPractisingLicences).toBe(0);
  });

  it('a branch filter never widens what the reader may see', async () => {
    // The first branch's figures, asked for by somebody scoped to the second. The scope wins.
    const body = data(await reports(branchToken, { branchId: String(BRANCH) }));
    expect(body.companyWeaponLicences).toBe(0);
    expect(body.visitors).toBe(0);
  });
});

// These four run in order and share one database: the sweep's whole job is to remember what it has
// already said, so the second assertion is only meaningful after the first has run.
describe('the expiry sweep', () => {
  it('announces every licence in the window on its first pass', async () => {
    // The two weapon licences the renewal queue counts, and the one lapsed practising cycle.
    expect(await sweepExpiringSecurityLicences()).toEqual({ weapon: 2, practising: 1 });
  });

  it('says nothing the second time', async () => {
    // The mark, and the unique index under it. A sweep that announced again every night would be
    // a sweep the department filters out of its notifications within a week.
    expect(await sweepExpiringSecurityLicences()).toEqual({ weapon: 0, practising: 0 });
  });

  it('a renewal re-arms the announcement by itself', async () => {
    // The key embeds the DAY being announced, so a new expiry is a new key — nobody has to
    // remember to clear a flag, which is the failure this shape was chosen to avoid.
    await SecurityWeaponLicenseModel.updateOne(
      { employeeCode: '9910002' },
      { $set: { expiresAt: at(20) } },
    ).exec();
    expect(await sweepExpiringSecurityLicences()).toEqual({ weapon: 1, practising: 0 });
  });

  it('announces the same licence again once it has actually lapsed', async () => {
    // «قاربت على الانتهاء» and «انتهت» are two facts about one licence, marked separately: the
    // first was announced above, and the second is the one somebody has to act on today.
    await SecurityWeaponLicenseModel.updateOne(
      { employeeCode: '9910002' },
      { $set: { expiresAt: at(-1) } },
    ).exec();
    expect(await sweepExpiringSecurityLicences()).toEqual({ weapon: 1, practising: 0 });
  });
});
