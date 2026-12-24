// Senior management over real HTTP, real RBAC and a real database
// (docs/12-planning/executive-module-design.md §8).
//
// What a mocked spec cannot see: a shipment counted under its CAR's branch; the money figures
// blanked by the server for a reader without the key; a branch-scoped holder of the key refused; a
// purchase request decided from «بانتظار القرار» by its own module's rules and nobody else's; the
// secretariat's note reaching whoever decides; and the two registers behind the diary page.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types, type Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ExecutiveTemplates,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  ymdToUtcDate,
  type CompanyFigureKey,
  type CreateRoleAssignment,
  type ExecutiveDecisionDto,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
  type ExecutiveFollowUpDto,
  type ExecutiveShipmentTrendDto,
} from '@ecms/contracts';
import { buildApp } from '../../src/app';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { moduleManifests } from '../../src/modules';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { PURCHASE_REQUEST_APPROVAL_TYPE } from '../../src/modules/administration/shared/approvals';
import { executivePermissions } from '../../src/modules/executive/executive.module';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { ItTicketModel } from '../../src/modules/it/tickets/ticket.model';
import { OperationsCurrencyModel } from '../../src/modules/operations/currencies/currency.model';
import { OperationsShipmentModel } from '../../src/modules/operations/shipments/shipment.model';
import { OperationsShipmentAssignmentModel } from '../../src/modules/operations/shipments/shipment-assignment.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { DepartmentModel } from '../../src/platform/organization/departments/department.model';
import { DepartmentCatalogModel } from '../../src/platform/organization/department-catalog/department-catalog.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { settingsService } from '../../src/platform/settings';
import { userService } from '../../src/platform/users';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const APPROVE = 'administrationPurchaseRequest.approve';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';

const resolveMongoUri = async (): Promise<string> => {
  const dbName = `ecms-executive-test-${Date.now()}`;
  const external = process.env.MONGO_TEST_URI;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const mkAccount = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'موظف', en: 'Staff' },
      lastName: { ar: email.split('@')[0] ?? 'x', en: email.split('@')[0] ?? 'x' },
      locale: 'ar',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

interface Person {
  id: string;
  get: (path: string) => request.Test;
  post: (path: string, body: Record<string, unknown>) => request.Test;
  patch: (path: string, body: Record<string, unknown>) => request.Test;
}

/** Somebody signed in, holding the seeded roles named and `keys`, at one scope. */
const person = async (
  who: string,
  grants: { roles?: string[]; keys?: string[]; branchId?: string } = {},
): Promise<Person> => {
  const email = `executive-${who}@ecms.local`;
  const id = await mkAccount(email, grants.branchId ?? null);
  const roleIds: string[] = [];
  for (const key of grants.roles ?? []) {
    const role = await RoleModel.findOne({ key }).lean<{ _id: Types.ObjectId }>().exec();
    if (role === null) throw new Error(`role ${key} was not seeded`);
    roleIds.push(String(role._id));
  }
  if (grants.keys !== undefined) {
    const role = await rbacService.createRole(
      { name: { en: `Executive ${who}`, ar: `الإدارة ${who}` }, permissionKeys: grants.keys },
      adminId,
    );
    roleIds.push(String(role._id));
  }
  for (const roleId of roleIds) {
    if (grants.branchId === undefined) {
      await rbacService.ensureAssignment(id, roleId, 'organization');
    } else {
      await rbacService.assignRole(
        { userId: id, roleId, scope: 'branch' } as CreateRoleAssignment,
        adminId,
      );
    }
  }
  const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(login.status, JSON.stringify(login.body)).toBe(200);
  const token = data<{ accessToken: string }>(login).accessToken;
  const as = (req: request.Test): request.Test => req.set('Authorization', `Bearer ${token}`);
  const base = '/api/v1/executive';
  return {
    id,
    get: (path) => as(request(app).get(`${base}${path}`)),
    post: (path, body) => as(request(app).post(`${base}${path}`)).send(body),
    patch: (path, body) => as(request(app).patch(`${base}${path}`)).send(body),
  };
};

// ── The company ─────────────────────────────────────────────────────────────

const TODAY = cairoYmd(new Date());
let CAIRO = '';
let TANTA = '';
let DEPARTMENT = '';
let CATALOG = '';

const insert = async (model: Model<never>, doc: Record<string, unknown>): Promise<string> => {
  const [made] = await model.create([doc as never]);
  return String((made as unknown as { _id: Types.ObjectId })._id);
};
const id = (): Types.ObjectId => new Types.ObjectId();
const oid = (value: string): Types.ObjectId => new Types.ObjectId(value);

let seq = 0;
const mkVehicle = (branchId: string, more: Record<string, unknown> = {}): Promise<string> => {
  seq += 1;
  return insert(FleetVehicleModel as unknown as Model<never>, {
    code: `EX-${String(seq)}`,
    typeId: id(),
    plateNumber: `أ ب ${String(seq)}`,
    chassisNumber: `CH-${String(seq)}`,
    motorNumber: `MO-${String(seq)}`,
    joinedAt: ymdToUtcDate('2024-01-01'),
    licenseExpiresAt: ymdToUtcDate(addDaysYmd(TODAY, 300)),
    branchId: oid(branchId),
    status: 'active',
    ...more,
  });
};

/** A daily run of `day`, delivered or not, on a car or on none. */
const mkShipment = async (
  day: string,
  status: 'draft' | 'completed',
  vehicleId: string | null,
): Promise<void> => {
  const shipmentId = await insert(OperationsShipmentModel as unknown as Model<never>, {
    shipmentType: 'daily',
    status,
    mainBankId: id(),
    originBranchId: id(),
    destinationBranchId: id(),
    lines: [{ currencyId: id(), amountMinor: 100_00 }],
    collectionDate: ymdToUtcDate(day),
  });
  if (vehicleId === null) return;
  await insert(OperationsShipmentAssignmentModel as unknown as Model<never>, {
    shipmentId: oid(shipmentId),
    leg: 'pickup',
    operationsDayId: id(),
    captainEmployeeId: id(),
    crewAssignmentId: id(),
    vehicleId: oid(vehicleId),
    sequence: 1,
    executionStatus: 'pending',
  });
};

const mkRequest = (more: Record<string, unknown> = {}): Promise<string> => {
  seq += 1;
  return insert(AdministrationPurchaseRequestModel as unknown as Model<never>, {
    number: `PR-${String(seq)}`,
    status: 'pendingApproval',
    branchId: oid(CAIRO),
    departmentId: oid(DEPARTMENT),
    requesterUserId: id(),
    requesterEmployeeId: id(),
    requesterName: 'سامي حسن',
    requester: { departmentName: { ar: 'الحركة', en: 'Fleet' } },
    branch: { code: 'CAI', name: { ar: 'القاهرة', en: 'Cairo' } },
    lines: [
      {
        itemId: id(),
        itemCode: 'IT-1',
        itemName: { ar: 'إطار', en: 'Tyre' },
        unitId: id(),
        qty: 4,
      },
    ],
    approvalRequestType: PURCHASE_REQUEST_APPROVAL_TYPE,
    approvalWorkflowId: id(),
    approvalChainShape: [{ permissionKey: APPROVE, level: 'organization', label: null }],
    submittedAt: new Date(Date.now() - 3_600_000),
    submittedBy: id(),
    ...more,
  });
};

let manager: Person;
let secretary: Person;

const figuresOf = async (who: Person, query = ''): Promise<ExecutiveFiguresDto> => {
  const res = await who.get(`/figures${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<ExecutiveFiguresDto>(res);
};
const figure = (dto: ExecutiveFiguresDto, key: CompanyFigureKey): ExecutiveFigureDto => {
  const found = dto.figures.find((f) => f.key === key);
  if (found === undefined) throw new Error(`${key} is not in the answer`);
  return found;
};
const at = (dto: ExecutiveFigureDto, branchId: string | null) =>
  dto.byBranch?.find((row) => row.branchId === branchId);

beforeAll(async () => {
  const uri = await resolveMongoUri();
  await bootPlatform({ mongoUri: uri, modules: moduleManifests });
  app = buildApp();
  adminId = await mkAccount('executive-admin@ecms.local');
  const ctx: AuthContext = {
    userId: adminId,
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

  const branch = (code: string, ar: string, en: string): Promise<string> =>
    insert(BranchModel as unknown as Model<never>, {
      code,
      name: { ar, en },
      path: `/${code}`,
      status: 'active',
      address: { line1: '-', city: ar, governorate: ar },
    });
  CAIRO = await branch('EXC1', 'القاهرة', 'Cairo');
  TANTA = await branch('EXC2', 'طنطا', 'Tanta');
  CATALOG = await insert(DepartmentCatalogModel as unknown as Model<never>, {
    code: 'EXD1',
    name: { ar: 'الحركة', en: 'Fleet' },
    status: 'active',
  });
  DEPARTMENT = await insert(DepartmentModel as unknown as Model<never>, {
    code: 'EXD1',
    name: { ar: 'الحركة', en: 'Fleet' },
    path: '/EXC1/EXD1',
    status: 'active',
    branchId: oid(CAIRO),
    catalogId: oid(CATALOG),
  });

  const cairoCar = await mkVehicle(CAIRO);
  const tantaCar = await mkVehicle(TANTA);
  await mkVehicle(TANTA, { status: 'outOfService' });
  await mkVehicle(CAIRO, { status: 'disposed' });
  await mkVehicle(TANTA, { licenseExpiresAt: ymdToUtcDate(addDaysYmd(TODAY, -3)) });

  // Today: Cairo 2 of 3, Tanta 1 of 1, one with no car. Yesterday: Cairo 1 of 1.
  await mkShipment(TODAY, 'completed', cairoCar);
  await mkShipment(TODAY, 'completed', cairoCar);
  await mkShipment(TODAY, 'draft', cairoCar);
  await mkShipment(TODAY, 'completed', tantaCar);
  await mkShipment(TODAY, 'draft', null);
  await mkShipment(addDaysYmd(TODAY, -1), 'completed', cairoCar);

  // Two secured shipments the vault still holds, collected before every window above.
  const currency = (code: string, name: string): Promise<string> =>
    insert(OperationsCurrencyModel as unknown as Model<never>, { code, name });
  const pounds = await currency('EGP', 'جنيه مصري');
  const dollars = await currency('USD', 'دولار');
  const inVault = (lines: { currencyId: Types.ObjectId; amountMinor: number }[]): Promise<string> =>
    insert(OperationsShipmentModel as unknown as Model<never>, {
      shipmentType: 'secured',
      status: 'inVault',
      mainBankId: id(),
      originBranchId: id(),
      destinationBranchId: id(),
      lines,
      collectionDate: ymdToUtcDate(addDaysYmd(TODAY, -20)),
    });
  await inVault([
    { currencyId: oid(dollars), amountMinor: 4_000_00 },
    { currencyId: oid(pounds), amountMinor: 1_250_000_50 },
  ]);
  await inVault([{ currencyId: oid(pounds), amountMinor: 750_000_00 }]);

  const ticket = (branchId: string, status: string): Promise<string> => {
    seq += 1;
    return insert(ItTicketModel as unknown as Model<never>, {
      ticketCode: `T-${String(seq)}`,
      title: 'طابعة',
      description: 'لا تعمل',
      requesterUserId: id(),
      categoryId: id(),
      priorityId: id(),
      branchId: oid(branchId),
      status,
      sla: {
        policy: { responseMinutes: 60, resolutionMinutes: 60 },
        responseDueAt: new Date(),
        resolutionDueAt: new Date(),
      },
    });
  };
  for (let i = 0; i < 6; i += 1) await ticket(TANTA, 'open');
  await ticket(CAIRO, 'open');
  await ticket(CAIRO, 'closed');

  manager = await person('manager', { roles: ['executive-general-manager'], keys: [APPROVE] });
  secretary = await person('secretary', { roles: ['executive-secretary'] });
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the figures', () => {
  it('counts a shipment under the branch of the car that carries it', async () => {
    const delivered = figure(await figuresOf(manager), 'shipmentsDelivered');
    expect(at(delivered, CAIRO)).toEqual({ branchId: CAIRO, value: 2, of: 3 });
    expect(at(delivered, TANTA)).toEqual({ branchId: TANTA, value: 1, of: 1 });
    // One has no car yet: in the company's total, under no branch.
    expect(at(delivered, null)).toEqual({ branchId: null, value: 0, of: 1 });
    expect(delivered.total).toEqual({ value: 3, of: 5 });
    expect(delivered.previous?.total).toEqual({ value: 1, of: 1 });
  });

  it('tells how many shipments have no car, with the operations department', async () => {
    const dto = await figuresOf(manager, '?department=operations');
    expect(figure(dto, 'shipmentsWithoutVehicle').total.value).toBe(1);
    expect(dto.figures.map((f) => f.key)).toEqual([
      'shipmentsDelivered',
      'shipmentsWithoutVehicle',
      'vaultShipments',
      'vaultHeld',
    ]);
  });

  it('reads a car as available by the fleet’s own rule, and leaves a disposed one out', async () => {
    const dto = await figuresOf(manager);
    expect(at(figure(dto, 'vehiclesAvailable'), CAIRO)).toMatchObject({ value: 1, of: 1 });
    // Out of service, and one whose licence lapsed: neither can go out.
    expect(at(figure(dto, 'vehiclesAvailable'), TANTA)).toMatchObject({ value: 1, of: 3 });
    expect(at(figure(dto, 'vehicleLicencesDue'), TANTA)).toMatchObject({ value: 1 });
  });

  it('counts open tickets only, by branch', async () => {
    const tickets = figure(await figuresOf(manager), 'itTicketsOpen');
    expect(at(tickets, TANTA)?.value).toBe(6);
    expect(at(tickets, CAIRO)?.value).toBe(1);
  });

  it('answers every figure of every department, none unavailable', async () => {
    for (const department of [
      'operations',
      'atm',
      'fleet',
      'hr',
      'security',
      'it',
      'gold',
      'administration',
    ]) {
      for (const period of ['day', 'month']) {
        const dto = await figuresOf(manager, `?department=${department}&period=${period}`);
        expect(
          dto.figures.filter((f) => f.state !== 'ready').map((f) => f.key),
          `${department} ${period}`,
        ).toEqual([]);
      }
    }
  });

  it('adds up what the vault holds, each currency apart and the largest first', async () => {
    const dto = await figuresOf(manager, '?department=operations');
    expect(figure(dto, 'vaultShipments').total.value).toBe(2);
    expect(figure(dto, 'vaultHeld').money).toEqual([
      { currency: 'جنيه مصري', amount: 2_000_000.5 },
      { currency: 'دولار', amount: 4_000 },
    ]);
  });

  it('gives the two weeks of delivered shipments, every day of them', async () => {
    const res = await manager.get('/figures/shipment-trend');
    const { days } = data<ExecutiveShipmentTrendDto>(res);
    expect(days).toHaveLength(14);
    const total = (day: string | undefined): number =>
      days?.find((d) => d.day === day)?.byBranch.reduce((sum, row) => sum + row.value, 0) ?? -1;
    expect(total(TODAY)).toBe(3);
    expect(total(addDaysYmd(TODAY, -1))).toBe(1);
    expect(total(addDaysYmd(TODAY, -5))).toBe(0);
  });
});

describe('who sees what', () => {
  it('blanks the vaults for the secretariat, on the server', async () => {
    const dto = await figuresOf(secretary);
    for (const key of ['vaultHeld', 'goldHeld'] as const) {
      expect(figure(dto, key)).toMatchObject({ state: 'hidden', money: [], total: { value: 0 } });
    }
    expect(figure(dto, 'shipmentsDelivered').state).toBe('ready');
    expect(figure(await figuresOf(manager), 'vaultHeld').state).toBe('ready');
  });

  it('opens them to a secretary given the money role beside their own', async () => {
    const both = await person('secretary-money', {
      roles: ['executive-secretary', 'executive-money-reader'],
    });
    expect(figure(await figuresOf(both), 'goldHeld').state).toBe('ready');
  });

  it('refuses the key held for one branch, and whoever does not hold it', async () => {
    const oneBranch = await person('one-branch', {
      keys: executivePermissions.map((p) => p.key),
      branchId: CAIRO,
    });
    const nobody = await person('nobody');
    for (const path of [
      '/figures',
      '/figures/shipment-trend',
      '/decisions',
      '/follow-ups',
      `/appointments?day=${TODAY}`,
      '/diary-summary',
    ]) {
      expect((await oneBranch.get(path)).status, path).toBe(403);
      expect((await nobody.get(path)).status, path).toBe(403);
    }
  });
});

describe('«بانتظار القرار»', () => {
  const rowsFor = async (who: Person): Promise<ExecutiveDecisionDto[]> => {
    const res = await who.get('/decisions?pageSize=100');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<ExecutiveDecisionDto[]>(res);
  };
  const act = (requestId: string): string =>
    `/decisions/${PURCHASE_REQUEST_APPROVAL_TYPE}/${requestId}`;

  it('shows both what waits at the company’s rung, and offers the decision to its holder', async () => {
    const waiting = await mkRequest();
    const withItsBranch = await mkRequest({
      approvalChainShape: [
        { permissionKey: 'administrationPurchaseRequest.view', level: 'branch', label: null },
      ],
    });
    const mine = await rowsFor(manager);
    const theirs = await rowsFor(secretary);
    expect(mine.find((r) => r.id === waiting)).toMatchObject({
      requesterName: 'سامي حسن',
      detail: { kind: 'purchaseRequest', lineCount: 1 },
      path: `/administration/purchase-requests/${waiting}`,
      mayDecide: true,
    });
    expect(theirs.find((r) => r.id === waiting)).toMatchObject({ mayDecide: false });
    expect(mine.some((r) => r.id === withItsBranch)).toBe(false);
  });

  it('decides through the request’s own module, once', async () => {
    const waiting = await mkRequest();
    const row = (await rowsFor(manager)).find((r) => r.id === waiting);
    const decided = await manager.post(`${act(waiting)}/decide`, {
      decision: 'approved',
      version: row?.version ?? -1,
    });
    expect(decided.status, JSON.stringify(decided.body)).toBe(204);
    const doc = await AdministrationPurchaseRequestModel.findById(waiting).lean().exec();
    expect(doc?.status).toBe('approved');
    expect(String(doc?.approvedByUserId)).toBe(manager.id);
    expect((await rowsFor(manager)).some((r) => r.id === waiting)).toBe(false);
    const again = await manager.post(`${act(waiting)}/decide`, {
      decision: 'approved',
      version: (row?.version ?? 0) + 1,
    });
    expect(again.status).toBe(422);
  });

  it('refuses a reader the request’s own module would refuse, and a rejection with no reason', async () => {
    const waiting = await mkRequest();
    const refused = await secretary.post(`${act(waiting)}/decide`, {
      decision: 'approved',
      version: 0,
    });
    expect([403, 404, 422]).toContain(refused.status);
    const silent = await manager.post(`${act(waiting)}/decide`, {
      decision: 'rejected',
      version: 0,
    });
    expect(silent.status).toBe(400);
    const doc = await AdministrationPurchaseRequestModel.findById(waiting).lean().exec();
    expect(doc?.status).toBe('pendingApproval');
  });

  it('keeps the secretariat’s note beside the request and tells whoever decides', async () => {
    const waiting = await mkRequest();
    const note = await secretary.post(`${act(waiting)}/notes`, {
      note: 'الإطارات مطلوبة قبل الخميس',
    });
    expect(note.status, JSON.stringify(note.body)).toBe(201);
    const row = (await rowsFor(manager)).find((r) => r.id === waiting);
    expect(row?.notes.map((n) => n.note)).toEqual(['الإطارات مطلوبة قبل الخميس']);
    expect(row?.notes[0]?.byName).not.toBe('');
    // It opens the request's own record: who decides one need not hold this page's key.
    const told = await NotificationModel.find({
      templateKey: ExecutiveTemplates.DecisionNote,
      'entityRef.entityId': waiting,
      recipientUserId: oid(manager.id),
    })
      .lean()
      .exec();
    expect(told.map(({ entityRef }) => `${entityRef.moduleId}/${entityRef.entityType}`)).toEqual([
      'administration/purchaseRequest',
    ]);
    expect(
      await AuditLogModel.countDocuments({
        'entityRef.moduleId': 'executive',
        'entityRef.entityId': waiting,
      }),
    ).toBe(1);
  });

  it('answers 404 for a type nobody registered', async () => {
    const res = await manager.post(`/decisions/hr.nothing/${String(id())}/notes`, { note: 'x' });
    expect(res.status).toBe(404);
  });
});

describe('«المواعيد والمتابعات»', () => {
  it('keeps a day’s appointments in the order of the day', async () => {
    for (const time of ['13:00', '09:30']) {
      const made = await secretary.post('/appointments', {
        day: TODAY,
        time,
        title: `موعد ${time}`,
      });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
    }
    const list = data<{ id: string; time: string; version: number }[]>(
      await manager.get(`/appointments?day=${TODAY}`),
    );
    expect(list.map((a) => a.time)).toEqual(['09:30', '13:00']);
    const first = list[0];
    const done = await secretary.patch(`/appointments/${first?.id ?? ''}`, {
      done: true,
      version: first?.version ?? -1,
    });
    expect(done.status).toBe(200);
    const stale = await secretary.patch(`/appointments/${first?.id ?? ''}`, {
      done: false,
      version: first?.version ?? -1,
    });
    expect(stale.status).toBe(409);
    expect(data(await manager.get('/diary-summary'))).toMatchObject({
      appointmentsToday: 2,
      appointmentsDoneToday: 1,
    });
  });

  it('calls a follow-up late once its day is past, and marks the alert it came from', async () => {
    const before = await figuresOf(manager);
    expect(before.followed).toEqual([]);
    const made = await secretary.post('/follow-ups', {
      title: 'حل بلاغات الدعم المفتوحة في طنطا',
      departmentId: CATALOG,
      dueOn: addDaysYmd(TODAY, -2),
      source: { figure: 'itTicketsOpen', branchId: TANTA },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const followUp = data<ExecutiveFollowUpDto>(made);
    expect(followUp).toMatchObject({ daysLate: 2, status: 'notStarted' });
    expect((await figuresOf(manager)).followed).toEqual([
      { figure: 'itTicketsOpen', branchId: TANTA },
    ]);
    const late = data<ExecutiveFollowUpDto[]>(await manager.get('/follow-ups?view=late'));
    expect(late.map((f) => f.id)).toEqual([followUp.id]);

    const done = await secretary.patch(`/follow-ups/${followUp.id}`, {
      status: 'done',
      version: followUp.version,
    });
    expect(data<ExecutiveFollowUpDto>(done)).toMatchObject({ daysLate: 0, status: 'done' });
    expect((await figuresOf(manager)).followed).toEqual([]);
  });

  it('refuses a department the company does not have', async () => {
    const res = await secretary.post('/follow-ups', {
      title: 'متابعة',
      departmentId: String(id()),
      dueOn: TODAY,
    });
    expect(res.status).toBe(422);
  });
});

it('holds only keys the registry knows', () => {
  const known = new Set([...platformPermissions, ...executivePermissions].map((p) => p.key));
  expect(known.has('executiveOverview.viewMoney')).toBe(true);
});
